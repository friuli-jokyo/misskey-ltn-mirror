/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { Session, TRACKS, connectionName, decodeEchoes, decodeState, encodeHand, encodeJson, serverName } from 'misskey-games';
import { listRoom } from '@/games/listing.js';
import { ControlServer } from '@/games/ControlServer.js';
import { ECHO_DELAY } from '@/games/EchoBatcher.js';
import { RelayHost } from '@/games/RelayHost.js';
import { daifugo } from '@/games/daifugo/daifugo.js';
import { nerts } from '@/games/nerts/nerts.js';
import type { ControlRequest } from '@/games/control.js';
import type { Room } from '@/games/Room.js';
import type { Admission, Echo, Group, Hand } from 'misskey-games';
import type { InputMessage, NertsTypes, StateMessage, View } from 'misskey-games/nerts/index.js';

type Transport = Parameters<typeof Session.open>[0];

const PUBLISH_NAMESPACE = 0x06;
const ACCEPTED = Uint8Array.of(0x07, 0, 0);
const REFUSED = Uint8Array.of(0x05, 0, 3, 0x10, 0, 0);

function gameIn(room: Room): View {
	const { stage } = room.snapshot();
	if (!('game' in stage)) throw new Error('no game');
	return stage.game as View;
}

function openPipe<T>() {
	const { promise: started, resolve } = Promise.withResolvers<void>();
	let controller: ReadableStreamDefaultController<T> | null = null;
	const readable = new ReadableStream<T>({ start: value => { controller = value; } });
	const send = (value: T) => {
		if (controller == null) throw new Error('ended');
		controller.enqueue(value);
		resolve();
	};
	const end = () => {
		controller?.close();
		controller = null;
	};
	return { readable, send, end, started, writable: new WritableStream<T>({ write: send, close: end }) };
}

function openLine(answer: () => Uint8Array) {
	const closed = Promise.withResolvers<object>();
	const ends: (() => void)[] = [];
	const replies: (() => void)[] = [];
	const streams = new Set<unknown>();
	const track = <T>() => {
		const pipe = openPipe<T>();
		ends.push(pipe.end);
		return pipe;
	};
	const close = () => {
		for (const end of ends.splice(0)) end();
		closed.resolve({});
	};
	const openSide = () => ({ streams: track<ReadableStream<Uint8Array>>(), requests: track<unknown>(), datagrams: track<Uint8Array>() });
	const sides = [openSide(), openSide()];
	const [near, far] = sides.map((own, index) => {
		const other = sides[1 - index];
		return {
			ready: Promise.resolve(),
			closed: closed.promise,
			close,
			datagrams: { readable: own.datagrams.readable, writable: other.datagrams.writable },
			incomingUnidirectionalStreams: own.streams.readable,
			incomingBidirectionalStreams: own.requests.readable,
			createUnidirectionalStream: async () => {
				const pipe = track<Uint8Array>();
				streams.add(pipe);
				other.streams.send(pipe.readable);
				return new WritableStream<Uint8Array>({
					write: pipe.send,
					close: () => {
						streams.delete(pipe);
						pipe.end();
					},
				});
			},
			createBidirectionalStream: async () => {
				const request = track<Uint8Array>();
				const reply = track<Uint8Array>();
				replies.push(reply.end);
				const writable = new WritableStream<Uint8Array>({
					write: chunk => {
						if (chunk[0] === PUBLISH_NAMESPACE) {
							reply.send(answer());
							return;
						}
						request.send(chunk);
						other.requests.send({ readable: request.readable, writable: reply.writable });
					},
				});
				return { readable: reply.readable, writable };
			},
		} as unknown as Transport;
	});
	return { near, far, close, streams, endRequests: () => { for (const end of replies.splice(0)) end(); } };
}

function openNetwork() {
	const relays: { path: string; closed: boolean }[] = [];
	const closings: string[] = [];
	const dials: { url: string; line: ReturnType<typeof openLine>; session: Promise<Session> }[] = [];
	const network = {
		relays,
		dials,
		closings,
		down: false,
		refusing: false,
		opening: async () => {},
		closing: async () => {},
		lifetime: null as number | null,
		provider: {
			open: async (path: string) => {
				const relay = { path, closed: false };
				relays.push(relay);
				await network.opening();
				return {
					readUrl: () => `https://relay.example/read/${path}`,
					writeUrl: () => `https://relay.example/write/${path}`,
					close: async () => {
						relay.closed = true;
						closings.push(path);
						await network.closing();
					},
					lifetime: network.lifetime,
				};
			},
			reach: (url: string) => url.replace('relay.example', 'internal.example'),
		},
		connect: (url: string): Transport => {
			if (network.down) return { ready: Promise.reject(new Error('down')) } as unknown as Transport;
			const line = openLine(() => network.refusing ? REFUSED : ACCEPTED);
			dials.push({ url, line, session: Session.open(line.far) });
			return line.near;
		},
		dialed: (url: string) => dials.findLast(dial => dial.url === url)!,
		playerRelay: (connection: string) => relays.find(({ path }) => path === connectionName(connection).join('/'))!,
	};
	return network;
}

async function openServer({ records = false } = {}) {
	const directory = records ? mkdtempSync(join(tmpdir(), 'games-')) : null;
	const network = openNetwork();
	const errors: unknown[] = [];
	const onError = (error: unknown) => { errors.push(error); };
	const onListings = vi.fn();
	const host = await RelayHost.open({ nerts, daifugo }, network.provider, network.connect, directory != null ? { directory, onError } : null, onError, onListings);
	const control = new ControlServer(host, onError);
	onTestFinished(async () => {
		await host.stop();
		if (directory != null) rmSync(directory, { recursive: true });
	});

	const admit = async (request: ControlRequest<'join'>) => {
		const response = await control.handle(request);
		if (response.type !== 'admission') throw new Error(response.type);
		return response.admission;
	};
	const reserve = async (user: string) => {
		const response = await control.handle({ type: 'create', game: 'nerts', user, leaveOther: false });
		if (response.type !== 'created') throw new Error(response.type);
		return response.room;
	};
	const joining = (user: string, room: string, options: { seat?: boolean; barred?: boolean; leaveOther?: boolean } = {}): ControlRequest<'join'> => ({ type: 'join', user, room, seat: true, barred: false, leaveOther: false, ...options });
	const create = async (user: string) => admit(joining(user, await reserve(user)));

	const publish = async (connection: string) => {
		const { line, session: opened } = network.dialed(`https://internal.example/read/${connectionName(connection).join('/')}`);
		const session = await opened;
		const input = Promise.withResolvers<number>();
		const hand = Promise.withResolvers<number>();
		await session.publish(connectionName(connection), { [TRACKS.input]: { subscribed: input.resolve }, [TRACKS.hand]: { subscribed: hand.resolve } });
		let group: Promise<Group> | null = null;
		let samples = 0;
		const sendBytes = async (payload: Uint8Array) => {
			group ??= input.promise.then(alias => session.openGroup(alias, 0));
			await (await group).send(payload);
		};
		return {
			line,
			sendBytes,
			send: (message: InputMessage) => sendBytes(encodeJson(message)),
			point: async (value: Hand) => { session.sendDatagram(await hand.promise, samples++, encodeHand(value)); },
		};
	};
	const report = (user: string, { room, connection }: Admission) => control.handle({ type: 'arrive', user, room, connection });
	const arrive = async (user: string, admission: Admission) => {
		const player = await publish(admission.connection);
		expect(await report(user, admission)).toEqual({ type: 'done' });
		return player;
	};

	const watch = async (room: string) => {
		const session = await network.dialed('https://internal.example/write/games/server').session;
		const received: { group: number; object: number; message: StateMessage }[] = [];
		const echoes: Echo[][] = [];
		await session.subscribe(serverName(room), TRACKS.state, ({ group, object, payload }) => { received.push({ group, object, message: decodeState<NertsTypes>(payload) }); });
		await session.subscribe(serverName(room), TRACKS.echo, ({ payload }) => { echoes.push(decodeEchoes(payload)); });
		const messages = () => received.toSorted((a, b) => a.group - b.group || a.object - b.object).map(({ message }) => message);
		const groups = () => received.map(({ group }) => group);
		return { echoes, messages, groups, snapshot: () => messages().findLast(message => message.type === 'snapshot') };
	};

	const openMatch = async () => {
		const first = await create('u0');
		const players = [await arrive('u0', first)];
		await players[0].send({ type: 'settings', open: true });
		await vi.waitFor(() => { expect(host.get(first.room)!.snapshot().open).toBe(true); });
		const second = await admit(joining('u1', first.room));
		players.push(await arrive('u1', second));
		return { room: host.get(first.room)!, admissions: [first, second], players };
	};
	const startMatch = async () => {
		const match = await openMatch();
		for (const player of match.players) await player.send({ type: 'ready', ready: true });
		await vi.waitFor(() => { expect(match.room.waiting).toBe(false); });
		return match;
	};
	const readRecords = () => readdirSync(directory!).map(name => gunzipSync(readFileSync(join(directory!, name))).toString().trimEnd().split('\n').map(line => JSON.parse(line) as Record<string, unknown>));
	return { network, errors, host, control, onListings, admit, reserve, create, joining, publish, report, arrive, watch, openMatch, startMatch, readRecords };
}

const settle = () => new Promise<void>(resolve => { setImmediate(resolve); });

function holdTimers() {
	vi.useFakeTimers({ toFake: ['setTimeout'] });
	onTestFinished(() => { vi.useRealTimers(); });
	return async () => {
		await settle();
		vi.advanceTimersByTime(ECHO_DELAY + 1);
		await settle();
	};
}

function holdOpening(network: ReturnType<typeof openNetwork>) {
	const reached = Promise.withResolvers<void>();
	const gate = Promise.withResolvers<void>();
	network.opening = () => {
		network.opening = async () => {};
		reached.resolve();
		return gate.promise;
	};
	return { reached: reached.promise, release: gate.resolve };
}

const hand: Hand = { time: 12, inputs: 0, at: { x: 0.5, y: 0.25 }, card: null, reach: { x: 0, y: 0 }, ping: 1, jitter: 1, loss: 0 };

describe('RelayHost', () => {
	test('seats the creator of a room when their connection arrives and publishes the room', async () => {
		const { network, host, create, arrive, watch, errors } = await openServer();
		const admission = await create('u0');
		const { room, connection } = admission;
		expect(admission).toEqual({
			readUrl: 'https://relay.example/read/games/server',
			writeUrl: `https://relay.example/write/games/player/${connection}`,
			room: expect.any(String),
			connection: expect.any(String),
			key: expect.any(String),
		});
		expect(network.relays).toEqual([{ path: 'games/server', closed: false }, { path: `games/player/${connection}`, closed: false }]);
		const { snapshot } = await watch(room);
		const url = `https://relay.example/read/games/player/${connection}`;
		await vi.waitFor(() => { expect(snapshot()).toMatchObject({ stage: { type: 'gathering' }, seats: [{ user: 'u0', connection, url, connected: false }, null] }); });
		await arrive('u0', admission);
		await vi.waitFor(() => { expect(snapshot()).toMatchObject({ seats: [{ user: 'u0', connected: true, owner: true }, null], answered: { [connection]: -1 } }); });
		expect(host.rooms.map(opened => listRoom(opened.entry, 'viewer'))).toMatchObject([{ id: room, users: ['u0'] }]);
		expect(errors).toEqual([]);
	});

	test('admits someone without a seat to watch without opening a relay', async () => {
		const { network, host, admit, create, joining, arrive } = await openServer();
		const admission = await create('u0');
		const { room } = admission;
		const relays = network.relays.length;
		expect(await admit(joining('u1', room))).toMatchObject({ room, writeUrl: null });
		await (await arrive('u0', admission)).send({ type: 'settings', open: true });
		await vi.waitFor(() => { expect(host.get(room)!.snapshot().open).toBe(true); });
		expect(await admit(joining('u1', room, { seat: false }))).toMatchObject({ room, writeUrl: null });
		expect(network.relays.length).toBe(relays);
		expect(await admit(joining('u0', room, { seat: false }))).toMatchObject({ room, writeUrl: expect.any(String) });
		expect(network.relays.length).toBe(relays + 1);
	});

	test('takes the seat of somebody barred only while no match runs', async () => {
		const { host, control, admit, joining, openMatch, startMatch } = await openServer();
		const barred = { seat: false, barred: true };
		const { room } = await openMatch();
		expect(await admit(joining('u1', room.id, barred))).toMatchObject({ writeUrl: null });
		expect(room.seatedAs('u1')).toBeNull();
		expect(await control.handle(joining('u0', room.id, barred))).toEqual({ type: 'noSuchRoom' });
		expect(host.get(room.id)).toBeNull();
		const { room: running } = await startMatch();
		expect(await admit(joining('u1', running.id, barred))).toMatchObject({ writeUrl: expect.any(String) });
		expect(running.seatedAs('u1')).toBe(1);
	});

	test('publishes answers to inputs in order and ignores what it cannot read', async () => {
		const { startMatch, watch } = await openServer();
		const { room, admissions: [{ connection }], players: [player] } = await startMatch();
		const { messages } = await watch(room.id);
		await player.sendBytes(new TextEncoder().encode('nonsense'));
		await player.send({ type: 'turn' });
		await player.send({ type: 'nerts' });
		await vi.waitFor(() => {
			expect(messages().filter(({ type }) => type === 'answer' || type === 'refusal')).toMatchObject([
				{ type: 'answer', connection, input: 3, player: 0, events: [{ type: 'turned', player: 0 }] },
				{ type: 'refusal', connection, input: 4, player: 0, reason: 'illegal' },
			]);
		});
		expect(room.snapshot().answered[connection]).toBe(4);
	});

	test('sends the state again in a new group when a viewer asks for it', async () => {
		const { network, control, create, watch } = await openServer();
		const { room } = await create('u0');
		const { messages, groups } = await watch(room);
		await vi.waitFor(() => { expect(messages().length).toBe(1); });
		const { line } = network.dialed('https://internal.example/write/games/server');
		const streams = line.streams.size;
		expect(await control.handle({ type: 'republish', user: 'viewer', room })).toEqual({ type: 'done' });
		await vi.waitFor(() => { expect(messages()).toMatchObject([{ type: 'snapshot' }, { type: 'snapshot' }]); });
		expect(groups()[1]).toBeGreaterThan(groups()[0]);
		await vi.waitFor(() => { expect(line.streams.size).toBe(streams); });
		expect(await control.handle({ type: 'republish', user: 'viewer', room: 'missing' })).toEqual({ type: 'noSuchRoom' });
	});

	test('echoes the time of each hand with the player who sent it', async () => {
		const { openMatch, watch } = await openServer();
		const { room, players } = await openMatch();
		const { echoes } = await watch(room.id);
		const flush = holdTimers();
		await players[1].point(hand);
		await players[0].point({ ...hand, time: 13 });
		await flush();
		await flush();
		expect(echoes).toEqual([[{ player: 0, time: 13, held: expect.any(Number) }, { player: 1, time: 12, held: expect.any(Number) }]]);
		for (const { held } of echoes.flat()) expect(held).toBeGreaterThan(0);
	});

	test('echoes only the latest hands of each player that fit in one datagram', async () => {
		const { openMatch, watch } = await openServer();
		const { room, players } = await openMatch();
		const { echoes } = await watch(room.id);
		const flush = holdTimers();
		await players[1].point({ ...hand, time: 1000 });
		for (let time = 0; time < 50; time++) await players[0].point({ ...hand, time });
		await flush();
		expect(echoes.flat().map(({ time }) => time)).toEqual([...Array.from({ length: 39 }, (_, index) => index + 11), 1000]);
	});

	test('reports a connection that publishes nothing as unreachable and closes its relay', async () => {
		const { network, host, create, admit, joining, report, arrive } = await openServer();
		const admission = await create('u0');
		expect(await report('u0', admission)).toEqual({ type: 'unreachable' });
		await vi.waitFor(() => { expect(network.playerRelay(admission.connection).closed).toBe(true); });
		expect(host.get(admission.room)!.snapshot().seats).toMatchObject([{ user: 'u0', connected: false, connection: null }, null]);
		expect(await report('u0', admission)).toEqual({ type: 'unreachable' });
		await arrive('u0', await admit(joining('u0', admission.room)));
		expect(host.get(admission.room)!.snapshot().seats).toMatchObject([{ connected: true }, null]);
	});

	test.each(['cannot be dialled', 'is lost'])('closes the relay of a player that %s before they arrive and keeps their seat', async way => {
		const { network, host, reserve, admit, joining, report, arrive } = await openServer();
		const room = await reserve('u0');
		network.down = way === 'cannot be dialled';
		const admission = await admit(joining('u0', room));
		if (way === 'is lost') {
			await settle();
			network.dialed(`https://internal.example/read/games/player/${admission.connection}`).line.close();
		}
		await vi.waitFor(() => { expect(network.playerRelay(admission.connection).closed).toBe(true); });
		expect(host.get(room)!.snapshot().seats).toMatchObject([{ user: 'u0', connection: null }, null]);
		expect(await report('u0', admission)).toEqual({ type: 'unreachable' });
		network.down = false;
		await arrive('u0', await admit(joining('u0', room)));
	});

	test('gives up a seat and its relay when nobody arrives while the relay lets them in', async () => {
		const { network, host, reserve, admit, joining } = await openServer();
		network.lifetime = 100;
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		onTestFinished(() => { vi.useRealTimers(); });
		const room = await reserve('u0');
		const { connection } = await admit(joining('u0', room));
		vi.advanceTimersByTime(99_999);
		await settle();
		expect(network.playerRelay(connection).closed).toBe(false);
		vi.advanceTimersByTime(1);
		await settle();
		expect(network.playerRelay(connection).closed).toBe(true);
		expect(host.rooms).toEqual([]);
	});

	test.each(['cannot be dialled', 'is lost'])('gives up the seat of a player whose relay %s when they do not join again while it lets them in', async way => {
		const { network, host, reserve, admit, joining } = await openServer();
		network.lifetime = 100;
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		onTestFinished(() => { vi.useRealTimers(); });
		const room = await reserve('u0');
		const join = async () => {
			network.down = way === 'cannot be dialled';
			const { connection } = await admit(joining('u0', room));
			await settle();
			if (way === 'is lost') network.dialed(`https://internal.example/read/games/player/${connection}`).line.close();
			while (!network.playerRelay(connection).closed) await settle();
		};
		await join();
		vi.advanceTimersByTime(60_000);
		await join();
		vi.advanceTimersByTime(99_999);
		expect(host.rooms).toMatchObject([{ users: ['u0'] }]);
		vi.advanceTimersByTime(1);
		expect(host.rooms).toEqual([]);
	});

	test('keeps the seat of a player who arrives after a relay was lost', async () => {
		const { network, host, reserve, admit, arrive, joining } = await openServer();
		network.lifetime = 100;
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		onTestFinished(() => { vi.useRealTimers(); });
		const room = await reserve('u0');
		const { connection } = await admit(joining('u0', room));
		await settle();
		network.dialed(`https://internal.example/read/games/player/${connection}`).line.close();
		await arrive('u0', await admit(joining('u0', room)));
		vi.advanceTimersByTime(100_000);
		await settle();
		expect(host.get(room)!.snapshot().seats).toMatchObject([{ user: 'u0', connected: true }, null]);
	});

	test('keeps the seat of a player in a running match and everyone who arrived when a relay lets nobody in any more', async () => {
		const { network, startMatch, admit, joining } = await openServer();
		network.lifetime = 100;
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		onTestFinished(() => { vi.useRealTimers(); });
		const { room, admissions, players } = await startMatch();
		players[1].line.close();
		await vi.waitFor(() => { expect(room.snapshot().seats[1]).toMatchObject({ connected: false }); });
		const { connection } = await admit(joining('u1', room.id));
		vi.advanceTimersByTime(100_000);
		await settle();
		expect(network.playerRelay(connection).closed).toBe(true);
		expect(network.playerRelay(admissions[0].connection).closed).toBe(false);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'playing' }, seats: [{ user: 'u0', connected: true }, { user: 'u1', connection: null }] });
	});

	test.each(['unseat', 'leave'])('closes the connection and the relay of a player who loses their seat by %s', async way => {
		const { network, control, openMatch } = await openServer();
		const { room, admissions: [, { connection }], players } = await openMatch();
		if (way === 'unseat') await players[0].send({ type: 'unseat', user: 'u1', connection });
		else await control.handle({ type: 'leave', user: 'u1', room: room.id, surrender: false });
		await vi.waitFor(() => { expect(network.playerRelay(connection).closed).toBe(true); });
		await players[1].line.near.closed;
		expect(room.users).toEqual(['u0']);
	});

	test.each([[true, 'done'], [false, 'unreachable']] as const)('gives two simultaneous reports of one connection the same answer (published: %s)', async (published, type) => {
		const { host, create, publish, report } = await openServer();
		const admission = await create('u0');
		if (published) await publish(admission.connection);
		const connected = () => host.get(admission.room)!.snapshot().seats[0]?.connected;
		const answers = await Promise.all([1, 2].map(async () => ({ ...await report('u0', admission), connected: connected() })));
		expect(answers).toEqual([1, 2].map(() => ({ type, connected: published })));
	});

	test('refuses the arrival of a connection by someone else', async () => {
		const { openMatch, report, host } = await openServer();
		const { admissions } = await openMatch();
		expect(await report('u1', admissions[0])).toEqual({ type: 'superseded' });
		expect(await report('u0', admissions[0])).toEqual({ type: 'done' });
		expect(listRoom(host.get(admissions[0].room)!.entry, 'viewer')?.users).toEqual(['u0', 'u1']);
	});

	test('replaces the connection of a player who joins again and closes the old one', async () => {
		const { network, create, admit, joining, report, arrive, host } = await openServer();
		const first = await create('u0');
		const old = await arrive('u0', first);
		const second = await admit(joining('u0', first.room));
		expect(await report('u0', first)).toEqual({ type: 'superseded' });
		const player = await arrive('u0', second);
		await vi.waitFor(() => { expect(network.playerRelay(first.connection).closed).toBe(true); });
		await old.line.near.closed;
		expect(network.playerRelay(second.connection).closed).toBe(false);
		await player.send({ type: 'settings', size: 4 });
		await vi.waitFor(() => { expect(host.get(first.room)!.snapshot()).toMatchObject({ seats: [{ connection: second.connection, connected: true }, null, null, null] }); });
	});

	test('closes a connection that is replaced before it arrives', async () => {
		const { network, create, admit, joining, report } = await openServer();
		const first = await create('u0');
		const second = await admit(joining('u0', first.room));
		await vi.waitFor(() => { expect(network.playerRelay(first.connection).closed).toBe(true); });
		expect(network.playerRelay(second.connection).closed).toBe(false);
		expect(await report('u0', first)).toEqual({ type: 'superseded' });
	});

	test('does not seat a connection that is replaced while it arrives', async () => {
		const { network, host, create, publish, report } = await openServer();
		const admission = await create('u0');
		await publish(admission.connection);
		const arriving = report('u0', admission);
		const room = host.get(admission.room)!;
		room.admit('u0', 'next', () => '');
		expect(await arriving).toEqual({ type: 'superseded' });
		expect(room.snapshot().seats).toMatchObject([{ connection: 'next', connected: false }, null]);
		await vi.waitFor(() => { expect(network.playerRelay(admission.connection).closed).toBe(true); });
	});

	test('lets a player come back to their own running match', async () => {
		const { startMatch, admit, joining, arrive } = await openServer();
		const { room, players } = await startMatch();
		players[1].line.close();
		await vi.waitFor(() => { expect(room.snapshot().seats).toMatchObject([{ connected: true }, { connected: false }]); });
		const player = await arrive('u1', await admit(joining('u1', room.id)));
		await player.send({ type: 'turn' });
		await vi.waitFor(() => { expect(room.snapshot()).toMatchObject({ stage: { type: 'playing', game: { players: [{ waste: [] }, { waste: [{}, {}, {}].map(() => expect.any(Number)) }] } }, seats: [{}, { user: 'u1', connected: true }] }); });
	});

	test.each(['endRequests', 'close'] as const)('keeps the seat and closes the relay when the connection is lost by %s', async way => {
		const { network, openMatch } = await openServer();
		const { room, admissions, players } = await openMatch();
		players[1].line[way]();
		await vi.waitFor(() => { expect(network.playerRelay(admissions[1].connection).closed).toBe(true); });
		expect(room.snapshot().seats).toMatchObject([{ user: 'u0', connected: true }, { user: 'u1', connected: false, connection: null }]);
		expect(network.playerRelay(admissions[0].connection).closed).toBe(false);
	});

	test('ends the connection of a player whose input cannot be handled and lets them come back', async () => {
		const { network, startMatch, admit, joining, arrive } = await openServer();
		const { room, admissions, players } = await startMatch();
		vi.spyOn(room, 'receive').mockImplementationOnce(() => { throw new Error('broken'); });
		await players[1].send({ type: 'turn' });
		await vi.waitFor(() => { expect(network.playerRelay(admissions[1].connection).closed).toBe(true); });
		expect(room.snapshot().seats).toMatchObject([{ user: 'u0', connected: true }, { user: 'u1', connected: false, connection: null }]);
		await arrive('u1', await admit(joining('u1', room.id)));
		expect(room.snapshot().seats).toMatchObject([{ connected: true }, { user: 'u1', connected: true }]);
	});

	test('admits someone to watch when their seat is taken while the relay opens', async () => {
		const { network, host, control, openMatch, admit, joining } = await openServer();
		const { room } = await openMatch();
		await control.handle({ type: 'leave', user: 'u1', room: room.id, surrender: false });
		const { reached, release } = holdOpening(network);
		const slow = admit(joining('slow', room.id));
		await reached;
		room.admit('fast', 'fast', () => '');
		room.attach('fast');
		release();
		const admission = await slow;
		expect(admission).toMatchObject({ room: room.id, writeUrl: null });
		await vi.waitFor(() => { expect(network.playerRelay(admission.connection).closed).toBe(true); });
		expect(host.get(room.id)!.users).toEqual(['u0', 'fast']);
	});

	test('answers that there is no such room when it is discarded while the relay opens', async () => {
		const { network, control, openMatch, joining } = await openServer();
		const { room } = await openMatch();
		await control.handle({ type: 'leave', user: 'u1', room: room.id, surrender: false });
		const { reached, release } = holdOpening(network);
		const response = control.handle(joining('u2', room.id));
		await reached;
		await control.handle({ type: 'leave', user: 'u0', room: room.id, surrender: false });
		release();
		expect(await response).toEqual({ type: 'noSuchRoom' });
		await vi.waitFor(() => { expect(network.relays.slice(1).every(({ closed }) => closed)).toBe(true); });
		expect(await control.handle(joining('u2', room.id))).toEqual({ type: 'noSuchRoom' });
	});

	test('keeps the seat in another room whose match starts while the relay opens', async () => {
		const { network, control, create, arrive, openMatch, joining, host } = await openServer();
		const { room, players } = await openMatch();
		const next = await create('u2');
		await (await arrive('u2', next)).send({ type: 'settings', open: true });
		await vi.waitFor(() => { expect(host.get(next.room)!.snapshot().open).toBe(true); });
		const { reached, release } = holdOpening(network);
		const response = control.handle(joining('u1', next.room));
		await reached;
		for (const player of players) await player.send({ type: 'ready', ready: true });
		await vi.waitFor(() => { expect(room.waiting).toBe(false); });
		release();
		expect(await response).toEqual({ type: 'seatedElsewhere', room: room.id });
		await vi.waitFor(() => { expect(network.relays.at(-1)!.closed).toBe(true); });
		expect(room.users).toEqual(['u0', 'u1']);
		expect(host.get(next.room)!.users).toEqual(['u2']);
	});

	test('asks before leaving a running match for another room and then surrenders it', async () => {
		const { network, control, startMatch, create, arrive, host, joining } = await openServer();
		const { room } = await startMatch();
		const other = await create('u2');
		await (await arrive('u2', other)).send({ type: 'settings', open: true });
		await vi.waitFor(() => { expect(host.get(other.room)!.snapshot().open).toBe(true); });
		const relays = network.relays.length;
		expect(await control.handle(joining('u1', other.room))).toEqual({ type: 'seatedElsewhere', room: room.id });
		expect(await control.handle({ type: 'create', game: 'nerts', user: 'u1', leaveOther: false })).toEqual({ type: 'seatedElsewhere', room: room.id });
		expect(network.relays.length).toBe(relays);
		expect(host.rooms.length).toBe(2);
		const response = await control.handle({ type: 'create', game: 'nerts', user: 'u1', leaveOther: true });
		expect(response).toEqual({ type: 'created', room: expect.any(String) });
		if (response.type !== 'created') throw new Error(response.type);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'playing' }, seats: [{ user: 'u0' }, { user: 'u1' }] });
		expect(await control.handle(joining('u1', response.room))).toMatchObject({ type: 'admission', admission: { writeUrl: expect.any(String) } });
		expect(room.snapshot()).toMatchObject({ stage: { type: 'finished', winners: [0] }, seats: [{ user: 'u0' }, null] });
		expect(await create('u0')).toMatchObject({ writeUrl: expect.any(String) });
	});

	test('asks before joining a new room when the match in the other one started after it was created', async () => {
		const { network, control, host, openMatch, reserve, joining } = await openServer();
		const { room, players } = await openMatch();
		const created = await reserve('u1');
		for (const player of players) await player.send({ type: 'ready', ready: true });
		await vi.waitFor(() => { expect(room.waiting).toBe(false); });
		const relays = network.relays.length;
		const request = joining('u1', created, { seat: false });
		expect(await control.handle(request)).toEqual({ type: 'seatedElsewhere', room: room.id });
		expect(network.relays.length).toBe(relays);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'playing' }, seats: [{ user: 'u0' }, { user: 'u1', connected: true }] });
		expect(await control.handle({ ...request, leaveOther: true })).toMatchObject({ type: 'admission' });
		expect(room.snapshot()).toMatchObject({ stage: { type: 'finished', winners: [0] } });
		expect(host.get(created)!.users).toEqual(['u1']);
	});

	test('asks again when a later match started than the one that was given up for the new room', async () => {
		const { control, startMatch, admit, joining, arrive } = await openServer();
		const { room, players } = await startMatch();
		const response = await control.handle({ type: 'create', game: 'nerts', user: 'u1', leaveOther: true });
		if (response.type !== 'created') throw new Error(response.type);
		await control.handle({ type: 'leave', user: 'u0', room: room.id, surrender: true });
		const guest = await arrive('u2', await admit(joining('u2', room.id)));
		for (const player of [players[1], guest]) await player.send({ type: 'ready', ready: true });
		await vi.waitFor(() => { expect(room.waiting).toBe(false); });
		expect(await control.handle(joining('u1', response.room))).toEqual({ type: 'seatedElsewhere', room: room.id });
	});

	test('leaves a waiting room when its only player takes a seat in another', async () => {
		const { network, create, host } = await openServer();
		const first = await create('u0');
		const second = await create('u0');
		expect(host.get(first.room)).toBeNull();
		expect(host.rooms).toMatchObject([{ id: second.room, users: ['u0'] }]);
		await vi.waitFor(() => { expect(network.playerRelay(first.connection).closed).toBe(true); });
	});

	test('handles the requests of one user one after another', async () => {
		const { network, control, reserve, create, admit, joining, host } = await openServer();
		const room = await reserve('u0');
		const { reached, release } = holdOpening(network);
		const first = control.handle(joining('u0', room));
		await reached;
		const second = control.handle({ type: 'create', game: 'nerts', user: 'u0', leaveOther: false });
		await create('u1');
		expect(host.rooms.map(({ users }) => users)).toEqual([['u0'], ['u1']]);
		release();
		const responses = await Promise.all([first, second]);
		expect(responses.map(({ type }) => type)).toEqual(['admission', 'created']);
		expect(host.rooms.map(({ users }) => users)).toEqual([['u0'], ['u1'], ['u0']]);
		await admit(joining('u0', host.rooms[2].id));
		expect(host.rooms.map(({ users }) => users)).toEqual([['u1'], ['u0']]);
	});

	test('keeps the other room of the creator until a relay opens for the new one', async () => {
		const { network, control, startMatch, admit, joining, host } = await openServer();
		const { room } = await startMatch();
		network.opening = async () => { throw new Error('relay refused'); };
		const reserve = async () => {
			const response = await control.handle({ type: 'create', game: 'nerts', user: 'u1', leaveOther: true });
			if (response.type !== 'created') throw new Error(response.type);
			await expect(control.handle(joining('u1', response.room))).rejects.toThrow('relay refused');
			return response.room;
		};
		const first = await reserve();
		expect(room.snapshot()).toMatchObject({ stage: { type: 'playing' }, seats: [{ user: 'u0' }, { user: 'u1', connected: true }] });
		const second = await reserve();
		expect(host.get(first)).toBeNull();
		expect(host.rooms.map(({ id }) => id)).toEqual([room.id, second]);
		network.opening = async () => {};
		await admit(joining('u1', room.id));
		expect(host.rooms.map(({ id }) => id)).toEqual([room.id]);
		expect(room.snapshot().stage.type).toBe('playing');
	});

	test('keeps the seat of the creator while no relay can be opened and goes on with the next request', async () => {
		const { network, control, reserve, admit, joining, host } = await openServer();
		network.opening = async () => { throw new Error('relay refused'); };
		const room = await reserve('u0');
		await expect(control.handle(joining('u0', room))).rejects.toThrow('relay refused');
		expect(host.rooms).toMatchObject([{ users: ['u0'] }]);
		network.opening = async () => {};
		expect(await admit(joining('u0', room))).toMatchObject({ room, writeUrl: expect.any(String) });
	});

	test('seats the creator of a room without opening a relay', async () => {
		const { network, host, control, reserve, joining } = await openServer();
		const room = await reserve('u0');
		expect(network.relays.map(({ path }) => path)).toEqual(['games/server']);
		expect(host.get(room)!.snapshot().seats).toMatchObject([{ user: 'u0', connection: null, url: null, connected: false, owner: false }, null]);
		expect(listRoom(host.get(room)!.entry, 'viewer')).toBeNull();
		expect(await control.handle(joining('u1', room))).toMatchObject({ type: 'admission', admission: { writeUrl: null } });
		expect(host.rooms).toMatchObject([{ id: room, users: ['u0'] }]);
	});

	test('discards a new room when the match of its creator starts while the room is published', async () => {
		const { control, host, openMatch } = await openServer();
		const { room, admissions } = await openMatch();
		const response = control.handle({ type: 'create', game: 'nerts', user: 'u1', leaveOther: false });
		while (host.rooms.length === 1) await Promise.resolve();
		for (const { connection } of admissions) room.receive(connection, 9, { type: 'ready', ready: true });
		expect(room.waiting).toBe(false);
		expect(await response).toEqual({ type: 'seatedElsewhere', room: room.id });
		expect(host.rooms.map(({ id }) => id)).toEqual([room.id]);
		expect(room.users).toEqual(['u0', 'u1']);
	});

	test('goes on with the requests waiting behind one that fails', async () => {
		const { host, control, reserve, joining } = await openServer();
		const room = await reserve('u0');
		vi.spyOn(host, 'get').mockImplementationOnce(() => { throw new Error('broken'); });
		const responses = await Promise.allSettled([1, 2].map(() => control.handle(joining('u0', room))));
		expect(responses).toMatchObject([{ status: 'rejected' }, { status: 'fulfilled', value: { type: 'admission' } }]);
	});

	test('discards a room whose name the relay refuses', async () => {
		const { network, control, create, host, errors } = await openServer();
		await create('u0');
		network.refusing = true;
		expect(await control.handle({ type: 'create', game: 'nerts', user: 'u1', leaveOther: false })).toEqual({ type: 'unreachable' });
		expect(errors).toEqual([new Error('refused 16')]);
		expect(host.rooms).toMatchObject([{ users: ['u0'] }]);
	});

	test('discards a room when its last player leaves', async () => {
		const { network, control, create, arrive, watch, host, onListings } = await openServer();
		const admission = await create('u0');
		await arrive('u0', admission);
		const announced: number[] = [];
		onListings.mockImplementation(() => { announced.push(host.rooms.length); });
		expect(await control.handle({ type: 'leave', user: 'u0', room: admission.room, surrender: false })).toEqual({ type: 'done' });
		expect(host.get(admission.room)).toBeNull();
		expect(announced.at(-1)).toBe(0);
		await vi.waitFor(() => { expect(network.playerRelay(admission.connection).closed).toBe(true); });
		await expect(watch(admission.room)).rejects.toThrow('refused');
		expect(await control.handle({ type: 'leave', user: 'u0', room: admission.room, surrender: false })).toEqual({ type: 'noSuchRoom' });
	});

	test('answers unreachable while the relay cannot be reached and tries again on the next request', async () => {
		const { network, control, create, joining, errors } = await openServer();
		network.down = true;
		expect(await control.handle({ type: 'create', game: 'nerts', user: 'u0', leaveOther: false })).toEqual({ type: 'unreachable' });
		expect(await control.handle(joining('u0', 'room'))).toEqual({ type: 'unreachable' });
		expect(errors).toEqual([new Error('down'), new Error('down')]);
		network.down = false;
		expect(await create('u0')).toMatchObject({ writeUrl: expect.any(String) });
	});

	test('connects to the relay again when it is lost and publishes the rooms again', async () => {
		const { network, host, startMatch, watch, errors } = await openServer();
		const { room, players } = await startMatch();
		await watch(room.id);
		const url = 'https://internal.example/write/games/server';
		const lost = network.dialed(url);
		lost.line.close();
		await vi.waitFor(() => { expect(network.dialed(url)).not.toBe(lost); });
		await host.link.connect();
		const { streams } = network.dialed(url).line;
		const before = streams.size;
		room.sendSnapshot();
		await settle();
		expect(streams.size).toBe(before);
		const { snapshot, messages } = await vi.waitFor(() => watch(room.id));
		await vi.waitFor(() => { expect(snapshot()).toMatchObject({ stage: { type: 'playing', round: 1 }, seats: [{ connected: true }, { connected: true }] }); });
		await players[0].send({ type: 'turn' });
		await vi.waitFor(() => { expect(messages().at(-1)).toMatchObject({ type: 'answer', player: 0 }); });
		expect(errors).toEqual([]);
	});

	test('closes a new connection to the relay that refuses its rooms and tries again on the next request', async () => {
		const { network, create, watch, errors } = await openServer();
		const { room } = await create('u0');
		const url = 'https://internal.example/write/games/server';
		const lost = network.dialed(url);
		network.refusing = true;
		lost.line.close();
		await vi.waitFor(() => { expect(errors).toEqual([new Error('refused 16')]); });
		const refused = network.dialed(url);
		expect(refused).not.toBe(lost);
		await refused.line.near.closed;
		network.refusing = false;
		const next = await create('u1');
		expect(network.dialed(url)).not.toBe(refused);
		for (const [id, user] of [[room, 'u0'], [next.room, 'u1']]) {
			const { snapshot } = await watch(id);
			await vi.waitFor(() => { expect(snapshot()).toMatchObject({ seats: [{ user }, null] }); });
		}
	});

	test('closes the relay of a player only once', async () => {
		const { network, host, control, create } = await openServer();
		const { room, connection } = await create('u0');
		await control.handle({ type: 'leave', user: 'u0', room, surrender: false });
		await vi.waitFor(() => { expect(network.playerRelay(connection).closed).toBe(true); });
		await host.stop();
		expect(network.closings).toEqual([`games/player/${connection}`, 'games/server']);
	});

	test('reports a relay that cannot be closed', async () => {
		const { network, control, create, errors } = await openServer();
		const { room } = await create('u0');
		network.closing = async () => { throw new Error('relay stays'); };
		await control.handle({ type: 'leave', user: 'u0', room, surrender: false });
		await vi.waitFor(() => { expect(errors).toEqual([new Error('relay stays')]); });
	});

	test('does not connect to the relay again after it stops', async () => {
		const { network, host, control, create, errors } = await openServer();
		const { room } = await create('u0');
		await host.stop();
		await settle();
		const dials = network.dials.length;
		expect(await control.handle({ type: 'create', game: 'nerts', user: 'u1', leaveOther: false })).toEqual({ type: 'unreachable' });
		expect(network.dials.length).toBe(dials);
		expect(host.rooms.map(({ id }) => id)).toEqual([room]);
		expect(errors).toMatchObject([{ name: 'AbortError' }]);
	});

	test('closes a connection to the relay that opens after it stops', async () => {
		const { network, host, errors } = await openServer();
		const connecting = host.link.connect();
		await host.stop();
		await expect(connecting).rejects.toMatchObject({ name: 'AbortError' });
		await network.dialed('https://internal.example/write/games/server').line.near.closed;
		expect(host.link.session).toBeNull();
		expect(errors).toEqual([]);
	});

	test('lets the provider prepare before it opens the first relay', async () => {
		const network = openNetwork();
		const onError = vi.fn();
		const prepare = vi.fn(async () => {
			await settle();
			expect(network.relays).toEqual([]);
		});
		await RelayHost.open({ nerts, daifugo }, { ...network.provider, prepare }, network.connect, null, onError, () => {});
		expect(prepare.mock.calls).toEqual([[onError]]);
		expect(network.relays).toMatchObject([{ path: 'games/server' }]);
	});

	test('closes every relay and finishes the record when it stops', async () => {
		const { network, host, startMatch, readRecords, errors } = await openServer({ records: true });
		const { room } = await startMatch();
		const dials = network.dials.length;
		await host.stop();
		await network.dialed('https://internal.example/write/games/server').line.near.closed;
		room.sendSnapshot();
		expect(network.relays.map(({ closed }) => closed)).toEqual([true, true, true]);
		const records = readRecords();
		expect(records.length).toBe(1);
		const [lines] = records;
		expect(lines.map(({ type }) => type).slice(0, 2)).toEqual(['match', 'round']);
		expect(lines.some(({ type }) => type === 'ended')).toBe(false);
		await new Promise(resolve => { setTimeout(resolve, 50); });
		expect(readRecords().length).toBe(1);
		expect(network.dials.length).toBe(dials);
		expect(errors).toEqual([]);
	});

	test('records each match in its own file from the first deal to the winner', async () => {
		const { control, startMatch, admit, joining, arrive, readRecords } = await openServer({ records: true });
		const { room, players } = await startMatch();
		const view = gameIn(room);
		await players[0].send({ type: 'turn' });
		await players[1].point(hand);
		await vi.waitFor(() => { expect(gameIn(room).players[0].waste.length).toBe(3); });
		const waste = gameIn(room).players[0].waste;
		await settle();
		await control.handle({ type: 'leave', user: 'u1', room: room.id, surrender: true });
		const [first] = await vi.waitFor(() => readRecords());
		expect(first.filter(({ type }) => type !== 'seats' && type !== 'hand')).toEqual([
			{ at: expect.any(Number), type: 'match', game: 'nerts', startedAt: expect.any(String), seats: 2 },
			{ at: expect.any(Number), type: 'round', round: 1, view },
			{ at: expect.any(Number), type: 'input', player: 0, input: 2, message: { type: 'turn' } },
			{ at: expect.any(Number), type: 'accepted', player: 0, input: 2, events: [{ type: 'turned', player: 0, cards: waste }] },
			{ at: expect.any(Number), type: 'ended', winners: [0] },
		]);
		expect(first.filter(({ type }) => type === 'hand')).toMatchObject([{ player: 1, sent: 12, position: [0.5, 0.25] }]);
		const guest = await arrive('u2', await admit(joining('u2', room.id)));
		for (const player of [players[0], guest]) await player.send({ type: 'ready', ready: true });
		await vi.waitFor(() => { expect(room.waiting).toBe(false); });
		await control.handle({ type: 'leave', user: 'u0', room: room.id, surrender: true });
		const records = await vi.waitFor(() => {
			const read = readRecords();
			expect(read.length).toBe(2);
			return read;
		});
		expect(records.map(lines => lines.find(({ type }) => type === 'ended')!.winners).toSorted()).toEqual([[0], [1]]);
	});
});

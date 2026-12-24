/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Session, decodeHand, decodeMessage, encodeEchoes, encodeHand, encodeJson } from 'misskey-games';
import { gathering, seat, snapshot } from './helper.js';
import type { Admission, GameTypes, Gauge, Group, Hand, HandState, InputFields, InputMessage, Seat, StateMessage } from 'misskey-games';
import type { Received } from 'misskey-games/moq/session.js';
import { RoomConnection } from '@/utility/games/connection.js';

const READ = 'https://relay.test/read';
const WRITE = 'https://relay.test/write';
const HAND_ALIAS = 1;
const INPUT_ALIAS = 2;
const PLAYING: Admission = { readUrl: READ, writeUrl: WRITE, room: 'room', connection: 'c0', key: null };
const WATCHING: Admission = { ...PLAYING, writeUrl: null };
const HELD: HandState = { at: { x: 1, y: 2 }, card: 3, reach: { x: 0.5, y: 0.25 } };
const HAND: Hand = { ...HELD, time: 1, inputs: 0, ping: 4, jitter: 5, loss: 6 };
const AUDIENCE: StateMessage = { type: 'audience', audience: [] };
const RULES = { designs: { colors: 2, patterns: 1 }, decodeInput: ({ type }: InputFields) => type === 'turn' ? { type } : null };

type Subscription = { receive: (received: Received) => void; end: () => void };

let log: string[];
let sessions: Map<string, FakeSession>;
let refused: Set<string>;
let subscribeInput: boolean;
let openGroup: (group: Group) => Promise<Group>;
let openSession: () => Promise<void>;
let onSubscribe: (track: string) => void;
let closedTransports: string[];

class FakeSession {
	private readonly closing = Promise.withResolvers<void>();
	public readonly closed = this.closing.promise;
	public readonly subscriptions = new Map<string, Subscription>();
	public readonly inputs: (InputMessage | null)[] = [];
	public readonly hands: Hand[] = [];
	public subscribed: Record<string, (alias: number) => void> = {};
	public open = true;

	public close(): void {
		this.open = false;
		this.closing.resolve();
	}

	public async subscribe(name: string[], track: string, receive: (received: Received) => void): Promise<{ ended: Promise<void> }> {
		log.push(`subscribe ${[...name, track].join('/')}`);
		onSubscribe(track);
		const ended = Promise.withResolvers<void>();
		this.subscriptions.set(track, { receive, end: ended.resolve });
		return { ended: ended.promise };
	}

	public async offer(name: string[], tracks: Record<string, { subscribed: (alias: number) => void }>): Promise<void> {
		log.push(`offer ${name.join('/')} ${Object.keys(tracks)}`);
		this.subscribed = Object.fromEntries(Object.entries(tracks).map(([track, { subscribed }]) => [track, subscribed]));
		this.subscribed.hand(HAND_ALIAS);
		if (subscribeInput) this.subscribed.input(INPUT_ALIAS);
	}

	public async openGroup(alias: number, number: number): Promise<Group> {
		log.push(`group ${alias}/${number}`);
		const { inputs } = this;
		return openGroup({
			get objects() { return inputs.length; },
			send: async payload => { inputs.push(decodeMessage(payload, RULES)); },
			end: async () => {},
		});
	}

	public sendDatagram(alias: number, group: number, payload: Uint8Array): void {
		expect([alias, group]).toEqual([HAND_ALIAS, this.hands.length]);
		this.hands.push(decodeHand(payload)!);
	}
}

const other = (state: Partial<Seat> = {}): Seat => seat(1, { url: 'https://relay.test/other', ...state });
const withSeats = (...seats: (Seat | null)[]) => snapshot(gathering, { seats });
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function sendState(message: StateMessage, group = 0, object = 0): void {
	sessions.get(READ)!.subscriptions.get('state')!.receive({ group, object, payload: encodeJson(message) });
}

function sendHand(url: string, hand: Hand = HAND): void {
	sessions.get(url)!.subscriptions.get('hand')!.receive({ group: 0, object: 0, payload: encodeHand(hand) });
}

function open(admission: Admission, sync: () => unknown = () => sendState(withSeats(seat(0), null)), signal = new AbortController().signal) {
	const states: StateMessage[] = [];
	const hands: [string, Hand | null][] = [];
	const gauges: Gauge[] = [];
	const opening = RoomConnection.open<GameTypes>(admission, {
		state: message => { states.push(message); },
		hand: (from, hand) => { hands.push([from, hand]); },
		gauge: gauge => { gauges.push(gauge); },
		sample: () => HELD,
		sync: async () => {
			log.push('sync');
			await sync();
		},
	}, signal);
	return { opening, states, hands, gauges };
}

async function opened(admission: Admission, sync?: () => unknown) {
	const { opening, ...received } = open(admission, sync);
	const connection = await opening;
	if (connection === 'displaced') throw new Error('displaced');
	connection.follow();
	return { connection, ...received };
}

beforeEach(() => {
	log = [];
	sessions = new Map();
	refused = new Set();
	subscribeInput = true;
	openGroup = async group => group;
	openSession = async () => {};
	onSubscribe = () => {};
	closedTransports = [];
	vi.stubGlobal('WebTransport', class {
		constructor(public readonly url: string) {}

		public close(): void {
			closedTransports.push(this.url);
		}
	});
	vi.spyOn(Session, 'open').mockImplementation(async transport => {
		const { url } = transport as unknown as { url: string };
		log.push(`open ${url}`);
		if (refused.has(url)) throw new Error('refused');
		await openSession();
		const session = new FakeSession();
		sessions.set(url, session);
		return session as unknown as Session;
	});
});

afterEach(() => {
	for (const session of sessions.values()) session.close();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('opening', () => {
	test('follows the order state, echo, offer, sync, input', async () => {
		await opened(PLAYING);
		expect(log).toEqual([
			`open ${READ}`,
			`open ${WRITE}`,
			'subscribe games/server/room/state',
			'subscribe games/server/room/echo',
			'offer games/player/c0 hand,input',
			'sync',
			`group ${INPUT_ALIAS}/0`,
		]);
	});

	test('only reads the state for a spectator', async () => {
		const { connection, states, gauges } = await opened(WATCHING);
		expect(log).toEqual([`open ${READ}`, 'subscribe games/server/room/state', 'sync']);
		expect(states).toHaveLength(1);
		expect(connection.send({ type: 'turn' })).toBeNull();
		expect(gauges).toEqual([]);
	});

	test('waits for the input subscription and for the own seat to be connected', async () => {
		subscribeInput = false;
		const done = vi.fn();
		const { opening } = open(PLAYING, () => sendState(withSeats(seat(0, { connected: false }), null)));
		void opening.then(done);
		await settle();
		sessions.get(WRITE)!.subscribed.input(INPUT_ALIAS);
		await settle();
		sendState({ type: 'seats', seats: [seat(0), null] }, 0, 1);
		await settle();
		expect(done).not.toHaveBeenCalled();
		sendState(withSeats(seat(0), null), 1);
		await opening;
		expect(log.at(-1)).toBe(`group ${INPUT_ALIAS}/0`);
	});

	test('closes the other session when one cannot be opened', async () => {
		refused.add(WRITE);
		await expect(open(PLAYING).opening).rejects.toThrow('refused');
		await settle();
		expect(sessions.get(READ)!.open).toBe(false);
	});

	test.each([['a player', PLAYING], ['a spectator', WATCHING]])('passes on a failed sync of %s and closes the sessions', async (_, admission) => {
		const error = Object.assign(new Error('missing'), { code: 'NO_SUCH_ROOM' });
		await expect(open(admission, () => { throw error; }).opening).rejects.toBe(error);
		expect([...sessions.values()].some(session => session.open)).toBe(false);
	});

	test('fails when a session closes before the input is open', async () => {
		subscribeInput = false;
		const { opening } = open(PLAYING);
		const failure = expect(opening).rejects.toThrow('closed');
		await settle();
		sessions.get(READ)!.close();
		await failure;
		expect(sessions.get(WRITE)!.open).toBe(false);
	});

	test('fails when the input cannot be opened', async () => {
		openGroup = async () => { throw new Error('refused'); };
		await expect(open(PLAYING).opening).rejects.toThrow('refused');
		expect([...sessions.values()].some(session => session.open)).toBe(false);
	});

	test.each([
		['fails', 'closes', () => sessions.get(READ)!.close()],
		['reports the taken seat', 'loses the seat', () => sendState(withSeats(seat(0, { connection: 'c9' }), null), 1)],
	])('%s when the connection %s as the input opens', async (outcome, _, act) => {
		openGroup = async group => {
			act();
			await Promise.resolve();
			return group;
		};
		const { opening, gauges } = open(PLAYING);
		if (outcome === 'fails') await expect(opening).rejects.toThrow('closed');
		else expect(await opening).toBe('displaced');
		expect(gauges).toEqual([]);
	});

	test('stops at the abort while the sessions open', async () => {
		const attempt = new AbortController();
		const gate = Promise.withResolvers<void>();
		openSession = () => gate.promise;
		const failure = expect(open(PLAYING, undefined, attempt.signal).opening).rejects.toThrow();
		attempt.abort();
		expect(closedTransports).toEqual([READ, WRITE]);
		gate.resolve();
		await failure;
		expect([...sessions.values()].some(session => session.open)).toBe(false);
		expect(log).toEqual([`open ${READ}`, `open ${WRITE}`]);
	});

	test.each([['a player', PLAYING, 'echo'], ['a spectator', WATCHING, 'state']])('does not ask for the state of %s after the abort', async (_, admission, last) => {
		const attempt = new AbortController();
		onSubscribe = track => { if (track === last) attempt.abort(); };
		await expect(open(admission, undefined, attempt.signal).opening).rejects.toThrow('closed');
		expect(log).not.toContain('sync');
		expect([...sessions.values()].some(session => session.open)).toBe(false);
	});

	test('outlasts an abort that comes once it is open', async () => {
		const attempt = new AbortController();
		const { opening } = open(PLAYING, undefined, attempt.signal);
		const connection = await opening as RoomConnection<GameTypes>;
		attempt.abort();
		expect(connection.send({ type: 'turn' })).toBe(0);
		expect(closedTransports).toEqual([]);
	});

	test('reports that the seat was taken by another connection', async () => {
		subscribeInput = false;
		const { opening, states } = open(PLAYING);
		await settle();
		sendState({ type: 'seats', seats: [seat(0, { connection: 'c9' }), null] }, 0, 1);
		expect(await opening).toBe('displaced');
		expect(states).toHaveLength(1);
		expect([...sessions.values()].some(session => session.open)).toBe(false);
	});

	test('prefers the taken seat to the failure of the sync', async () => {
		const { opening } = open(PLAYING, () => {
			sendState(withSeats(seat(0), null));
			sendState(withSeats(seat(0, { connection: 'c9' }), null), 1);
			throw new Error('superseded');
		});
		expect(await opening).toBe('displaced');
	});
});

describe('state', () => {
	test('is read from the start of a group and never from an older one', async () => {
		const { states } = await opened(WATCHING, () => {});
		const messages = [0, 1, 2].map(size => withSeats(...Array.from({ length: size }, () => null)));
		sendState(AUDIENCE, 5, 1);
		sendState(messages[0], 5, 0);
		sendState(AUDIENCE, 5, 1);
		sendState(messages[1], 7, 0);
		sendState(messages[2], 6, 0);
		sendState(AUDIENCE, 5, 2);
		expect(states).toEqual([messages[0], AUDIENCE, messages[1]]);
	});
});

describe('the end', () => {
	test.each([
		['the seat has another connection', { connection: 'c9' }, 'displaced'],
		['the seat has no connection', { connection: null, connected: false }, 'closed'],
	])('is told apart when %s', async (_, state, end) => {
		const { connection, states } = await opened(PLAYING);
		sendState({ type: 'seats', seats: [null, seat(0, state)] }, 0, 1);
		expect(await connection.closed).toBe(end);
		expect(states).toHaveLength(1);
		expect(connection.send({ type: 'turn' })).toBeNull();
		expect([...sessions.values()].some(session => session.open)).toBe(false);
	});

	test('comes when the seat is empty', async () => {
		const { connection } = await opened(PLAYING);
		sendState(withSeats(null, null), 1);
		expect(await connection.closed).toBe('closed');
	});

	test.each([
		['the reading session closes', () => sessions.get(READ)!.close()],
		['the writing session closes', () => sessions.get(WRITE)!.close()],
		['the state ends', () => sessions.get(READ)!.subscriptions.get('state')!.end()],
	])('comes when %s', async (_, act) => {
		const { connection } = await opened(PLAYING, () => sendState(withSeats(seat(0), other())));
		await settle();
		act();
		expect(await connection.closed).toBe('closed');
		await settle();
		expect(sessions.size).toBe(3);
		expect([...sessions.values()].some(session => session.open)).toBe(false);
	});

	test('does not come from a seat that moves', async () => {
		const { connection } = await opened(PLAYING);
		sendState({ type: 'seats', seats: [null, seat(0)] }, 0, 1);
		await settle();
		expect(connection.send({ type: 'turn' })).toBe(0);
	});
});

describe('a player', () => {
	test('numbers the inputs', async () => {
		const { connection } = await opened(PLAYING);
		const inputs: InputMessage[] = [{ type: 'turn' }, { type: 'ready', ready: true }];
		expect(inputs.map(input => connection.send(input))).toEqual([0, 1]);
		expect(sessions.get(WRITE)!.inputs).toEqual(inputs);
	});

	test('sends the hand and measures it by the echoes of the own seat', async () => {
		vi.useFakeTimers();
		const { connection, gauges } = await opened(PLAYING, () => sendState(withSeats(null, seat(0))));
		connection.send({ type: 'turn' });
		const { hands } = sessions.get(WRITE)!;
		expect(hands).toEqual([{ ...HELD, time: performance.now(), inputs: 0, ping: NaN, jitter: NaN, loss: NaN }]);
		const echo = (player: number, held: number) => sessions.get(READ)!.subscriptions.get('echo')!.receive({ group: 0, object: 0, payload: encodeEchoes([{ player, time: hands[0].time, held }]) });
		await vi.advanceTimersByTimeAsync(10);
		echo(0, 0);
		await vi.advanceTimersByTimeAsync(10);
		expect(hands).toHaveLength(2);
		expect(hands[1]).toMatchObject({ inputs: 1, ping: NaN });
		echo(1, 5);
		await vi.advanceTimersByTimeAsync(20);
		expect(hands).toHaveLength(3);
		expect(hands[2]).toMatchObject({ jitter: 0, loss: 0 });
		expect(gauges).toHaveLength(3);
		expect(gauges[2].ping).toBeGreaterThanOrEqual(15);
		await vi.advanceTimersByTimeAsync(1000);
		expect(hands.length).toBeGreaterThan(60);
		expect(hands.length).toBeLessThan(65);
		const sent = hands.length;
		connection.close();
		await vi.advanceTimersByTimeAsync(1000);
		expect(hands).toHaveLength(sent);
		expect(gauges).toHaveLength(sent);
	});
});

describe('other hands', () => {
	test.each([['a player', PLAYING], ['a spectator', WATCHING]])('are followed by %s when connected and reachable', async (_, admission) => {
		const urls = ['own', 'absent', 'followed'].map(name => `https://relay.test/${name}`);
		const seats = [seat(0, { url: urls[0] }), seat(1, { url: urls[1], connected: false }), seat(2), seat(3, { url: urls[2] })];
		const { hands } = await opened(admission, () => sendState(withSeats(...seats)));
		await settle();
		expect(urls.map(url => sessions.has(url))).toEqual([false, false, true]);
		expect(log.at(-1)).toBe('subscribe games/player/c3/hand');
		sendHand(urls[2]);
		expect(hands).toEqual([['c3', HAND]]);
	});

	test('are followed only on request', async () => {
		const { opening } = open(PLAYING, () => sendState(withSeats(seat(0), other())));
		const connection = await opening as RoomConnection<GameTypes>;
		sendState(AUDIENCE, 0, 1);
		await settle();
		expect(sessions.size).toBe(2);
		connection.follow();
		await settle();
		expect(sessions.size).toBe(3);
	});

	test('are not followed after the end', async () => {
		const { opening } = open(PLAYING, () => sendState(withSeats(seat(0), other())));
		const connection = await opening as RoomConnection<GameTypes>;
		connection.close();
		connection.follow();
		await settle();
		expect(sessions.size).toBe(2);
	});

	test('are dropped when their seat loses the connection', async () => {
		const { hands } = await opened(PLAYING, () => sendState(withSeats(seat(0), other())));
		await settle();
		const { url } = other();
		sendState({ type: 'seats', seats: [seat(0), other({ connected: false })] }, 0, 1);
		await settle();
		expect(sessions.get(url!)!.open).toBe(false);
		expect(hands).toEqual([['c1', null]]);
		sendState(AUDIENCE, 0, 2);
		await settle();
		expect(sessions.get(url!)!.open).toBe(false);
	});

	test('are dropped while their session opens', async () => {
		const { hands } = await opened(PLAYING);
		sendState({ type: 'seats', seats: [seat(0), other()] }, 0, 1);
		sendState({ type: 'seats', seats: [seat(0), null] }, 0, 2);
		await settle();
		expect(sessions.get(other().url!)!.open).toBe(false);
		expect(log.at(-1)).toBe(`open ${other().url}`);
		expect(hands).toEqual([]);
	});

	test('are followed again with the next message after a failure', async () => {
		const url = other().url!;
		refused.add(url);
		const { hands } = await opened(PLAYING, () => sendState(withSeats(seat(0), other())));
		await settle();
		expect(sessions.has(url)).toBe(false);
		refused.clear();
		sendState(AUDIENCE, 0, 1);
		await settle();
		sendHand(url);
		sessions.get(url)!.subscriptions.get('hand')!.end();
		await settle();
		expect(sessions.get(url)!.open).toBe(false);
		expect(hands).toEqual([['c1', HAND], ['c1', null]]);
		sendState(AUDIENCE, 0, 2);
		await settle();
		expect(sessions.get(url)!.open).toBe(true);
	});

	test('are followed once', async () => {
		await opened(PLAYING, () => sendState(withSeats(seat(0), other())));
		for (const object of [1, 2, 3]) sendState(AUDIENCE, 0, object);
		await settle();
		sendState(AUDIENCE, 0, 4);
		await settle();
		expect(log.filter(entry => entry === `open ${other().url}`)).toHaveLength(1);
	});
});

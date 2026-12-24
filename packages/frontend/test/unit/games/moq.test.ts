/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test, vi } from 'vitest';
import { Session } from 'misskey-games';
import { decodeInteger, encodeInteger } from 'misskey-games/moq/codec.js';
import type { Received } from 'misskey-games/moq/session.js';

const PUBLISH_NAMESPACE = 0x06;
const PUBLISH = 0x1d;
const SETUP = Uint8Array.of(0xaf, 0x00, 0, 0);
const ACCEPTED = Uint8Array.of(0x07, 0, 1, 0);
const REFUSED = Uint8Array.of(0x05, 0, 3, 0x10, 0, 0);

type Relay = (request: Uint8Array) => Uint8Array | null;
type Options = { relay?: Relay; replies?: Promise<void>; createWritable?: boolean };

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (received: Received[]) => received.map(({ group, object, payload }) => [group, object, new TextDecoder().decode(payload)]);

function createTransports({ relay = () => null, replies = Promise.resolve(), createWritable = true }: Options = {}) {
	const closed = Promise.withResolvers<WebTransportCloseInfo>();
	const pipes = new Set<TransformStreamDefaultController<unknown>>();

	function pipe<T>() {
		return new TransformStream<T, T>({
			start: controller => { pipes.add(controller); },
		}, { highWaterMark: 1024 }, { highWaterMark: 1024 });
	}

	function createEnd() {
		return {
			unidirectional: pipe<ReadableStream<Uint8Array>>(),
			bidirectional: pipe<{ readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }>(),
			datagrams: pipe<Uint8Array>(),
		};
	}

	function createTransport(own: ReturnType<typeof createEnd>, peer: ReturnType<typeof createEnd>): WebTransport {
		const streams = peer.unidirectional.writable.getWriter();
		const requests = peer.bidirectional.writable.getWriter();
		const datagrams = createWritable ? peer.datagrams.writable.getWriter() : null;
		return {
			ready: Promise.resolve(),
			closed: closed.promise,
			close: () => {
				closed.resolve({ closeCode: 0, reason: '' });
				for (const controller of pipes) controller.terminate();
			},
			incomingUnidirectionalStreams: own.unidirectional.readable,
			incomingBidirectionalStreams: own.bidirectional.readable,
			datagrams: {
				readable: own.datagrams.readable,
				...(datagrams == null ? { writable: peer.datagrams.writable } : {
					createWritable: () => new WritableStream<Uint8Array>({ write: chunk => datagrams.write(chunk) }),
				}),
			},
			createUnidirectionalStream: async () => {
				const { readable, writable } = pipe<Uint8Array>();
				await streams.write(readable);
				return writable;
			},
			createBidirectionalStream: async () => {
				const request = pipe<Uint8Array>();
				const response = pipe<Uint8Array>();
				const [first, whole] = request.readable.tee();
				void first.getReader().read().then(async ({ value }) => {
					const reply = value == null ? null : relay(value);
					if (reply == null) {
						const held = pipe<Uint8Array>();
						void replies.then(() => held.readable.pipeTo(response.writable)).catch(() => {});
						await requests.write({ readable: whole, writable: held.writable });
					} else {
						await response.writable.getWriter().write(reply);
					}
				});
				return { readable: response.readable, writable: request.writable };
			},
		} as unknown as WebTransport;
	}

	const [left, right] = [createEnd(), createEnd()];
	return [createTransport(left, right), createTransport(right, left)] as const;
}

async function connect(options?: Options) {
	const [publishing, subscribing] = createTransports(options);
	const [publisher, subscriber] = await Promise.all([Session.open(publishing), Session.open(subscribing)]);
	return { publisher, subscriber, publishing, subscribing };
}

async function subscribe(options: Options = {}) {
	const aliases: number[] = [];
	const received: Received[] = [];
	const connection = await connect({ ...options, relay: request => request[0] === PUBLISH_NAMESPACE ? ACCEPTED : null });
	await connection.publisher.publish(['room'], { state: { subscribed: alias => { aliases.push(alias); } } });
	const subscription = connection.subscriber.subscribe(['room'], 'state', value => { received.push(value); });
	await vi.waitFor(() => expect(aliases).toHaveLength(1));
	return { ...connection, alias: aliases[0], received, subscription };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 20));

async function writeStream(transport: WebTransport, chunks: Uint8Array[]) {
	const writer = (await transport.createUnidirectionalStream()).getWriter();
	for (const chunk of chunks) await writer.write(chunk);
	await writer.close();
}

async function writeDatagram(transport: WebTransport, datagram: Uint8Array) {
	const datagrams = transport.datagrams as unknown as { createWritable: () => WritableStream<Uint8Array> };
	await datagrams.createWritable().getWriter().write(datagram);
}

describe('integers', () => {
	test.each([
		[0, [0x00]],
		[2 ** 7 - 1, [0x7f]],
		[2 ** 7, [0x80, 0x80]],
		[2 ** 14 - 1, [0xbf, 0xff]],
		[2 ** 14, [0xc0, 0x40, 0x00]],
		[2 ** 21 - 1, [0xdf, 0xff, 0xff]],
		[2 ** 21, [0xe0, 0x20, 0x00, 0x00]],
		[2 ** 28 - 1, [0xef, 0xff, 0xff, 0xff]],
		[2 ** 28, [0xf0, 0x10, 0x00, 0x00, 0x00]],
		[2 ** 35 - 1, [0xf7, 0xff, 0xff, 0xff, 0xff]],
		[2 ** 35, [0xf8, 0x08, 0x00, 0x00, 0x00, 0x00]],
		[2 ** 42 - 1, [0xfb, 0xff, 0xff, 0xff, 0xff, 0xff]],
		[2 ** 42, [0xfc, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00]],
		[2 ** 49 - 1, [0xfd, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]],
		[2 ** 49, [0xfe, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]],
		[Number.MAX_SAFE_INTEGER, [0xfe, 0x1f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]],
	])('%d takes the shortest form and survives a round trip', (value, encoded) => {
		expect([...encodeInteger(value)]).toEqual(encoded);
		expect(decodeInteger(Uint8Array.from(encoded))).toBe(value);
	});

	test('are read from longer forms', () => {
		expect(decodeInteger(Uint8Array.of(0x80, 5))).toBe(5);
		expect(decodeInteger(Uint8Array.of(0xff, 0, 0, 0, 0, 0, 0, 0, 5))).toBe(5);
	});

	test('are written in nine bytes from 56 bits up', () => {
		expect([...encodeInteger(2 ** 56)]).toEqual([0xff, 1, 0, 0, 0, 0, 0, 0, 0]);
	});

	test('are refused beyond the safe range', () => {
		expect(() => decodeInteger(Uint8Array.of(0xfe, 0x20, 0, 0, 0, 0, 0, 0))).toThrow(RangeError);
		expect(() => decodeInteger(new Uint8Array(9).fill(0xff))).toThrow(RangeError);
	});
});

describe('groups', () => {
	test('survive a round trip in order', async () => {
		const { publisher, alias, received } = await subscribe();
		const group = await publisher.openGroup(alias, 300);
		expect(group.objects).toBe(0);
		const first = group.send(bytes('first'));
		expect(group.objects).toBe(1);
		await first;
		await group.send(bytes('second'));
		expect(group.objects).toBe(2);
		await group.end();
		await vi.waitFor(() => expect(text(received)).toEqual([[300, 0, 'first'], [300, 1, 'second']]));
	});

	test('number their objects separately', async () => {
		const { publisher, alias, received } = await subscribe();
		const groups = [await publisher.openGroup(alias, 0), await publisher.openGroup(alias, 1)];
		await groups[0].send(bytes('a'));
		await groups[1].send(bytes('b'));
		await groups[0].send(bytes('c'));
		await vi.waitFor(() => expect(received).toHaveLength(3));
		expect(text(received)).toEqual(expect.arrayContaining([[0, 0, 'a'], [1, 0, 'b'], [0, 1, 'c']]));
	});

	test('carry an empty payload without losing what follows', async () => {
		const { publisher, alias, received } = await subscribe();
		const group = await publisher.openGroup(alias, 0);
		for (const payload of ['a', '', 'b']) await group.send(bytes(payload));
		await group.end();
		await vi.waitFor(() => expect(text(received)).toEqual([[0, 0, 'a'], [0, 1, ''], [0, 2, 'b']]));
	});

	test('carry a payload longer than one length byte', async () => {
		const { publisher, alias, received } = await subscribe();
		const payload = Uint8Array.from({ length: 20000 }, (_, i) => i & 0xff);
		await (await publisher.openGroup(alias, 0)).send(payload);
		await vi.waitFor(() => expect(received).toHaveLength(1));
		expect([...received[0].payload]).toEqual([...payload]);
	});

	test('are written with the default priority and the first subgroup', async () => {
		const [transport, peer] = createTransports();
		const [session] = await Promise.all([Session.open(transport), writeStream(peer, [SETUP])]);
		const streams = peer.incomingUnidirectionalStreams.getReader();
		const setup = (await streams.read()).value as ReadableStream<Uint8Array>;
		expect((await setup.getReader().read()).value).toEqual(SETUP);
		const group = await session.openGroup(3, 200);
		await group.send(bytes('hi'));
		await group.end();
		const { value } = await streams.read();
		expect([...new Uint8Array(await new Response(value).arrayBuffer())]).toEqual([0x30, 3, 0x80, 200, 0, 2, 0x68, 0x69]);
	});

	test.each([
		['a priority', 0x10, [9], []],
		['a subgroup from the first object', 0x32, [], []],
		['a subgroup number', 0x34, [0x81, 0x00], []],
		['a subgroup number and a priority', 0x14, [5, 9], []],
		['properties on every object', 0x31, [], [2, 0xee, 0xee]],
		['an end of group mark', 0x38, [], []],
		['a subgroup number, a priority and properties', 0x15, [5, 9], [1, 0xee]],
	])('are read with %s', async (_, type, header, properties) => {
		const { publishing, alias, received } = await subscribe();
		await writeStream(publishing, [Uint8Array.of(type, alias, 7, ...header, 0, ...properties, 1, 0x61, 0, ...properties, 1, 0x62)]);
		await vi.waitFor(() => expect(text(received)).toEqual([[7, 0, 'a'], [7, 1, 'b']]));
	});

	test('are read from single byte chunks', async () => {
		const { publishing, alias, received } = await subscribe();
		await writeStream(publishing, [0x30, alias, 0x81, 0x00, 0, 2, 0x68, 0x69, 0, 1, 0x61].map(byte => Uint8Array.of(byte)));
		await vi.waitFor(() => expect(text(received)).toEqual([[256, 0, 'hi'], [256, 1, 'a']]));
	});

	test('keep the gaps between objects and leave out a status', async () => {
		const { publishing, alias, received } = await subscribe();
		await writeStream(publishing, [Uint8Array.of(0x30, alias, 0, 2, 1, 0x61, 0, 0, 3, 1, 1, 0x62)]);
		await vi.waitFor(() => expect(text(received)).toEqual([[0, 2, 'a'], [0, 5, 'b']]));
	});

	test('of an unknown stream type are ignored', async () => {
		const { publishing, publisher, alias, received } = await subscribe();
		await writeStream(publishing, [Uint8Array.of(0x20, alias, 0, 0, 1, 0x61)]);
		await writeStream(publishing, [Uint8Array.of(0x81, 0x30, alias, 0, 0, 1, 0x61)]);
		await (await publisher.openGroup(alias, 1)).send(bytes('known'));
		await vi.waitFor(() => expect(text(received)).toEqual([[1, 0, 'known']]));
	});
});

describe('datagrams', () => {
	test.each([true, false])('survive a round trip when createWritable is %s', async createWritable => {
		const { publisher, alias, received } = await subscribe({ createWritable });
		publisher.sendDatagram(alias, 300, bytes('first'));
		publisher.sendDatagram(alias, 301, bytes('second'));
		await vi.waitFor(() => expect(text(received)).toEqual([[300, 0, 'first'], [301, 0, 'second']]));
	});

	test.each([
		['an object number', 0x08, [0x81, 0x00], 256],
		['a priority', 0x04, [9], 0],
		['properties', 0x0d, [2, 0xee, 0xee], 0],
		['an end of group mark', 0x0e, [], 0],
		['an object number, a priority and properties', 0x01, [5, 9, 1, 0xee], 5],
	])('are read with %s', async (_, type, header, object) => {
		const { publishing, alias, received } = await subscribe();
		await writeDatagram(publishing, Uint8Array.of(type, alias, 7, ...header, 0x61));
		await vi.waitFor(() => expect(text(received)).toEqual([[7, object, 'a']]));
	});

	test('with a status, an unknown type or a missing field are ignored', async () => {
		const { publishing, publisher, alias, received } = await subscribe();
		await writeDatagram(publishing, Uint8Array.of(0x2c, alias, 0, 3));
		for (const type of [[0x1c], [0x4c], [0x80, 0x8c], [0x81, 0x0c], [0xf1, 0x00, 0x00, 0x00, 0x0c]]) await writeDatagram(publishing, Uint8Array.of(...type, alias, 0, 0x61));
		await writeDatagram(publishing, Uint8Array.of(0x0c, alias));
		publisher.sendDatagram(alias, 1, bytes('known'));
		await vi.waitFor(() => expect(text(received)).toEqual([[1, 0, 'known']]));
	});
});

describe('data arriving before the subscription is confirmed', () => {
	test('is delivered in order before anything later', async () => {
		const replies = Promise.withResolvers<void>();
		const { publisher, alias, received, subscription } = await subscribe({ replies: replies.promise });
		const group = await publisher.openGroup(alias, 0);
		await group.send(bytes('a'));
		await group.send(bytes('b'));
		await settle();
		expect(received).toEqual([]);
		replies.resolve();
		await subscription;
		await group.send(bytes('c'));
		await vi.waitFor(() => expect(text(received)).toEqual([[0, 0, 'a'], [0, 1, 'b'], [0, 2, 'c']]));
	});

	test('is delivered from datagrams too', async () => {
		const replies = Promise.withResolvers<void>();
		const { publisher, alias, received, subscription } = await subscribe({ replies: replies.promise });
		publisher.sendDatagram(alias, 4, bytes('a'));
		await settle();
		expect(received).toEqual([]);
		replies.resolve();
		await subscription;
		expect(text(received)).toEqual([[4, 0, 'a']]);
	});

	test('is kept up to 256 payloads', async () => {
		const replies = Promise.withResolvers<void>();
		const { publisher, alias, received, subscription } = await subscribe({ replies: replies.promise });
		const group = await publisher.openGroup(alias, 0);
		for (let i = 0; i < 260; i++) await group.send(Uint8Array.of(i & 0xff));
		await settle();
		replies.resolve();
		await subscription;
		expect(received.map(({ object }) => object)).toEqual(Array.from({ length: 256 }, (_, i) => i));
	});
});

describe('subscribing', () => {
	test('gives every track its own alias', async () => {
		const aliases = new Map<string, number>();
		const received: string[] = [];
		const { publisher, subscriber } = await connect({ relay: request => request[0] === PUBLISH_NAMESPACE ? ACCEPTED : null });
		await publisher.publish(['room', '1'], {
			state: { subscribed: alias => { aliases.set('state', alias); } },
			echo: { subscribed: alias => { aliases.set('echo', alias); } },
		});
		for (const track of ['state', 'echo']) {
			await subscriber.subscribe(['room', '1'], track, ({ payload }) => { received.push(`${track} ${new TextDecoder().decode(payload)}`); });
		}
		await vi.waitFor(() => expect(aliases.size).toBe(2));
		publisher.sendDatagram(aliases.get('echo')!, 0, bytes('a'));
		publisher.sendDatagram(aliases.get('state')!, 0, bytes('b'));
		await vi.waitFor(() => expect(received).toEqual(['echo a', 'state b']));
	});

	test('finds a track whose name takes more than 255 bytes', async () => {
		const subscribed = vi.fn();
		const name = ['a'.repeat(300)];
		const { publisher, subscriber } = await connect({ relay: request => request[0] === PUBLISH_NAMESPACE ? ACCEPTED : null });
		await publisher.publish(name, { state: { subscribed } });
		await subscriber.subscribe(name, 'state', () => {});
		await vi.waitFor(() => expect(subscribed).toHaveBeenCalledTimes(1));
	});

	test('is refused for an unknown track', async () => {
		const { publisher, subscriber } = await subscribe();
		await expect(subscriber.subscribe(['room'], 'other', () => {})).rejects.toThrow('refused 16');
		await expect(subscriber.subscribe(['other'], 'state', () => {})).rejects.toThrow('refused 16');
		await expect(publisher.subscribe(['room'], 'state', () => {})).rejects.toThrow('refused 16');
	});

	test('is refused once the tracks are withdrawn', async () => {
		const subscribed = vi.fn();
		const { publisher, subscriber } = await connect({ relay: request => request[0] === PUBLISH_NAMESPACE ? ACCEPTED : null });
		const withdraw = await publisher.publish(['room'], { state: { subscribed } });
		withdraw();
		await expect(subscriber.subscribe(['room'], 'state', () => {})).rejects.toThrow('refused 16');
		expect(subscribed).not.toHaveBeenCalled();
	});

	test('reads the next object of a group only once the receiver is done with the last', async () => {
		const aliases: number[] = [];
		const received: string[] = [];
		const done = Promise.withResolvers<void>();
		const { publisher, subscriber } = await connect({ relay: request => request[0] === PUBLISH_NAMESPACE ? ACCEPTED : null });
		await publisher.publish(['room'], { state: { subscribed: alias => { aliases.push(alias); } } });
		await subscriber.subscribe(['room'], 'state', ({ payload }) => {
			received.push(new TextDecoder().decode(payload));
			return done.promise;
		});
		await vi.waitFor(() => expect(aliases).toHaveLength(1));
		const [busy, other] = [await publisher.openGroup(aliases[0], 0), await publisher.openGroup(aliases[0], 1)];
		for (const payload of ['a', 'b', 'c']) await busy.send(bytes(payload));
		await settle();
		expect(received).toEqual(['a']);
		await other.send(bytes('d'));
		await vi.waitFor(() => expect(received).toEqual(['a', 'd']));
		done.resolve();
		await vi.waitFor(() => expect(received).toEqual(['a', 'd', 'b', 'c']));
	});

	test('ends the connection when a receiver throws', async () => {
		for (const send of [
			(publisher: Session, alias: number) => { publisher.sendDatagram(alias, 0, bytes('a')); },
			async (publisher: Session, alias: number) => { await (await publisher.openGroup(alias, 0)).send(bytes('a')); },
		]) {
			const aliases: number[] = [];
			const { publisher, subscriber } = await connect({ relay: request => request[0] === PUBLISH_NAMESPACE ? ACCEPTED : null });
			await publisher.publish(['room'], { state: { subscribed: alias => { aliases.push(alias); } } });
			const { ended } = await subscriber.subscribe(['room'], 'state', () => { throw new Error('unreadable'); });
			await vi.waitFor(() => expect(aliases).toHaveLength(1));
			await send(publisher, aliases[0]);
			await expect(subscriber.closed).resolves.toEqual({ closeCode: 0, reason: '' });
			await ended;
		}
	});

	test('fails and ends the connection when the receiver throws at what arrived before', async () => {
		const replies = Promise.withResolvers<void>();
		const aliases: number[] = [];
		const { publisher, subscriber } = await connect({ replies: replies.promise, relay: request => request[0] === PUBLISH_NAMESPACE ? ACCEPTED : null });
		await publisher.publish(['room'], { state: { subscribed: alias => { aliases.push(alias); } } });
		const failure = expect(subscriber.subscribe(['room'], 'state', () => { throw new Error('unreadable'); })).rejects.toThrow('unreadable');
		await vi.waitFor(() => expect(aliases).toHaveLength(1));
		publisher.sendDatagram(aliases[0], 0, bytes('a'));
		await settle();
		replies.resolve();
		await failure;
		await expect(subscriber.closed).resolves.toEqual({ closeCode: 0, reason: '' });
	});

	test('ends when the connection closes', async () => {
		const { publisher, subscriber, subscription } = await subscribe();
		const { ended } = await subscription;
		publisher.close();
		await expect(ended).resolves.toBeUndefined();
		await expect(subscriber.closed).resolves.toEqual({ closeCode: 0, reason: '' });
	});
});

test('data arriving after a subscription ends is discarded', async () => {
	const [transport, peer] = createTransports();
	const [session] = await Promise.all([Session.open(transport), writeStream(peer, [SETUP])]);
	const requests = peer.incomingBidirectionalStreams.getReader();
	const received: Received[] = [];
	const accept = async () => {
		const subscription = session.subscribe(['room'], 'state', value => { received.push(value); });
		const reply = (await requests.read()).value!.writable.getWriter();
		await reply.write(Uint8Array.of(0x04, 0, 2, 3, 0));
		return { reply, ...await subscription };
	};
	const { reply, ended } = await accept();
	await writeDatagram(peer, Uint8Array.of(0x0c, 3, 0, 0x61));
	await vi.waitFor(() => expect(text(received)).toEqual([[0, 0, 'a']]));
	await reply.close();
	await ended;
	await writeDatagram(peer, Uint8Array.of(0x0c, 3, 1, 0x62));
	await writeStream(peer, [Uint8Array.of(0x30, 3, 2, 0, 1, 0x63)]);
	await settle();
	await accept();
	await writeDatagram(peer, Uint8Array.of(0x0c, 3, 3, 0x64));
	await vi.waitFor(() => expect(text(received)).toEqual([[0, 0, 'a'], [3, 0, 'd']]));
});

test('a subscription that ends late leaves the newer one with its alias alone', async () => {
	const [transport, peer] = createTransports();
	const [session] = await Promise.all([Session.open(transport), writeStream(peer, [SETUP])]);
	const requests = peer.incomingBidirectionalStreams.getReader();
	const received: Received[] = [];
	const accept = async () => {
		const subscription = session.subscribe(['room'], 'state', value => { received.push(value); });
		const reply = (await requests.read()).value!.writable.getWriter();
		await reply.write(Uint8Array.of(0x04, 0, 2, 3, 0));
		return { reply, ...await subscription };
	};
	const { reply, ended } = await accept();
	await accept();
	await reply.close();
	await ended;
	await writeDatagram(peer, Uint8Array.of(0x0c, 3, 0, 0x61));
	await vi.waitFor(() => expect(text(received)).toEqual([[0, 0, 'a']]));
});

describe('publishing', () => {
	test('is rejected when the namespace is refused', async () => {
		const subscribed = vi.fn();
		const { publisher } = await connect({ relay: () => REFUSED });
		await expect(publisher.publish(['room'], { state: { subscribed } })).rejects.toThrow('refused 16');
		expect(subscribed).not.toHaveBeenCalled();
	});

	test('leaves no track behind when the namespace is refused', async () => {
		const subscribed = vi.fn();
		const { publisher, subscriber } = await connect({ relay: request => request[0] === PUBLISH_NAMESPACE ? REFUSED : null });
		await expect(publisher.publish(['room'], { state: { subscribed } })).rejects.toThrow('refused 16');
		await expect(subscriber.subscribe(['room'], 'state', () => {})).rejects.toThrow('refused 16');
		expect(subscribed).not.toHaveBeenCalled();
	});

	test('announces the namespace once for all tracks', async () => {
		const requests: number[][] = [];
		const { publisher } = await connect({ relay: request => { requests.push([...request]); return ACCEPTED; } });
		await publisher.publish(['ab', 'c'], { state: { subscribed: () => {} }, echo: { subscribed: () => {} } });
		expect(requests).toEqual([[PUBLISH_NAMESPACE, 0, 8, 0, 2, 2, 0x61, 0x62, 1, 0x63, 0]]);
	});
});

describe('offering', () => {
	test('publishes every track under the alias it starts with', async () => {
		const requests: number[][] = [];
		const started: [string, number][] = [];
		const { publisher } = await connect({ relay: request => { requests.push([...request]); return ACCEPTED; } });
		await publisher.offer(['ab'], {
			x: { subscribed: alias => { started.push(['x', alias]); } },
			y: { subscribed: alias => { started.push(['y', alias]); } },
		});
		expect(requests).toEqual([
			[PUBLISH, 0, 9, 0, 1, 2, 0x61, 0x62, 1, 0x78, 1, 0],
			[PUBLISH, 0, 9, 2, 1, 2, 0x61, 0x62, 1, 0x79, 2, 0],
		]);
		expect(started).toEqual([['x', 1], ['y', 2]]);
	});

	test('falls back to the namespace when the first track is refused', async () => {
		const requests: number[] = [];
		const started: string[] = [];
		const received: Received[] = [];
		const { publisher, subscriber } = await connect({
			relay: request => {
				if (request[0] !== PUBLISH && request[0] !== PUBLISH_NAMESPACE) return null;
				requests.push(request[0]);
				return request[0] === PUBLISH ? REFUSED : ACCEPTED;
			},
		});
		await publisher.offer(['room'], {
			input: { subscribed: () => { started.push('input'); } },
			hand: { subscribed: alias => { started.push('hand'); publisher.sendDatagram(alias, 0, bytes('a')); } },
		});
		expect(requests).toEqual([PUBLISH, PUBLISH_NAMESPACE]);
		expect(started).toEqual([]);
		await subscriber.subscribe(['room'], 'hand', value => { received.push(value); });
		await vi.waitFor(() => expect(text(received)).toEqual([[0, 0, 'a']]));
		expect(started).toEqual(['hand']);
	});

	test('falls back to the namespace only for the tracks not accepted yet', async () => {
		const started: string[] = [];
		const answers = [ACCEPTED, REFUSED, ACCEPTED];
		const { publisher, subscriber } = await connect({ relay: () => answers.shift() ?? null });
		await publisher.offer(['room'], {
			hand: { subscribed: () => { started.push('hand'); } },
			input: { subscribed: () => { started.push('input'); } },
		});
		expect(started).toEqual(['hand']);
		await expect(subscriber.subscribe(['room'], 'hand', () => {})).rejects.toThrow('refused 16');
		await subscriber.subscribe(['room'], 'input', () => {});
		await vi.waitFor(() => expect(started).toEqual(['hand', 'input']));
	});

	test('does not fall back when the connection is lost', async () => {
		const requests: number[] = [];
		const { publisher } = await connect({ replies: new Promise(() => {}), relay: request => { requests.push(request[0]); return null; } });
		const failure = expect(publisher.offer(['room'], { state: { subscribed: () => {} } })).rejects.toThrow('short');
		await vi.waitFor(() => expect(requests).toEqual([PUBLISH]));
		publisher.close();
		await failure;
		await settle();
		expect(requests).toEqual([PUBLISH]);
	});

	test('is rejected when the namespace is refused as well', async () => {
		const { publisher } = await connect({ relay: () => REFUSED });
		await expect(publisher.offer(['room'], { state: { subscribed: () => {} } })).rejects.toThrow('refused 16');
	});
});

test('a datagram sent after the connection closes is dropped', async () => {
	const { publisher, alias, received } = await subscribe();
	publisher.close();
	publisher.sendDatagram(alias, 0, bytes('late'));
	await settle();
	expect(received).toEqual([]);
});

test('a connection that fails is closed with the error', async () => {
	const [transport, peer] = createTransports();
	const failed = Promise.withResolvers<WebTransportCloseInfo>();
	const [session] = await Promise.all([Session.open({ ...transport, closed: failed.promise } as WebTransport), writeStream(peer, [SETUP])]);
	failed.reject(new Error('lost'));
	await expect(session.closed).resolves.toEqual(new Error('lost'));
});

test('opening is rejected when the connection closes before the setup', async () => {
	const [transport, peer] = createTransports();
	const opening = expect(Session.open(transport)).rejects.toThrow('closed');
	await peer.incomingUnidirectionalStreams.getReader().read();
	await settle();
	peer.close();
	await opening;
});

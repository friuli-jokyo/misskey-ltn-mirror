/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { concat, encodeInteger } from './codec.js';
import { Fields, NORMAL, Source, decodeDatagramFlags, decodeGroupFlags, encodeDatagram, encodeGroup, encodeMessage, encodeName, encodeObject, encodeText } from './framing.js';
import type { Payload } from './codec.js';
import type { Name } from './framing.js';

const SETUP = 0x2f00;
const SUBSCRIBE = 0x3;
const SUBSCRIBE_OK = 0x4;
const REQUEST_ERROR = 0x5;
const PUBLISH_NAMESPACE = 0x6;
const PUBLISH = 0x1d;
const DOES_NOT_EXIST = 0x10;
const MAX_BUFFERED = 256;

export const PROTOCOL = 'moqt-18';

export type Received = { group: number; object: number; payload: Payload };
type Track = { subscribed: (alias: number) => void };
export type Group = { readonly objects: number; send: (payload: Uint8Array) => Promise<void>; end: () => Promise<void> };
type Receive = (received: Received) => Promise<void> | void;
type Subscription = { ended: Promise<void> };

type Incoming =
	| { state: 'buffering'; buffer: Received[] }
	| { state: 'receiving'; receive: Receive }
	| { state: 'ended' };

class RefusedError extends Error {}

const trackKey = (name: Name, track: string): string => JSON.stringify([...name, track]);

export class Session {
	private readonly writers = new Set<WritableStreamDefaultWriter<Uint8Array>>();
	private readonly incoming = new Map<number, Incoming>();
	private readonly tracks = new Map<string, Track>();
	private datagrams: WritableStreamDefaultWriter<Uint8Array> | null = null;
	private nextRequest = 0;
	private nextAlias = 1;

	private constructor(private readonly transport: WebTransport) {}

	public static async open(transport: WebTransport): Promise<Session> {
		await transport.ready;
		const session = new Session(transport);
		await session.start();
		return session;
	}

	public get closed(): Promise<unknown> {
		return this.transport.closed.catch((error: unknown) => error);
	}

	public close(): void {
		this.transport.close();
	}

	private async start(): Promise<void> {
		const control = await this.hold(await this.transport.createUnidirectionalStream());
		await control.write(encodeMessage(SETUP, new Uint8Array(0)));
		const { datagrams } = this.transport;
		const writable = 'createWritable' in datagrams && typeof datagrams.createWritable === 'function' ? datagrams.createWritable() as WritableStream<Uint8Array> : datagrams.writable;
		this.datagrams = writable.getWriter();
		const ready = Promise.withResolvers<void>();
		void this.each(this.transport.incomingUnidirectionalStreams, stream => this.readStream(stream, ready.resolve));
		void this.each(this.transport.incomingBidirectionalStreams, stream => this.serve(stream));
		void this.each(datagrams.readable, async datagram => this.readDatagram(datagram));
		await Promise.race([ready.promise, this.closed.then(reason => { throw new Error('closed', { cause: reason }); })]);
	}

	private hold(writable: WritableStream<Uint8Array>): WritableStreamDefaultWriter<Uint8Array> {
		const writer = writable.getWriter();
		this.writers.add(writer);
		const release = () => this.writers.delete(writer);
		writer.closed.then(release, release);
		return writer;
	}

	private async each<T>(readable: ReadableStream<T>, handle: (value: T) => Promise<void>): Promise<void> {
		const reader = readable.getReader();
		try {
			for (;;) {
				const { value, done } = await reader.read();
				if (done) return;
				handle(value).catch(() => {});
			}
		} catch {
			return;
		}
	}

	private pass(received: Received, receive: Receive): Promise<void> | void {
		try {
			return receive(received);
		} catch (error) {
			this.close();
			throw error;
		}
	}

	private deliver(alias: number, received: Received): Promise<void> | void {
		const incoming = this.incoming.get(alias);
		if (incoming == null) this.incoming.set(alias, { state: 'buffering', buffer: [received] });
		else if (incoming.state === 'receiving') return this.pass(received, incoming.receive);
		else if (incoming.state === 'buffering' && incoming.buffer.length < MAX_BUFFERED) incoming.buffer.push(received);
	}

	private async readStream(stream: ReadableStream<Uint8Array>, ready: () => void): Promise<void> {
		const source = new Source(stream);
		const type = await source.integer();
		if (type === SETUP) {
			await source.body();
			ready();
			await source.drain();
			return;
		}
		const flags = decodeGroupFlags(type);
		if (flags == null) return;
		const alias = await source.integer();
		const group = await source.integer();
		if (flags.subgroup) await source.integer();
		if (flags.priority) await source.take(1);
		let object = -1;
		while (!await source.ended()) {
			object += await source.integer() + 1;
			if (flags.properties) await source.take(await source.integer());
			const length = await source.integer();
			if (length === 0 && await source.integer() !== NORMAL) continue;
			await this.deliver(alias, { group, object, payload: await source.take(length) });
		}
	}

	private readDatagram(datagram: Uint8Array): void {
		const fields = new Fields(new Uint8Array(datagram));
		const flags = decodeDatagramFlags(fields.integer());
		if (flags == null) return;
		const alias = fields.integer();
		const group = fields.integer();
		const object = flags.object ? fields.integer() : 0;
		if (flags.priority) fields.take(1);
		if (flags.properties) fields.take(fields.integer());
		if (!flags.status) void this.deliver(alias, { group, object, payload: fields.rest() });
	}

	private async serve({ readable, writable }: WebTransportBidirectionalStream): Promise<void> {
		const writer = this.hold(writable);
		const source = new Source(readable);
		const { type, body } = await source.message();
		void source.drain().catch(() => {});
		if (type !== SUBSCRIBE) return;
		body.integer();
		const track = this.tracks.get(trackKey(body.name(), body.text()));
		if (track == null) {
			await writer.write(encodeMessage(REQUEST_ERROR, concat(encodeInteger(DOES_NOT_EXIST), encodeInteger(0), encodeInteger(0))));
			await writer.close();
			return;
		}
		const alias = this.nextAlias++;
		await writer.write(encodeMessage(SUBSCRIBE_OK, concat(encodeInteger(alias), encodeInteger(0))));
		track.subscribed(alias);
	}

	private async request(type: number, body: Uint8Array): Promise<{ body: Fields; source: Source }> {
		const id = this.nextRequest;
		this.nextRequest += 2;
		const { readable, writable } = await this.transport.createBidirectionalStream();
		const writer = this.hold(writable);
		await writer.write(encodeMessage(type, concat(encodeInteger(id), body)));
		const source = new Source(readable);
		const reply = await source.message();
		if (reply.type === REQUEST_ERROR) throw new RefusedError(`refused ${reply.body.integer()}`);
		return { body: reply.body, source };
	}

	public async publish(name: Name, tracks: Record<string, Track>): Promise<() => void> {
		const entries = Object.entries(tracks).map(([track, handler]) => [trackKey(name, track), handler] as const);
		const withdraw = () => { for (const [key] of entries) this.tracks.delete(key); };
		for (const [key, handler] of entries) this.tracks.set(key, handler);
		try {
			const { source } = await this.request(PUBLISH_NAMESPACE, concat(encodeName(name), encodeInteger(0)));
			void source.drain().catch(() => {});
		} catch (error) {
			withdraw();
			throw error;
		}
		return withdraw;
	}

	public async offer(name: Name, tracks: Record<string, Track>): Promise<void> {
		const entries = Object.entries(tracks);
		for (const [index, [track, handler]] of entries.entries()) {
			const alias = this.nextAlias++;
			try {
				const { source } = await this.request(PUBLISH, concat(encodeName(name), encodeText(track), encodeInteger(alias), encodeInteger(0)));
				void source.drain().catch(() => {});
			} catch (error) {
				if (!(error instanceof RefusedError)) throw error;
				await this.publish(name, Object.fromEntries(entries.slice(index)));
				return;
			}
			handler.subscribed(alias);
		}
	}

	public async subscribe(name: Name, track: string, receive: Receive): Promise<Subscription> {
		const { body, source } = await this.request(SUBSCRIBE, concat(encodeName(name), encodeText(track), encodeInteger(0)));
		const alias = body.integer();
		const earlier = this.incoming.get(alias);
		const incoming: Incoming = { state: 'receiving', receive };
		this.incoming.set(alias, incoming);
		if (earlier?.state === 'buffering') for (const received of earlier.buffer) void this.pass(received, receive);
		const ended = source.drain().catch(() => {}).then(() => { if (this.incoming.get(alias) === incoming) this.incoming.set(alias, { state: 'ended' }); });
		return { ended };
	}

	public async openGroup(alias: number, group: number): Promise<Group> {
		const writer = this.hold(await this.transport.createUnidirectionalStream());
		await writer.write(encodeGroup(alias, group));
		let objects = 0;
		return {
			get objects() { return objects; },
			send: payload => {
				objects++;
				return writer.write(encodeObject(payload));
			},
			end: () => writer.close(),
		};
	}

	public sendDatagram(alias: number, group: number, payload: Uint8Array): void {
		this.datagrams?.write(encodeDatagram(alias, group, payload)).catch(() => {});
	}
}

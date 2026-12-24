/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { concat, decodeInteger, encodeInteger, integerLength } from './codec.js';
import type { Payload } from './codec.js';

const SUBGROUP = 0x30;
const DATAGRAM = 0x0c;
const MAX_LENGTH = 1 << 20;
export const NORMAL = 0;

export type Name = string[];

export const encodeText = (text: string): Payload => {
	const bytes = new TextEncoder().encode(text);
	return concat(encodeInteger(bytes.length), bytes);
};
export const encodeName = (name: Name): Payload => concat(encodeInteger(name.length), ...name.map(encodeText));
export const encodeMessage = (type: number, body: Uint8Array): Payload => concat(encodeInteger(type), Uint8Array.of(body.length >> 8, body.length & 0xff), body);

export const encodeGroup = (alias: number, group: number): Payload => concat(encodeInteger(SUBGROUP), encodeInteger(alias), encodeInteger(group));
export const encodeObject = (payload: Uint8Array): Payload => concat(encodeInteger(0), encodeInteger(payload.length), payload.length === 0 ? encodeInteger(NORMAL) : payload);
export const encodeDatagram = (alias: number, group: number, payload: Uint8Array): Payload => concat(encodeInteger(DATAGRAM), encodeInteger(alias), encodeInteger(group), payload);

export function decodeGroupFlags(type: number): { subgroup: boolean; priority: boolean; properties: boolean } | null {
	if ((type & 0x90) !== 0x10 || type > 0x7f) return null;
	return {
		subgroup: (type >> 1 & 3) === 2,
		priority: (type & 0x20) === 0,
		properties: (type & 1) !== 0,
	};
}

export function decodeDatagramFlags(type: number): { object: boolean; priority: boolean; properties: boolean; status: boolean } | null {
	if ((type & 0x10) !== 0 || type > 0x2f) return null;
	return {
		object: (type & 4) === 0,
		priority: (type & 8) === 0,
		properties: (type & 1) !== 0,
		status: (type & 0x20) !== 0,
	};
}

export class Fields {
	private at = 0;

	constructor(private readonly bytes: Payload) {}

	public integer(): number {
		if (this.at >= this.bytes.length) throw new RangeError('short');
		return decodeInteger(this.take(integerLength(this.bytes[this.at])));
	}

	public take(length: number): Payload {
		if (this.at + length > this.bytes.length) throw new RangeError('short');
		this.at += length;
		return this.bytes.slice(this.at - length, this.at);
	}

	public text(): string {
		return new TextDecoder().decode(this.take(this.integer()));
	}

	public name(): Name {
		return Array.from({ length: this.integer() }, () => this.text());
	}

	public rest(): Payload {
		return this.bytes.slice(this.at);
	}
}

export class Source {
	private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
	private buffer: Payload = new Uint8Array(0);

	constructor(readable: ReadableStream<Uint8Array>) {
		this.reader = readable.getReader();
	}

	private async fill(): Promise<boolean> {
		const { value, done } = await this.reader.read();
		if (done) return false;
		this.buffer = concat(this.buffer, value);
		return true;
	}

	public async ended(): Promise<boolean> {
		while (this.buffer.length === 0) if (!await this.fill()) return true;
		return false;
	}

	public async take(length: number): Promise<Payload> {
		if (length > MAX_LENGTH) throw new RangeError('length');
		while (this.buffer.length < length) if (!await this.fill()) throw new RangeError('short');
		const out = this.buffer.slice(0, length);
		this.buffer = this.buffer.subarray(length);
		return out;
	}

	public async integer(): Promise<number> {
		if (await this.ended()) throw new RangeError('short');
		return decodeInteger(await this.take(integerLength(this.buffer[0])));
	}

	public async body(): Promise<Fields> {
		const [high, low] = await this.take(2);
		return new Fields(await this.take(high << 8 | low));
	}

	public async message(): Promise<{ type: number; body: Fields }> {
		return { type: await this.integer(), body: await this.body() };
	}

	public async drain(): Promise<void> {
		while (!await this.ended()) this.buffer = new Uint8Array(0);
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export type Payload = Uint8Array<ArrayBuffer>;

export function encodeInteger(value: number): Payload {
	let rest = BigInt(value);
	let length = 1;
	while (length < 9 && rest >= 1n << BigInt(7 * length)) length++;
	const out = new Uint8Array(length);
	if (length === 9) {
		out[0] = 0xff;
		new DataView(out.buffer).setBigUint64(1, rest);
		return out;
	}
	for (let i = length - 1; i >= 0; i--) {
		out[i] = Number(rest & 0xffn);
		rest >>= 8n;
	}
	out[0] |= (0xff << (9 - length)) & 0xff;
	return out;
}

export function integerLength(first: number): number {
	let length = 1;
	while (length < 9 && (first & (0x100 >> length)) !== 0) length++;
	return length;
}

export function decodeInteger(bytes: Uint8Array): number {
	const length = integerLength(bytes[0]);
	let out = length >= 8 ? 0n : BigInt(bytes[0] & ((1 << (8 - length)) - 1));
	for (const byte of bytes.subarray(1)) out = out << 8n | BigInt(byte);
	const value = Number(out);
	if (!Number.isSafeInteger(value)) throw new RangeError('integer');
	return value;
}

export function concat(...parts: Uint8Array[]): Payload {
	const out = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

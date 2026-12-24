/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Payload } from './moq/codec.js';

export type Point = { x: number; y: number };
export type Gauge = { ping: number; jitter: number; loss: number };
export type HandState = { at: Point | null; card: number | null; reach: Point };
export type Hand = HandState & Gauge & { time: number; inputs: number };
export type Echo = { player: number; time: number; held: number };

const FIELD_BYTES = { Uint8: 1, Uint16: 2, Uint32: 4, Float32: 4, Float64: 8 } as const;

class Layout<Field extends string> {
	public readonly bytes: number;
	private readonly fields: { field: Field; type: keyof typeof FIELD_BYTES; offset: number }[] = [];

	constructor(types: Record<Field, keyof typeof FIELD_BYTES>) {
		let offset = 0;
		for (const field of Object.keys(types) as Field[]) {
			this.fields.push({ field, type: types[field], offset });
			offset += FIELD_BYTES[types[field]];
		}
		this.bytes = offset;
	}

	public encode(entries: Record<Field, number>[]): Payload {
		const view = new DataView(new ArrayBuffer(entries.length * this.bytes));
		for (const [index, entry] of entries.entries()) {
			for (const { field, type, offset } of this.fields) view[`set${type}` as const](index * this.bytes + offset, entry[field]);
		}
		return new Uint8Array(view.buffer);
	}

	public decode(payload: Uint8Array): Record<Field, number>[] {
		const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
		return Array.from({ length: Math.floor(payload.byteLength / this.bytes) }, (_, index) =>
			Object.fromEntries(this.fields.map(({ field, type, offset }) => [field, view[`get${type}` as const](index * this.bytes + offset)])) as Record<Field, number>);
	}
}

const NO_CARD = 0xffff;
const HAND = new Layout({ time: 'Float64', inputs: 'Uint32', card: 'Uint16', x: 'Float32', y: 'Float32', reachX: 'Float32', reachY: 'Float32', ping: 'Float32', jitter: 'Float32', loss: 'Float32' });
const ECHO = new Layout({ player: 'Uint8', time: 'Float64', held: 'Float32' });
export const ECHO_BYTES = ECHO.bytes;

export function encodeHand({ time, inputs, card, at, reach, ping, jitter, loss }: Hand): Payload {
	return HAND.encode([{ time, inputs, card: card ?? NO_CARD, x: at?.x ?? NaN, y: at?.y ?? NaN, reachX: reach.x, reachY: reach.y, ping, jitter, loss }]);
}

const measured = (value: number): number => value >= 0 ? value : NaN;

export function decodeHand(payload: Uint8Array): Hand | null {
	if (payload.byteLength !== HAND.bytes) return null;
	const [{ time, inputs, card, x, y, reachX, reachY, ping, jitter, loss }] = HAND.decode(payload);
	if (!Number.isFinite(time)) return null;
	const placed = Number.isFinite(x + y);
	return {
		time,
		inputs,
		at: placed ? { x, y } : null,
		card: placed && card !== NO_CARD && Number.isFinite(reachX + reachY) ? card : null,
		reach: { x: reachX, y: reachY },
		ping: measured(ping), jitter: measured(jitter), loss: measured(loss),
	};
}

export const encodeEchoes = (echoes: Echo[]): Payload => ECHO.encode(echoes);
export const decodeEchoes = (payload: Uint8Array): Echo[] => ECHO.decode(payload);

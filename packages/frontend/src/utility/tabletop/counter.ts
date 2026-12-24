/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { UNIT } from './card-design.js';
import { Eased } from './motion.js';
import { FACE, FELT, blend, shade } from './shapes.js';
import type { Point } from 'misskey-games';
import type { Frame, Measure, Rectangle } from './shapes.js';

type CounterSize = { height: number; size: number; pitch: number };

const { max, min, floor } = Math;

export const BELT = blend(FELT, shade(1), 0.375);
export const BELT_DEPTH = 2 * UNIT;
const BELT_MARGIN = 4 * UNIT;
const SIGN = { width: 10 * UNIT, size: 24 * UNIT };
const SIGNS = ['−', '', '+'];

export class Counter {
	private readonly known = new Eased();
	private belts: Eased[] = [];
	private sign: Eased | null = null;

	constructor(private readonly digits: number, private readonly signed: boolean) {
		this.reset();
	}

	private reset(): void {
		this.belts = Array.from({ length: this.digits }, () => new Eased());
		this.sign = this.signed ? new Eased() : null;
	}

	public approach(value: number | null, plus: number, rate: number, time: number): boolean {
		if (value != null && this.known.value === 0) this.reset();
		const arrivals = [this.known.approach(value != null ? 1 : 0, rate, time)];
		if (value != null) {
			for (const [slot, belt] of this.belts.entries()) arrivals.push(belt.approach(floor(Math.abs(value) / 10 ** slot), rate, time));
			if (this.sign != null) arrivals.push(this.sign.approach(value < 0 ? -1 : plus, rate, time));
		}
		return arrivals.every(Boolean);
	}

	public draw(frame: Frame, w: number, { x, y }: Point, { height, size, pitch }: CounterSize, measure: Measure): void {
		const { belts, sign, known: { value: known } } = this;
		const margin = height * BELT_MARGIN;
		const across = (belts.length * pitch + (sign != null ? SIGN.width + margin : 0) + margin) * w;
		const top = Math.round(y);
		const right = x - margin * w;
		const filled = known * belts.reduce((sum, { value }, slot) => sum + (slot === 0 ? 1 : min(value, 1)), 0);
		const opening = { x: x - across, y: top, w: across, h: Math.round(y + height * w) - top, pitch: pitch * w, depth: BELT_DEPTH * w };
		frame.panels.push({ kind: 'belts', ...opening, filled, fill: BELT });
		const put = (text: string, cell: Rectangle, scale: number, shift: number) => {
			if (text !== '' && shift < 1) frame.labels.push({ kind: 'numeral', text, size: scale, bold: true, color: FACE, opening: { ...opening, ...cell }, shift: shift * cell.h, x: cell.x + (cell.w - measure(text, scale, true)) / 2, y: cell.y + cell.h / 2 });
		};
		const roll = ({ value }: Eased, cell: Rectangle, scale: number, read: (turn: number) => string) => {
			const lower = floor(value);
			const shift = lower - value + 1 - known;
			put(read(lower), cell, scale, shift);
			if (value > lower) put(read(lower + 1), cell, scale, shift + 1);
		};
		for (const [slot, belt] of belts.entries()) {
			roll(belt, { x: right - (slot + 1) * pitch * w, y: top, w: pitch * w, h: opening.h }, size * w, turn => turn >= min(slot, 1) ? String(turn % 10) : '');
		}
		if (sign != null) roll(sign, { x: opening.x + margin * w, y: top, w: SIGN.width * w, h: opening.h }, SIGN.size * w, turn => SIGNS[turn + 1] ?? '');
	}
}

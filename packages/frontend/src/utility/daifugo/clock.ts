/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Point } from 'misskey-games';
import type { Motion, Rates } from '@/utility/tabletop/motion.js';
import type { Frame, Measure } from '@/utility/tabletop/shapes.js';
import { UNIT } from '@/utility/tabletop/card-design.js';
import { BELT, BELT_DEPTH } from '@/utility/tabletop/counter.js';
import { COARSE, approach, still } from '@/utility/tabletop/motion.js';
import { FACE } from '@/utility/tabletop/shapes.js';

const SECOND = 1000;
const BLANK = -1;
const { ceil, floor, max } = Math;

export class Clock {
	private deadline: number | null = null;
	private base = { x: BLANK, v: 0 };
	private readonly offset: Motion = still(0);

	constructor(private readonly now: () => number, private readonly calm: boolean) {}

	public get moving(): boolean {
		return this.base.v !== 0 || this.offset.x !== 0;
	}

	public get left(): number {
		return max(this.base.x, 0);
	}

	private read(): Clock['base'] {
		const x = this.deadline != null ? max(this.deadline - this.now(), 0) / SECOND : BLANK;
		return { x, v: x > 0 ? -1 : 0 };
	}

	private follow(): void {
		const next = this.read();
		this.offset.v += this.base.v - next.v;
		this.base = next;
	}

	public start(remaining: number | null): void {
		this.follow();
		this.deadline = remaining != null ? this.now() + remaining : null;
		this.offset.x += this.base.x - this.read().x;
		this.follow();
	}

	public advance(time: number, rates: Rates): void {
		this.follow();
		approach(this.offset, 0, rates.count, time, COARSE);
	}

	public draw(frame: Frame, w: number, { x, y }: Point, { height, size, pitch }: { height: number; size: number; pitch: number }, measure: Measure): void {
		const top = Math.round(y);
		const opening = { x: x - pitch * w, y: top, w: pitch * w, h: Math.round(y + height * w) - top, pitch: pitch * w, depth: BELT_DEPTH * w };
		const value = this.calm ? ceil(this.base.x) : this.base.x + this.offset.x;
		frame.panels.push({ kind: 'belts', ...opening, filled: 1, fill: BELT });
		for (const digit of [floor(value), floor(value) + 1]) {
			const text = String(digit);
			const shift = digit - value;
			if (digit >= 0 && shift < 1) frame.labels.push({ kind: 'numeral', text, size: size * w, bold: true, color: FACE, opening, shift: shift * opening.h, x: x - (opening.w + measure(text, size * w, true)) / 2, y: top + opening.h / 2 });
		}
	}
}

export const CLOCK_SIZE = { height: 36 * UNIT, size: 34 * UNIT, pitch: 28 * UNIT };

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { isReversed } from 'misskey-games/daifugo/index.js';
import type { View } from 'misskey-games/daifugo/index.js';
import type { Layout } from './layout.js';
import type { Rates } from '@/utility/tabletop/motion.js';
import type { Color, Figure, Rectangle } from '@/utility/tabletop/shapes.js';
import { UNIT } from '@/utility/tabletop/card-design.js';
import { BELT, BELT_DEPTH } from '@/utility/tabletop/counter.js';
import { COARSE, approach, still } from '@/utility/tabletop/motion.js';
import { FACE, SUITS, shade } from '@/utility/tabletop/shapes.js';

const SIGN = 0;
const WEDGE = 1;
const BLANK = 0;
const RANKS = 13;
const JACK = 11;
const THREE = 3;
const TWO = 2;
const COLUMNS = { weak: 0, wedge: 1, strong: 3 };
const WEDGE_COLUMNS = 2;
const WEDGE_SHAPE = { round: 2 * UNIT, depth: 4 * UNIT, dark: 0.4375 };
const NOTHING: Color = [0, 0, 0, 0];

function readSigns(view: View | null): { bound: number[]; weak: number; strong: number } {
	const contested = view?.field.type === 'contested' ? view.field : null;
	const reversed = view != null && isReversed(view);
	return {
		bound: SUITS.map((_, suit) => contested?.bound?.includes(suit) ? RANKS + 1 + suit : BLANK),
		weak: contested?.turned ? JACK : reversed ? TWO : THREE,
		strong: reversed ? THREE : TWO,
	};
}

class Belt {
	private readonly turned = still(1);

	constructor(private before: number, private after: number) {}

	public advance(shown: number, rates: Rates, time: number): boolean {
		if (this.turned.x === 1 && shown !== this.after) {
			this.before = this.after;
			this.after = shown;
			Object.assign(this.turned, still(0));
		}
		return approach(this.turned, 1, rates.count, time, COARSE) && shown === this.after;
	}

	public figure(opening: Rectangle, w: number, ink: Color): Figure {
		return { ...opening, fill: BELT, edge: ink, shape: [BELT_DEPTH * w, this.turned.x, this.before, this.after], form: SIGN };
	}
}

export class Signs {
	private readonly bound = SUITS.map(() => new Belt(BLANK, BLANK));
	private readonly weak = new Belt(THREE, THREE);
	private readonly strong = new Belt(TWO, TWO);
	public moving = false;

	public advance(view: View | null, rates: Rates, time: number): void {
		const shown = readSigns(view);
		this.moving = [
			...this.bound.map((belt, suit) => belt.advance(shown.bound[suit], rates, time)),
			this.weak.advance(shown.weak, rates, time),
			this.strong.advance(shown.strong, rates, time),
		].includes(false);
	}

	public figures(layout: Layout): Figure[] {
		const { w } = layout;
		return [
			...this.bound.map((belt, suit) => belt.figure(layout.bound(suit), w, SUITS[suit])),
			this.weak.figure(layout.strength(COLUMNS.weak, 1), w, FACE),
			{ ...layout.strength(COLUMNS.wedge, WEDGE_COLUMNS), fill: shade(WEDGE_SHAPE.dark), edge: NOTHING, shape: [WEDGE_SHAPE.round * w, WEDGE_SHAPE.depth * w, 0, 0], form: WEDGE },
			this.strong.figure(layout.strength(COLUMNS.strong, 1), w, FACE),
		];
	}
}

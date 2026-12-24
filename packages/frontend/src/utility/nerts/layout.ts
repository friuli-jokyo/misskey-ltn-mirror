/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { COLUMNS, PILES } from 'misskey-games/nerts/index.js';
import type { Point } from 'misskey-games';
import type { Area, Rectangle, Spot } from '@/utility/tabletop/shapes.js';
import { ASPECT, CARD, CORNER, UNIT } from '@/utility/tabletop/card-design.js';
import { covers } from '@/utility/tabletop/shapes.js';

export { covers };

type SeatPart = keyof typeof PARTS;

const { PI, abs, min, max, hypot } = Math;

const STRIP = CARD.index * UNIT;
const GAP = 12 * UNIT;
const LONGEST = 6 * STRIP;
const TALL = ASPECT + LONGEST;
const COLUMN_STEP = 1 + GAP;
const BOARD_HEIGHT = 2 * TALL + ASPECT + 2 * GAP;
const CATCH = 0.9;

const NERTS = 1;
const FIRST_COLUMN = 2;
const STOCK = FIRST_COLUMN + COLUMNS;
const WASTE = STOCK + 1;
const SEAT = WASTE + 1;
const CHAIR = 2;
const PARTS = {
	nerts: { from: 0, across: FIRST_COLUMN },
	columns: { from: FIRST_COLUMN, across: COLUMNS },
	stock: { from: STOCK, across: SEAT - STOCK },
} as const;

export const SEAT_PARTS = ['nerts', 'columns', 'stock'] as const satisfies SeatPart[];

const strip = (count: number): number => min(STRIP, LONGEST / max(count - 1, 1));

export class Layout {
	public readonly sized: boolean;
	public readonly w: number = 1;
	public readonly h: number;
	public readonly pitch: number = 1;
	private readonly left: number = 0;
	private readonly top: number = 0;
	private readonly middle: number = 0;
	private readonly bottom: number = 0;
	private readonly half: number;
	private readonly across: number;
	private readonly flipped: boolean;

	constructor(private readonly size: number, private readonly viewer: number, canvas: { width: number; height: number } | null) {
		this.sized = canvas != null;
		this.half = size / 2;
		this.across = this.half * SEAT;
		this.flipped = viewer >= this.half;
		if (canvas != null) {
			const { width, height } = canvas;
			this.w = min(width / (this.across + GAP * (this.across + 1)), height / (BOARD_HEIGHT + 2 * GAP));
			this.pitch = this.w * COLUMN_STEP;
			this.left = (width - this.pitch * this.across + this.w * GAP) / 2;
			this.top = (height - this.w * BOARD_HEIGHT) / 2;
			this.middle = this.top + this.w * (TALL + GAP);
			this.bottom = this.middle + this.w * (ASPECT + GAP);
		}
		this.h = this.w * ASPECT;
	}

	public far(player: number): boolean {
		return player >= this.half !== this.flipped;
	}

	public facing(player: number): number {
		return this.far(player) ? -1 : 1;
	}

	private seatX(player: number, column: number): number {
		const seat = player % this.half;
		return this.left + this.pitch * (SEAT * (this.flipped ? this.half - 1 - seat : seat) + column);
	}

	private seatY(player: number): number {
		return this.far(player) ? this.top : this.bottom;
	}

	private slot(player: number, slot: number, down = 0): Spot {
		return this.far(player)
			? { x: this.seatX(player, SEAT - 1 - slot), y: this.top + this.w * (TALL - ASPECT - down), angle: PI }
			: { x: this.seatX(player, slot), y: this.bottom + this.w * down, angle: 0 };
	}

	public nerts(player: number, spread = 1): Spot {
		return this.slot(player, NERTS * spread);
	}

	public column(player: number, column: number, count = 1, index = 0): Spot {
		return this.slot(player, FIRST_COLUMN + column, strip(count) * index);
	}

	public stock(player: number): Spot {
		return this.slot(player, STOCK);
	}

	public waste(player: number, fan = 0): Spot {
		return this.slot(player, WASTE, STRIP * fan);
	}

	public pile(pile: number): Spot {
		return { x: this.left + this.pitch * (this.flipped ? this.size * PILES - 1 - pile : pile), y: this.middle, angle: 0 };
	}

	public pileBeside(pile: number, side: number): number | null {
		const beside = pile + (this.flipped ? -side : side);
		return beside >= 0 && beside < this.size * PILES ? beside : null;
	}

	public chair(player: number): Point {
		return this.far(player)
			? { x: this.seatX(player, SEAT - CHAIR), y: this.top + this.w * (TALL - ASPECT - GAP - 1) }
			: { x: this.seatX(player, 0), y: this.bottom + this.w * (ASPECT + GAP) };
	}

	private area({ x, y }: Point, columns: number, rows: number, pad: number): Area {
		const { w, pitch } = this;
		return { x: x - pad * w, y: y - pad * w, w: pitch * columns - GAP * w + 2 * pad * w, h: (rows + 2 * pad) * w, round: (CORNER + pad) * w };
	}

	public riverArea(pad: number): Area {
		return this.area({ x: this.left, y: this.middle }, this.across, ASPECT, pad);
	}

	public seatArea(player: number, pad: number): Area {
		return this.area({ x: this.seatX(player, 0), y: this.seatY(player) }, SEAT, TALL, pad);
	}

	public partArea(player: number, part: SeatPart, pad: number): Area {
		const { from, across } = PARTS[part];
		return this.area({ x: this.seatX(player, this.far(player) ? SEAT - from - across : from), y: this.seatY(player) }, across, TALL, pad);
	}

	public nertsArea(player: number, pad: number): Area {
		return this.area(this.nerts(player, this.far(player) ? 1 : 0), PARTS.nerts.across, ASPECT, pad);
	}

	public stockArea(player: number, pad: number): Area {
		return this.area(this.stock(player), 1, ASPECT, pad);
	}

	public standingArea(index: number): Area {
		const columns = this.across / this.size;
		return this.area({ x: this.left + columns * this.pitch * index, y: this.middle }, columns, ASPECT, 0);
	}

	public button(part: SeatPart): Rectangle {
		const h = this.w * (TALL - ASPECT - 2 * GAP - 1);
		return { x: this.seatX(this.viewer, PARTS[part].from), y: this.bottom + this.w * TALL - h, w: this.pitch + this.w, h };
	}

	public cardMiddle({ x, y }: Point): Point {
		return { x: x + this.w / 2, y: y + this.h / 2 };
	}

	public cardCorner({ x, y }: Point): Point {
		return { x: x - this.w / 2, y: y - this.h / 2 };
	}

	public onCard(corner: Point, at: Point): boolean {
		return covers({ x: corner.x, y: corner.y, w: this.w, h: this.h }, at);
	}

	public pileDistance(pile: number, corner: Point, share = 1): number | null {
		const { x, y } = this.pile(pile);
		const dx = corner.x - x;
		const dy = corner.y - y;
		return abs(dx) < this.w * share && abs(dy) < this.h * share ? hypot(dx, dy) : null;
	}

	public pileCatch(pile: number, corner: Point): number | null {
		return this.pileDistance(pile, corner, CATCH);
	}

	public columnCatch(column: number, count: number, { x, y }: Point): number | null {
		const next = this.column(this.viewer, column, count + 1, count);
		if (abs(x - next.x) >= this.w * CATCH || y <= this.bottom - this.h / 2 || y >= next.y + this.h * CATCH) return null;
		return hypot(x - next.x, max(0, y - next.y));
	}

	public toCards({ x, y }: Point): Point {
		return { x: (x - this.left) / this.w, y: (y - this.top) / this.w };
	}

	public toPixels({ x, y }: Point): Point {
		return { x: this.left + x * this.w, y: this.top + y * this.w };
	}

	public turn({ x, y }: Point): Point {
		return this.flipped ? { x: this.across * COLUMN_STEP - GAP - x, y: BOARD_HEIGHT - y } : { x, y };
	}

	public turnReach({ x, y }: Point): Point {
		return this.flipped ? { x: -x, y: -y } : { x, y };
	}

	public toBoard(at: Point): Point {
		return this.turn(this.toCards(at));
	}

	public middleInCards(corner: Point): Point {
		return this.toCards(this.cardMiddle(corner));
	}

	public get riverMiddle(): Point {
		return { x: this.left + this.pitch * (this.size * PILES - 1) / 2, y: this.middle };
	}

	public get listener(): Point {
		return { x: (this.pitch * this.across / this.w - GAP) / 2, y: (this.bottom - this.top) / this.w + TALL };
	}

	public get halfWidth(): number {
		return this.left / this.w + this.listener.x;
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { deckSize, trades } from 'misskey-games/daifugo/index.js';
import { BLOCK, REACH } from './gavel.js';
import type { Point } from 'misskey-games';
import type { Rest } from './gavel.js';
import type { Area, Rectangle, Spot } from '@/utility/tabletop/shapes.js';
import { ASPECT, CARD, UNIT } from '@/utility/tabletop/card-design.js';

export type Fan = { pivot: Point; radius: number; first: number; step: number; count: number };
type Canvas = { width: number; height: number };
type Arrangement = { stacked: boolean; above: boolean; across: number; columns: number; width: number; height: number; scale: number };

const { PI, abs, asin, ceil, cos, floor, hypot, max, min, sin } = Math;

const GAP = 12;
export const COUNT = 36;
const STEP = CARD.width + GAP;
const MARGIN = GAP;
const SIDE = 2;
const MIDDLE = 4;
const PILE_SHIFT = 8;
const PILE_STEP = 4;
const PILE = CARD.height + PILE_SHIFT;
const PLACE_ROOM = 23;
const HEAD = PLACE_ROOM + CARD.width + GAP + COUNT;
const HAND = PILE + GAP + COUNT;
const ROW = CARD.index + CARD.height;
const ZONE = ROW + GAP + COUNT;
const STANDING = ROW;
const OWN_SEAT = CARD.width + PILE_STEP;
const GAVEL_MARGIN = 4;
const BLOCK_MARGIN = 2;
const REST = { x: 46, y: 27, angle: PI / 4 };
const BLOCK_ROW = 76;

export const HELD_LIFT = 2;
const LIFTS_TO_EYE = 32;
export const nearness = (lift: number): number => 1 / (1 - max(lift, 0) / LIFTS_TO_EYE);
const HELD = nearness(HELD_LIFT);
const OPENING = PI / 4;
const LOOSEST = 40;
const NARROWEST = 28;
const SAG = 53;
const TIGHTEST_RADIUS = 4 * CARD.width;
const HELD_REACH = CARD.width * HELD / 2 * cos(OPENING / 2);
const HELD_DROP = CARD.width * HELD / 2 * sin(OPENING / 2);
const INDEX_DROP = 48 * HELD * cos(OPENING / 2);
const FAN = CARD.index + SAG + INDEX_DROP + HELD_DROP;
const FAN_REST = (CARD.height - 48) * HELD * cos(OPENING / 2);
const OWN_TOTAL_ROOM = PLACE_ROOM + 24;
const OWN_TOTAL = PLACE_ROOM + GAP + COUNT;

const span = (columns: number): number => columns * STEP - GAP;
const mostHeld = (size: number): number => floor(deckSize(size) / size) + trades([...Array(size).keys()])[0].count;
const standingColumns = (width: number): number => floor((width + GAP) / STEP);

function arrange(size: number, seated: boolean, { width: canvasWidth, height: canvasHeight }: Canvas): Arrangement {
	const others = seated ? size - 1 : size;
	const candidates = [false, true].flatMap(stacked => [false, true].flatMap(above => Array.from({ length: others }, (_, index): Arrangement => {
		const across = index + 1;
		const columns = above ? SIDE + MIDDLE : 2 * SIDE + MIDDLE;
		const width = max(span(columns), span(across * (stacked ? 1 : 2)), seated ? NARROWEST * (mostHeld(size) - 1) + 2 * HELD_REACH : 0);
		const seats = ceil(others / across) * ((stacked ? HEAD + GAP + HAND : HAND) + GAP);
		const standings = ceil(size / standingColumns(width)) * (STANDING + GAP) - GAP;
		const head = seats + (above ? ZONE + GAP : 0) + ZONE + GAP;
		const height = head + max(seated ? COUNT + GAP + (above ? OWN_TOTAL_ROOM : 0) + FAN : 0, OWN_SEAT + (above ? OWN_TOTAL : 0) + standings);
		return { stacked, above, across, columns, width, height, scale: min(canvasWidth / (width + 2 * MARGIN), canvasHeight / (height + 2 * MARGIN)) };
	})));
	const largest = max(...candidates.map(({ scale }) => scale));
	const lines = ({ across }: Arrangement) => ceil(others / across);
	return candidates.filter(({ scale }) => scale > largest * (1 - 1e-6)).reduce((best, next) => (lines(next) - lines(best) || best.height - next.height) < 0 ? next : best);
}

export class Layout {
	public readonly sized: boolean;
	public readonly w: number = 1;
	public readonly h: number;
	private readonly unit: number = UNIT;
	private readonly others: number;
	private readonly arrangement: Arrangement;
	private readonly canvas: { width: number; height: number };
	private readonly rows: { seats: number; pitch: number; sides: number; field: number; sign: number; fan: number; standings: number };
	private readonly left: number;

	constructor(private readonly size: number, private readonly viewer: number | null, canvas: Canvas | null) {
		this.sized = canvas != null;
		this.others = viewer != null ? size - 1 : size;
		const given = canvas ?? { width: 1, height: 1 };
		this.arrangement = arrange(size, viewer != null, given);
		if (canvas != null) this.unit = this.arrangement.scale;
		this.w = this.unit * CARD.width;
		this.h = this.w * ASPECT;
		this.canvas = { width: given.width / this.unit, height: given.height / this.unit };
		this.left = (this.canvas.width - span(this.arrangement.columns)) / 2;
		this.rows = this.spreadRows();
	}

	private spreadRows(): Layout['rows'] {
		const { stacked, above, across, height } = this.arrangement;
		const lines = ceil(this.others / across);
		const free = max(this.canvas.height - height - 2 * MARGIN, 0);
		const spare = free - (this.viewer != null ? min(free, FAN_REST) : 0);
		const share = spare / (lines + (above ? 3 : 2));
		const pitch = (stacked ? HEAD + GAP + HAND : HAND) + GAP + share;
		const seats = MARGIN + share;
		const sides = seats + lines * pitch;
		const field = sides + (above ? ZONE + GAP + share : 0);
		const sign = field + ZONE + GAP;
		const room = sign + COUNT + GAP + (above ? OWN_TOTAL_ROOM : 0);
		const standings = ceil(this.size / this.standingsAcross) * (STANDING + GAP) - GAP;
		const beneath = sign + OWN_SEAT + (above ? OWN_TOTAL : 0);
		return { seats, pitch, sides, field, sign, fan: room + CARD.index + max(share, (this.canvas.height - MARGIN - room - FAN - FAN_REST) / 2), standings: beneath + (this.canvas.height - MARGIN - beneath - standings) / 2 };
	}

	private get standingsAcross(): number {
		return ceil(this.size / ceil(this.size / standingColumns(this.arrangement.width)));
	}

	private place(x: number, y: number): Point {
		return { x: x * this.unit, y: y * this.unit };
	}

	private area(x: number, y: number, columns: number, h: number, pad: number): Area {
		return { ...this.place(x - pad, y - pad), w: (span(columns) + 2 * pad) * this.unit, h: (h + 2 * pad) * this.unit, round: (CARD.corner + pad) * this.unit };
	}

	private column(column: number): number {
		return this.left + column * STEP;
	}

	private get fieldLeft(): number {
		return this.column((this.arrangement.columns - MIDDLE) / 2);
	}

	private get gavelLeft(): number {
		return this.column(this.arrangement.columns - SIDE);
	}

	private seat(player: number): Point {
		const { across, stacked } = this.arrangement;
		const index = this.viewer != null ? (player - this.viewer + this.size) % this.size - 1 : player;
		const row = floor(index / across);
		const beside = min(this.others - row * across, across);
		const columns = stacked ? 1 : 2;
		return { x: (this.canvas.width - span(beside * columns)) / 2 + index % across * columns * STEP, y: this.rows.seats + row * this.rows.pitch };
	}

	private hand(player: number): Point {
		const { x, y } = this.seat(player);
		return this.arrangement.stacked ? { x, y: y + HEAD + GAP } : { x: x + STEP, y };
	}

	private spread(count: number, index: number, x: number, columns: number): number {
		const room = span(columns) - CARD.width;
		const step = min(STEP, floor(room / max(count - 1, 1)));
		return x + (room - step * (count - 1)) / 2 + step * index;
	}

	private counter(x: number, y: number, across: number): Point {
		return this.place(x + (CARD.width + across) / 2, y);
	}

	public seatArea(player: number, pad: number): Area {
		const { x, y } = this.seat(player);
		return this.arrangement.stacked ? this.area(x, y, 1, HEAD + GAP + HAND, pad) : this.area(x, y, 2, HAND, pad);
	}

	public handArea(player: number, pad: number): Area {
		const { x, y } = this.hand(player);
		return this.area(x, y, 1, PILE, pad);
	}

	public pileArea(pad: number): Area {
		return this.area(this.left, this.rows.sides, SIDE, ZONE, pad);
	}

	public fieldArea(pad: number): Area {
		return this.area(this.fieldLeft, this.rows.field, MIDDLE, ZONE, pad);
	}

	public gavelArea(pad: number): Area {
		return this.area(this.gavelLeft, this.rows.sides, SIDE, ZONE, pad);
	}

	public avatar(player: number): Point {
		if (player === this.viewer) return this.place(this.left, this.rows.sign + (this.arrangement.above ? PLACE_ROOM : 0));
		const { x, y } = this.seat(player);
		return this.place(x, y + PLACE_ROOM);
	}

	public formerPlace(player: number): Point {
		if (player === this.viewer && !this.arrangement.above) return this.place(this.left + STEP + CARD.width / 2, this.rows.sign + (CARD.width - COUNT) / 2);
		const { x, y } = player === this.viewer ? { x: this.left, y: this.rows.sign } : this.seat(player);
		return this.place(x + CARD.width / 2, y + PLACE_ROOM / 2);
	}

	public total(player: number, across: number): Point {
		if (player === this.viewer) return this.arrangement.above ? this.counter(this.left, this.rows.sign + PLACE_ROOM + CARD.width + GAP, across) : this.counter(this.left + STEP, this.rows.sign + CARD.width - COUNT, across);
		const { x, y } = this.seat(player);
		return this.counter(x, y + (this.arrangement.stacked ? HEAD : HAND) - COUNT, across);
	}

	public count(player: number, across: number): Point {
		const { x, y } = this.hand(player);
		return this.counter(x, y + PILE + GAP, across);
	}

	public finish(player: number, across: number): Point {
		if (player === this.viewer) return this.counter((this.canvas.width - CARD.width) / 2, this.rows.fan + (CARD.height - COUNT) / 2, across);
		const { x, y } = this.hand(player);
		return this.counter(x, y + (PILE - COUNT) / 2, across);
	}

	private opening(column: number, columns: number, row: number): Rectangle {
		return { ...this.place(this.fieldLeft + column * STEP, row), w: span(columns) * this.unit, h: COUNT * this.unit };
	}

	public bound(suit: number): Rectangle {
		return this.opening(suit, 1, this.rows.field + ROW + GAP);
	}

	public strength(column: number, columns: number): Rectangle {
		return this.opening(column, columns, this.rows.sign);
	}

	public clock(across: number): Point {
		return this.counter(this.gavelLeft, this.rows.sides + ROW + GAP, across);
	}

	public get button(): Rectangle {
		const columns = this.arrangement.above ? 1 : SIDE;
		return { ...this.place(this.column(this.arrangement.columns - columns), this.rows.sign), w: span(columns) * this.unit, h: this.w };
	}

	public held(player: number, count: number, index: number): Spot {
		const { x, y } = this.hand(player);
		return { ...this.place(x, y + PILE_SHIFT - min(PILE_STEP, PILE_SHIFT / max(count - 1, 1)) * index), angle: 0 };
	}

	public blind(index: number): Spot {
		return { ...this.place(this.left, this.rows.sides + (ZONE - CARD.height) / 2 + PILE_SHIFT - PILE_STEP * index), angle: 0 };
	}

	public get discards(): Spot {
		return { ...this.place(this.left + STEP, this.rows.sides + (ZONE - CARD.height) / 2 + PILE_SHIFT), angle: 0 };
	}

	public played(count: number, index: number, latest: boolean): Spot {
		return { ...this.place(this.spread(count, index, this.fieldLeft, MIDDLE), this.rows.field + (latest ? CARD.index : 0)), angle: 0 };
	}

	public given(counts: number[], trade: number, index: number): Spot {
		const columns = counts.reduce((sum, count) => sum + count, 0);
		const before = counts.slice(0, trade).reduce((sum, count) => sum + count, 0);
		const parting = counts.length > 1 ? MIDDLE - columns : 0;
		const x = this.fieldLeft + (MIDDLE - columns - parting) / 2 * STEP + (before + index + (trade > 0 ? parting : 0)) * STEP;
		return { ...this.place(x, this.rows.field + (ROW - CARD.height) / 2), angle: 0 };
	}

	public fan(count: number): Fan {
		const gaps = max(count - 1, 1);
		const half = min(this.canvas.width / 2 - MARGIN - HELD_REACH, LOOSEST * gaps / 2);
		const arched = half / sin(OPENING / 2);
		const radius = max(arched * (1 - cos(OPENING / 2)) <= SAG ? arched : (half ** 2 + SAG ** 2) / (2 * SAG), TIGHTEST_RADIUS);
		const step = min(2 * asin(half / radius) / gaps, LOOSEST / radius);
		return { pivot: this.place(this.canvas.width / 2, this.rows.fan + radius), radius: (radius - CARD.height * HELD / 2) * this.unit, first: -step * (count - 1) / 2, step, count };
	}

	public own({ pivot, radius, first, step }: Fan, index: number, pulled: number): Spot {
		const angle = first + step * index;
		const out = radius + pulled * CARD.index * this.unit;
		return { x: pivot.x + out * sin(angle) - this.w / 2, y: pivot.y - out * cos(angle) - this.h / 2, angle };
	}

	public onHeld(spot: Spot, at: Point): boolean {
		const middle = this.cardMiddle(spot);
		const x = at.x - middle.x;
		const y = at.y - middle.y;
		return abs(x * cos(spot.angle) + y * sin(spot.angle)) <= this.w * HELD / 2 && abs(y * cos(spot.angle) - x * sin(spot.angle)) <= this.h * HELD / 2;
	}

	public standing(index: number): Area {
		const across = this.standingsAcross;
		const row = floor(index / across);
		const beside = min(this.size - row * across, across);
		const columns = span(2 * across) <= this.arrangement.width ? 2 : 1;
		return this.area((this.canvas.width - span(beside * columns)) / 2 + index % across * columns * STEP, this.rows.standings + row * (STANDING + GAP), columns, STANDING, 0);
	}

	public standingAvatar(index: number): Point {
		const { x, y, w } = this.standing(index);
		return { x: x + (w - this.w) / 2, y: y + PLACE_ROOM * this.unit };
	}

	public get blockMiddle(): Point {
		return this.place(this.block.x, this.block.y);
	}

	public get block(): Point {
		return { x: this.gavelLeft + BLOCK_MARGIN + BLOCK.radius, y: this.rows.sides + BLOCK_ROW };
	}

	public gavel(player: number | null): Rest {
		const { x, y, angle } = REST;
		if (player == null) return { x: this.gavelLeft + x, y: this.rows.sides + y, angle };
		const { field } = this.rows;
		const across = REACH * cos(angle);
		const down = REACH * sin(angle);
		if (player === this.viewer) return { x: (this.canvas.width - across) / 2, y: field + ROW - GAVEL_MARGIN - down, angle };
		const seat = this.hand(player).x + CARD.width / 2;
		const end = max(this.fieldLeft + CARD.corner, min(this.fieldLeft + span(MIDDLE) - CARD.corner, seat));
		const inward = seat < this.canvas.width / 2 ? 1 : -1;
		return { x: end + inward * across, y: field + GAVEL_MARGIN + down, angle: inward > 0 ? angle - PI : -angle };
	}

	public cardMiddle({ x, y }: Point): Point {
		return { x: x + this.w / 2, y: y + this.h / 2 };
	}

	public cardCorner({ x, y }: Point): Point {
		return { x: x - this.w / 2, y: y - this.h / 2 };
	}

	public toCards({ x, y }: Point): Point {
		return { x: x / this.w, y: y / this.w };
	}

	public middleInCards(corner: Point): Point {
		return this.toCards(this.cardMiddle(corner));
	}

	public get listener(): Point {
		return { x: this.halfWidth, y: this.canvas.height * UNIT };
	}

	public get halfWidth(): number {
		return this.canvas.width * UNIT / 2;
	}

	private approach(player: number): { from: Point; toward: Point; far: number } {
		const middle = ({ x, y, w, h }: Rectangle): Point => ({ x: x + w / 2, y: y + h / 2 });
		const from = player === this.viewer ? this.cardMiddle(this.own(this.fan(1), 0, 0)) : middle(this.handArea(player, 0));
		const to = middle(this.fieldArea(0));
		const far = hypot(to.x - from.x, to.y - from.y);
		return { from, toward: { x: (to.x - from.x) / far, y: (to.y - from.y) / far }, far };
	}

	public toApproach(player: number, at: Point): Point {
		const { from, toward, far } = this.approach(player);
		const x = at.x - from.x;
		const y = at.y - from.y;
		return { x: (y * toward.x - x * toward.y) / this.w, y: (x * toward.x + y * toward.y) / far };
	}

	public fromApproach(player: number, { x, y }: Point): Point {
		const { from, toward, far } = this.approach(player);
		return { x: from.x + toward.x * y * far - toward.y * x * this.w, y: from.y + toward.y * y * far + toward.x * x * this.w };
	}
}

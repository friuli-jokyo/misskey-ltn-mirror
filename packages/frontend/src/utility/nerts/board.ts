/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { COLUMNS, PILES, RANKS, TURN, reshuffle } from 'misskey-games/nerts/index.js';
import { Layout } from './layout.js';
import { HOVER, RESTING, expose, hide, identify, isHovering, uppermost } from './piece.js';
import type { Point } from 'misskey-games';
import type { Card } from 'misskey-games/nerts/index.js';
import type { Piece } from './piece.js';
import type { Motion, Rates } from '@/utility/tabletop/motion.js';
import type { Pose } from '@/utility/tabletop/piece.js';
import type { Spot } from '@/utility/tabletop/shapes.js';
import type { Sound } from '@/utility/tabletop/speaker.js';
import { UNIT } from '@/utility/tabletop/card-design.js';
import { REST } from '@/utility/tabletop/cards.js';
import { MOVE, chooseRates, still } from '@/utility/tabletop/motion.js';
import { LAYERS, POSE_KEYS, flat, rest } from '@/utility/tabletop/piece.js';

export type Place = { player: number; nerts: Piece[]; columns: Piece[][]; waste: Piece[]; shown: number; stock: Piece[]; stuck: boolean; dealt: number | null };
export type Sent = { piece: Piece; from: Point };
type Stack = Spot & { pieces: Piece[]; river: boolean; lock: Motion | null };

const { PI, abs, max, sin, cos, hypot } = Math;

export const SUBSTEP = 1 / 240;
export const HOP_TIME = 3 / MOVE;
const HOP = 96 * UNIT;
const HOP_TILT = 32 * UNIT;
const LAND_HOP = 12 * UNIT;

export class Board {
	public layout: Layout;
	public now = 0;
	public readonly rates: Rates;
	public readonly river: Piece[][];
	public readonly places: Place[];
	public readonly complete = new Set<number>();
	public readonly locks: { river: Motion[]; stocks: Motion[] };
	private events: { time: number; run: () => void }[] = [];
	private sounds: Sound[] = [];

	constructor(public readonly size: number, private readonly viewer: number, public readonly calm: boolean) {
		this.layout = new Layout(size, viewer, null);
		this.rates = chooseRates(calm);
		this.river = Array.from({ length: size * PILES }, () => []);
		this.places = Array.from({ length: size }, (_, player) => ({
			player,
			nerts: [], columns: Array.from({ length: COLUMNS }, () => []), waste: [], shown: 0, stock: [], stuck: false, dealt: null,
		}));
		this.locks = { river: this.river.map(() => still(1)), stocks: this.places.map(() => still(1)) };
	}

	public get moving(): boolean {
		return this.events.length > 0 || this.pieces().some(piece => piece.live) || this.allLocks.some(({ v }) => v !== 0);
	}

	public get hover(): number {
		return this.calm ? 0 : HOVER;
	}

	public get allLocks(): Motion[] {
		return [...this.locks.river, ...this.locks.stocks];
	}

	public get sealed(): boolean {
		return this.allLocks.every(({ x }) => x === 1);
	}

	public resize(width: number, height: number): void {
		this.layout = new Layout(this.size, this.viewer, { width, height });
		this.restAll();
	}

	public advance(time: number): void {
		this.now += time;
		const due = this.events.filter(event => event.time <= this.now);
		this.events = this.events.filter(event => event.time > this.now);
		for (const event of due) event.run();
	}

	public after(delay: number, run: () => void): void {
		this.events.push({ time: this.now + delay, run });
	}

	public emit(sound: Sound): void {
		this.sounds.push(sound);
	}

	public takeSounds(): Sound[] {
		return this.sounds.splice(0);
	}

	public pieces(): Piece[] {
		return [...this.river.flat(), ...this.places.flatMap(place => [...place.nerts, ...place.columns.flat(), ...place.stock, ...place.waste])];
	}

	public spots(): Stack[] {
		const { layout, locks } = this;
		return [
			...this.river.map((pieces, pile) => ({ pieces, river: true, lock: locks.river[pile], ...layout.pile(pile) })),
			...this.places.flatMap(({ player, nerts, columns, stock, waste }) => [
				{ pieces: nerts, river: false, lock: null, ...layout.nerts(player) },
				...columns.map((pieces, column) => ({ pieces, river: false, lock: null, ...layout.column(player, column) })),
				{ pieces: stock, river: false, lock: locks.stocks[player], ...layout.stock(player) },
				{ pieces: waste, river: false, lock: null, ...layout.waste(player) },
			]),
		];
	}

	public goals(): Map<Piece, Pose> {
		const { layout } = this;
		const out = new Map<Piece, Pose>();
		const put = (piece: Piece, at: Spot, more: Partial<Pose> = {}) => {
			const pose = { ...flat(at.x, at.y, at.angle), phi: piece.up && !(this.calm && piece.face == null) ? 0 : PI, ...more };
			if (piece.toss != null) {
				const across = cos(at.angle);
				const along = sin(at.angle);
				pose.lift += HOP * hypot(piece.toss.x, piece.toss.y);
				pose.tiltX += HOP_TILT * (piece.toss.x * across + piece.toss.y * along);
				pose.tiltY += HOP_TILT * (piece.toss.y * across - piece.toss.x * along);
			}
			out.set(piece, { ...pose, ...('at' in piece.placement ? { tiltX: 0, tiltY: 0, ...piece.placement.at } : {}) });
		};
		for (const [pile, pieces] of this.river.entries()) for (const piece of pieces) put(piece, layout.pile(pile), this.complete.has(pile) && pieces.length === RANKS ? { phi: PI } : {});
		for (const { player, nerts, columns, stock, waste, shown, dealt } of this.places) {
			const last = (dealt ?? nerts.length) - 1;
			for (const [index, piece] of nerts.entries()) put(piece, layout.nerts(player, last > 0 ? index / last : 1), { tiltX: index > 0 ? -REST : 0 });
			for (const [column, pieces] of columns.entries()) {
				for (const [index, piece] of pieces.entries()) put(piece, layout.column(player, column, pieces.length, index), { tiltY: index > 0 ? -REST : 0 });
			}
			for (const piece of stock) put(piece, layout.stock(player));
			for (const [index, piece] of waste.entries()) {
				const fan = max(0, index - max(0, waste.length - shown));
				put(piece, layout.waste(player, fan), { tiltY: fan > 0 ? -REST : 0 });
			}
		}
		return out;
	}

	public restAll(): void {
		for (const [piece, goal] of this.goals()) rest(piece, goal);
	}

	public settle(moved: Iterable<Piece> = [], layer: number = LAYERS.flying): void {
		if (!this.layout.sized) return;
		const lifted = new Set(moved);
		for (const [piece, goal] of this.goals()) {
			if (piece.placement.type === 'gripped') continue;
			const changed = POSE_KEYS.some(key => abs(piece.goal[key] - goal[key]) > 1e-6);
			piece.goal = goal;
			if (!changed && !lifted.has(piece)) continue;
			piece.layer = max(lifted.has(piece) ? layer : abs(piece.motion.phi.x - goal.phi) > 1e-3 ? LAYERS.turning : LAYERS.settled, piece.live ? piece.layer : LAYERS.settled);
			piece.swaying = lifted.has(piece) && layer === LAYERS.flying || piece.live && piece.swaying;
			piece.live = true;
		}
	}

	public lower(pieces: Piece[]): void {
		for (const piece of pieces) if (isHovering(piece)) piece.placement = RESTING;
	}

	public unclaim(pieces: Piece[] = this.pieces()): void {
		this.lower(pieces);
		for (const piece of pieces) piece.claim = null;
	}

	public interrupt(): void {
		this.unclaim();
		for (const piece of this.pieces()) piece.toss = null;
	}

	public hop(pieces: Piece[], heading: Point): void {
		if (this.calm) return;
		for (const piece of pieces) piece.toss = heading;
		this.settle();
		this.after(HOP_TIME, () => {
			for (const piece of pieces) if (piece.toss === heading) piece.toss = null;
			this.settle();
		});
	}

	public land(piece: Piece, pile: number): void {
		if (!this.river[pile].includes(piece)) return;
		if (piece.live && hypot(piece.pose.x - piece.goal.x, piece.pose.y - piece.goal.y) > this.layout.w / 8) {
			this.after(SUBSTEP, () => this.land(piece, pile));
			return;
		}
		for (const side of [-1, 1]) {
			const beside = this.layout.pileBeside(pile, side);
			if (beside != null) this.hop(this.river[beside], { x: side * LAND_HOP, y: 0 });
		}
		if (this.river[pile].length !== RANKS) return;
		this.complete.add(pile);
		this.settle(this.river[pile].slice(-1), LAYERS.turning);
	}

	public launch(piece: Piece): Sent {
		return { piece, from: this.layout.toCards(piece.pose) };
	}

	public isLeaving(sent: Sent | null): boolean {
		if (sent?.piece.live !== true) return false;
		const { x, y } = this.layout.toCards(sent.piece.pose);
		return hypot(x - sent.from.x, y - sent.from.y) < 1;
	}

	public nearestPile(player: number, x: number, excluded: (pile: number) => boolean = () => false): Piece[] | null {
		const distance = (pile: number) => abs(this.layout.pile(pile).x - x);
		const [nearest] = [...this.river.keys()].filter(pile => uppermost(this.river[pile])?.owner === player && !excluded(pile)).sort((a, b) => distance(a) - distance(b));
		return nearest != null ? this.river[nearest] : null;
	}

	private detach(piece: Piece): Piece[] | null {
		const { nerts, waste, columns } = this.places[piece.owner];
		const from = [nerts, waste, ...columns, ...this.river].find(pieces => pieces.includes(piece));
		from?.splice(from.indexOf(piece), 1);
		return from ?? null;
	}

	public transfer(pieces: Piece[], to: Piece[]): void {
		for (const piece of pieces) {
			const place = this.places[piece.owner];
			if (this.detach(piece) === place.waste) place.shown = max(1, place.shown - 1);
		}
		to.push(...pieces);
	}

	public stow(pieces: Piece[]): void {
		for (const piece of pieces) {
			this.detach(piece);
			this.places[piece.owner].stock.push(piece);
		}
	}

	public dealCard({ stock }: Place, to: Piece[]): Piece | null {
		const piece = stock.pop() ?? null;
		if (piece != null) to.push(piece);
		return piece;
	}

	public reveal(place: Place, id: Card | null): void {
		const piece = uppermost(place.nerts);
		if (piece == null) return;
		expose(piece);
		if (id != null) identify(piece, id);
	}

	public turn(place: Place): Piece[] {
		const pieces = place.stock.splice(-TURN).reverse();
		for (const piece of pieces) expose(piece);
		place.waste.push(...pieces);
		place.shown = pieces.length;
		this.settle(pieces, LAYERS.turning);
		return pieces;
	}

	public recycle(place: Place): void {
		place.stock = place.waste.reverse();
		place.waste = [];
		place.shown = 0;
		for (const piece of place.stock) hide(piece);
		this.settle(place.stock, LAYERS.turning);
	}

	public takeBackTurn(place: Place, pieces: Piece[]): void {
		place.waste = place.waste.filter(piece => !pieces.includes(piece));
		place.stock.push(...pieces.toReversed());
		for (const piece of pieces) hide(piece);
	}

	public takeBackRecycling(place: Place): void {
		place.waste = place.stock.reverse();
		place.stock = [];
	}

	public shuffle(): void {
		const turned = this.places.flatMap(place => place.waste);
		this.unclaim(turned);
		for (const place of this.places) {
			place.stock = reshuffle(place.stock, place.waste);
			place.waste = [];
			place.shown = 0;
		}
		for (const piece of turned) hide(piece);
		this.settle(turned, LAYERS.turning);
	}

	public clearRiver(): void {
		const pieces = this.river.flat();
		for (const piece of pieces) hide(piece);
		this.stow(pieces);
		this.settle();
	}

	public clearStuck(): void {
		for (const place of this.places) place.stuck = false;
	}
}

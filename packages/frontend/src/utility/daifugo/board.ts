/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { deckSize } from 'misskey-games/daifugo/index.js';
import { HELD_LIFT, Layout } from './layout.js';
import { RESTING, createPiece, hide, identify } from './piece.js';
import type { Card } from 'misskey-games/daifugo/index.js';
import type { Point } from 'misskey-games';
import type { Piece } from './piece.js';
import type { Rates } from '@/utility/tabletop/motion.js';
import type { Pose } from '@/utility/tabletop/piece.js';
import type { Spot } from '@/utility/tabletop/shapes.js';
import type { Sound } from '@/utility/tabletop/speaker.js';
import { UNIT } from '@/utility/tabletop/card-design.js';
import { chooseRates } from '@/utility/tabletop/motion.js';
import { LAYERS, POSE_KEYS, flat, rest } from '@/utility/tabletop/piece.js';

export type Setting = { hands: (Card | null)[][]; field: Card[][]; blind: number };

const { PI, abs, max } = Math;

export const SUBSTEP = 1 / 240;
const HOVER = 24 * UNIT;
const TOUCHED = 0.5;

export class Board {
	public layout: Layout;
	public now = 0;
	public readonly rates: Rates;
	public hands: Piece[][];
	public field: Piece[][] = [];
	public blind: Piece[] = [];
	public discards: Piece[];
	public readonly pieces: readonly Piece[];
	public readonly pulled = new Set<Card>();
	public touched: Card | null = null;
	private sounds: Sound[] = [];

	constructor(public readonly size: number, public readonly viewer: number | null, public readonly calm: boolean) {
		this.layout = new Layout(size, viewer, null);
		this.rates = chooseRates(calm);
		this.hands = Array.from({ length: size }, () => []);
		this.pieces = Array.from({ length: deckSize(size) }, createPiece);
		this.discards = [...this.pieces];
	}

	public get moving(): boolean {
		return this.pieces.some(piece => piece.live);
	}

	public get own(): Piece[] {
		return this.viewer != null ? this.hands[this.viewer] : [];
	}

	public get held(): Piece[] {
		return this.own.filter(({ placement }) => placement.type === 'resting');
	}

	public pick(cards: Card[]): void {
		this.pulled.clear();
		for (const card of cards) this.pulled.add(card);
		this.settle();
	}

	public emit(sound: Sound): void {
		this.sounds.push(sound);
	}

	public takeSounds(): Sound[] {
		return this.sounds.splice(0);
	}

	public resize(width: number, height: number): void {
		this.layout = new Layout(this.size, this.viewer, { width, height });
		for (const [piece, goal] of this.goals()) rest(piece, goal);
	}

	public arrange(setting: Setting): void {
		const places = [this.blind, ...this.hands, ...this.field];
		const homes = new Map(places.flatMap((pieces, place) => pieces.map(piece => [piece, place] as const)));
		const free = new Set([...this.hands.flatMap(pieces => pieces.toReversed()), ...this.field.flat(), ...this.discards.toReversed(), ...this.blind]);
		const known = new Map([...free].flatMap(piece => piece.id != null ? [[piece.id, piece] as const] : []));
		const wanted = [Array.from({ length: setting.blind }, () => null), ...setting.hands, ...setting.field];
		const found = wanted.map(ids => ids.map(id => {
			const piece = id != null ? known.get(id) ?? null : null;
			if (piece != null) free.delete(piece);
			return piece;
		}));
		for (const [place, ids] of wanted.entries()) {
			const kept = (places.at(place) ?? []).filter(piece => free.has(piece));
			for (const [index, id] of ids.entries()) {
				if (id != null || place > this.size) continue;
				const piece = kept.shift();
				if (piece == null) break;
				free.delete(piece);
				found[place][index] = piece;
			}
		}
		const spare = [...free];
		const [blind, ...rests] = found.map((pieces, place) => pieces.flatMap((present, index) => {
			const piece = present ?? spare.shift();
			if (piece == null) return [];
			const id = wanted[place][index];
			free.delete(piece);
			if (id == null) hide(piece);
			else if (piece.id !== id) identify(piece, id);
			return [piece];
		}));
		const cleared = [...free].filter(piece => !this.discards.includes(piece));
		for (const piece of free) hide(piece);
		this.blind = blind;
		this.hands = rests.slice(0, this.size);
		this.field = rests.slice(this.size);
		this.discards = [...this.discards.filter(piece => free.has(piece)), ...cleared];
		const settled = new Map([this.blind, ...this.hands, ...this.field].flatMap((pieces, place) => pieces.map(piece => [piece, place] as const)));
		const moved = this.pieces.filter(piece => homes.get(piece) !== settled.get(piece));
		for (const piece of moved) piece.placement = RESTING;
		this.settle(moved);
	}

	private goals(): Map<Piece, Pose> {
		const { layout, held } = this;
		const goals = new Map<Piece, Pose>();
		const put = (piece: Piece, at: Spot, lift = 0) => goals.set(piece, { ...flat(at.x, at.y, at.angle), lift, phi: piece.up ? 0 : PI });
		for (const [index, piece] of this.blind.entries()) put(piece, layout.blind(index));
		for (const piece of this.discards) put(piece, layout.discards);
		for (const [player, pieces] of this.hands.entries()) {
			if (player !== this.viewer) for (const [index, piece] of pieces.entries()) put(piece, layout.held(player, pieces.length, index));
		}
		for (const [set, pieces] of this.field.entries()) {
			for (const [index, piece] of pieces.entries()) put(piece, layout.played(pieces.length, index, set === this.field.length - 1));
		}
		const fan = layout.fan(held.length);
		for (const [index, piece] of held.entries()) put(piece, layout.own(fan, index, this.pull(piece)), HELD_LIFT);
		for (const piece of this.own) if (piece.placement.type === 'claimed') put(piece, piece.placement.spot(), HOVER);
		return goals;
	}

	private pull({ id }: Piece): number {
		if (id != null && id === this.touched) return TOUCHED;
		return id != null && this.pulled.has(id) ? 1 : 0;
	}

	public settle(moved: Iterable<Piece> = []): void {
		if (!this.layout.sized) return;
		const flying = new Set(moved);
		for (const [piece, goal] of this.goals()) {
			const changed = POSE_KEYS.some(key => abs(piece.goal[key] - goal[key]) > 1e-6);
			piece.goal = goal;
			if (!changed && !flying.has(piece)) continue;
			piece.layer = max(flying.has(piece) ? LAYERS.flying : LAYERS.settled, piece.live ? piece.layer : LAYERS.settled);
			piece.swaying = flying.has(piece) || piece.live && piece.swaying;
			piece.live = true;
		}
	}

	public heldAt(at: Point): Piece | null {
		const { layout, held } = this;
		const fan = layout.fan(held.length);
		return held.findLast((piece, index) => layout.onHeld(layout.own(fan, index, piece.id != null && this.pulled.has(piece.id) ? 1 : 0), at)) ?? null;
	}

	public touch(card: Card | null): void {
		if (this.touched === card) return;
		this.touched = card;
		this.settle();
	}

	public claim(cards: Card[], spot: (index: number) => Spot): void {
		const claimed = this.own.filter(({ id }) => id != null && cards.includes(id));
		for (const piece of claimed) piece.placement = { type: 'claimed', spot: () => spot(cards.indexOf(piece.id!)) };
		this.settle(claimed);
	}

	public unclaim(): void {
		this.putBack(this.own.filter(({ placement }) => placement.type === 'claimed'));
	}

	public putBack(pieces: Piece[]): void {
		for (const piece of pieces) piece.placement = RESTING;
		this.settle(pieces);
	}
}

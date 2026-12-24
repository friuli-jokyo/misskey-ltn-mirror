/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { RESTING, uppermost } from './piece.js';
import type { Hand, Point, Seat } from 'misskey-games';
import type { Card } from 'misskey-games/nerts/index.js';
import type { Board } from './board.js';
import type { Piece } from './piece.js';
import { movePiece } from '@/utility/tabletop/movement.js';
import { LAYERS } from '@/utility/tabletop/piece.js';
import { Trace } from '@/utility/tabletop/trace.js';

type Carry = { card: Card; lead: Piece; reach: Point };
export type HandTrack = { connection: string; time: number; present: boolean; trace: Trace | null; carry: Carry | null; dropped: { input: number; pieces: Piece[] }[] };

export class Hands {
	private readonly tracks = new Map<number, HandTrack>();
	private readonly answered = new Map<string, number>();

	constructor(private readonly board: Board) {}

	public track(player: number): HandTrack | null {
		return this.tracks.get(player) ?? null;
	}

	public isOutdated(player: number, connection: string, time: number): boolean {
		const track = this.track(player);
		return track?.connection === connection && time <= track.time;
	}

	public receive(player: number, connection: string, hand: Hand, movable: boolean): boolean {
		const { layout } = this.board;
		let track = this.track(player);
		if (track == null || track.connection !== connection) {
			this.lose(player);
			track = { connection, time: hand.time, present: false, trace: null, carry: null, dropped: [] };
			this.tracks.set(player, track);
		}
		const before = track.present ? track.trace?.at : null;
		const carried = track.carry;
		const at = hand.at != null ? layout.turn(hand.at) : null;
		if (at != null) {
			if (before == null || track.trace == null) track.trace = new Trace(at, this.board.now);
			else track.trace.move(at, this.board.now, (hand.time - track.time) / 1000);
		}
		track.present = at != null;
		track.time = hand.time;
		const answered = this.lastAnswered(track);
		const held = hand.inputs > answered && movable ? hand.card : null;
		if (track.carry != null && track.carry.card !== held) this.release(player, track, hand.inputs - 1 > answered ? hand.inputs - 1 : null);
		if (track.carry == null && held != null) this.take(player, track, held, layout.turnReach(hand.reach));
		return carried !== track.carry || before?.x !== at?.x || before?.y !== at?.y;
	}

	public answer(connection: string, input: number): void {
		this.answered.set(connection, input);
	}

	public putBackAnswered(): void {
		for (const track of this.tracks.values()) this.putBack(track, this.lastAnswered(track));
	}

	public loseAbsent(seats: (Seat | null)[]): void {
		for (const [player, track] of this.tracks) {
			const seat = seats[player];
			if (seat?.connection !== track.connection || !seat.connected) this.lose(player);
		}
	}

	public lose(player: number): void {
		const track = this.track(player);
		if (track == null) return;
		this.tracks.delete(player);
		this.release(player, track, null);
		this.putBack(track, Infinity);
	}

	public loosen(): void {
		for (const [player, track] of this.tracks) {
			this.open(player, track);
			track.dropped = [];
		}
	}

	public giveUp(player: number, cards: Card[]): void {
		const track = this.track(player);
		if (track?.carry != null && cards.includes(track.carry.card)) this.open(player, track);
	}

	public advance(time: number): void {
		const { layout, now } = this.board;
		const { w } = layout;
		for (const [player, { trace, carry }] of this.tracks) {
			if (trace == null || carry == null) continue;
			const { lead, reach } = carry;
			const speed = trace.velocity(now);
			const corner = layout.cardCorner(layout.toPixels({ x: trace.at.x + reach.x, y: trace.at.y + reach.y }));
			for (const piece of this.held(player)) {
				movePiece(this.board, piece, time, { guide: {
					x: { x: corner.x + piece.goal.x - lead.goal.x, v: speed.x * w, a: 0 },
					y: { x: corner.y + piece.goal.y - lead.goal.y, v: speed.y * w, a: 0 },
					angle: layout.stock(player).angle,
				} });
			}
		}
	}

	private lastAnswered({ connection }: HandTrack): number {
		return this.answered.get(connection) ?? -1;
	}

	private take(player: number, track: HandTrack, card: Card, reach: Point): void {
		const { places } = this.board;
		const { nerts, waste, columns } = places[player];
		const column = columns.find(pieces => pieces.some(piece => piece.id === card));
		const single = [uppermost(nerts), uppermost(waste)].find(piece => piece?.id === card);
		const pieces = column != null ? column.slice(column.findIndex(piece => piece.id === card)) : single != null ? [single] : [];
		if (pieces.length === 0) return;
		track.carry = { card, lead: pieces[0], reach };
		for (const piece of pieces) {
			piece.placement = { type: 'held', player };
			piece.live = true;
			piece.layer = LAYERS.flying;
			piece.swaying = true;
		}
	}

	private held(player: number): Piece[] {
		return this.board.pieces().filter(({ placement }) => placement.type === 'held' && placement.player === player);
	}

	private open(player: number, track: HandTrack): Piece[] {
		if (track.carry == null) return [];
		const pieces = this.held(player);
		track.carry = null;
		for (const piece of pieces) piece.placement = RESTING;
		return pieces;
	}

	private release(player: number, track: HandTrack, input: number | null): void {
		const pieces = this.open(player, track);
		if (input != null) {
			for (const piece of pieces) piece.placement = { type: 'released', at: { x: piece.motion.x.x, y: piece.motion.y.x, lift: this.board.hover } };
			track.dropped.push({ input, pieces });
		}
		this.board.settle(pieces);
	}

	private putBack(track: HandTrack, answered: number): void {
		for (const { input, pieces } of track.dropped) {
			if (input > answered) continue;
			this.board.lower(pieces);
			this.board.settle(pieces);
		}
		track.dropped = track.dropped.filter(({ input }) => input > answered);
	}
}

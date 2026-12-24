/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { COLUMNS } from 'misskey-games/nerts/index.js';
import { HOP_TIME, SUBSTEP } from './board.js';
import { HOVER, RESTING, uppermost } from './piece.js';
import type { InputMessage } from 'misskey-games/nerts/index.js';
import type { Board, Place } from './board.js';
import type { Piece, Placement } from './piece.js';
import { UNIT } from '@/utility/tabletop/card-design.js';

export type Prediction = { message: InputMessage; pieces: Piece[] };

const KNOCK = 40 * UNIT;
const KNOCK_TURN = 16 * UNIT;

export class Predictions {
	private readonly pending = new Map<number, Prediction>();

	constructor(private readonly board: Board, private readonly player: number | null, private readonly send: (message: InputMessage) => number | null) {}

	public get waiting(): boolean {
		return this.pending.size > 0;
	}

	public ask(message: InputMessage, pieces: Piece[] = []): boolean {
		const input = this.send(message);
		if (input != null) this.pending.set(input, { message, pieces });
		return input != null;
	}

	private turnPieces(place: Place): Piece[] {
		if (place.stock.length > 0) return this.board.turn(place);
		this.board.recycle(place);
		return [];
	}

	public turn(place: Place): void {
		this.ask({ type: 'turn' }, this.turnPieces(place));
	}

	private takeBackTurn(place: Place, { pieces }: Prediction): void {
		if (pieces.length > 0) this.board.takeBackTurn(place, pieces);
		else this.board.takeBackRecycling(place);
	}

	public shuffle(): void {
		const { board, player } = this;
		const place = player != null ? board.places[player] : null;
		const turns = [...this.pending.values()].filter(({ message }) => message.type === 'turn');
		if (place != null) for (const turn of turns.toReversed()) this.takeBackTurn(place, turn);
		board.shuffle();
		if (place != null) for (const turn of turns) turn.pieces = this.turnPieces(place);
	}

	public toggleStuck(place: Place): void {
		place.stuck = !place.stuck;
		this.ask({ type: 'stuck', declared: place.stuck });
	}

	public take(input: number): Prediction | null {
		const prediction = this.pending.get(input) ?? null;
		this.pending.delete(input);
		return prediction;
	}

	public clear(): void {
		this.pending.clear();
	}

	public withdrawUntil(last: number, stuck: boolean): void {
		for (const [input, prediction] of this.pending) {
			if (input > last) continue;
			this.pending.delete(input);
			this.withdraw(prediction, stuck);
		}
	}

	public withdraw({ message, pieces }: Prediction, stuck: boolean): void {
		if (message.type === 'stuck' && this.player != null) this.board.places[this.player].stuck = stuck;
		if (message.type === 'center') for (const piece of pieces) this.refuse(piece, message.pile);
	}

	private refuse(piece: Piece, pile: number): void {
		if (piece.claim !== pile) return;
		if (piece.placement.type !== 'claimed') {
			piece.claim = null;
			return;
		}
		const { board } = this;
		const { layout } = board;
		const { w } = layout;
		const winner = uppermost(board.river[pile]);
		const landed = winner == null || !winner.live || Math.abs(winner.pose.x - winner.goal.x) < w / 4 && Math.abs(winner.pose.y - winner.goal.y) < w / 4;
		if (!landed) {
			board.after(SUBSTEP, () => this.refuse(piece, pile));
			return;
		}
		piece.claim = null;
		const release = () => {
			piece.placement = RESTING;
			board.settle([piece]);
		};
		if (board.calm || winner == null || winner.owner === piece.owner) {
			release();
			return;
		}
		const side = piece.goal.x < layout.column(piece.owner, COLUMNS / 2).x ? -1 : 1;
		const knocked: Placement = { type: 'knocked', at: { x: piece.goal.x + side * KNOCK * w, y: piece.goal.y + layout.facing(piece.owner) * KNOCK * w, lift: 2 * HOVER, angle: piece.goal.angle + side * KNOCK_TURN } };
		piece.placement = knocked;
		board.settle([piece]);
		board.after(HOP_TIME, () => { if (piece.placement === knocked) release(); });
	}
}

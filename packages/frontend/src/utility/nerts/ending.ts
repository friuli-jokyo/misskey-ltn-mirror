/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PENALTY } from 'misskey-games/nerts/index.js';
import { HOP_TIME } from './board.js';
import { HOVER, RESTING, hide } from './piece.js';
import type { Board, Sent } from './board.js';
import type { Piece } from './piece.js';
import type { Motion } from '@/utility/tabletop/motion.js';
import { ASPECT } from '@/utility/tabletop/card-design.js';
import { COARSE, MOVE, approach, flow, still } from '@/utility/tabletop/motion.js';

export type Score = { by: number | null; players: { points: number; paid: number; owed: number }[] };
type Front = { caller: number; radius: Motion; reached: Set<Motion> };
type Lane = { sent: Sent | null; flying: Piece[]; due: number };
type Phase =
	| { type: 'called'; front: Front | null }
	| { type: 'counting'; lanes: Lane[] }
	| { type: 'closed' }
	| { type: 'ranking'; winners: number[]; started: number; risen: Motion[] };

const { max, hypot } = Math;

export class Ending {
	private phase: Phase;
	public acknowledged = false;

	constructor(private readonly board: Board, private readonly player: number | null, public readonly score: Score | null) {
		const caller = score?.by;
		this.phase = { type: 'called', front: caller != null && !board.calm ? { caller, radius: still(0), reached: new Set() } : null };
	}

	public get standings(): { winners: number[]; risen: Motion[] } | null {
		return this.phase.type === 'ranking' ? this.phase : null;
	}

	public get closed(): boolean {
		return this.phase.type === 'closed';
	}

	public get ranked(): boolean {
		return this.phase.type === 'ranking' && this.phase.risen.every(({ x }) => x === 1);
	}

	public isUnfolding(counted: boolean): boolean {
		switch (this.phase.type) {
			case 'called': return counted || !this.board.sealed;
			case 'counting': return true;
			case 'closed': return false;
			case 'ranking': return !this.ranked;
		}
	}

	public isLocked(lock: Motion): boolean {
		return this.phase.type !== 'called' || this.phase.front == null || this.phase.front.reached.has(lock);
	}

	public begin(winners: number[] | null): void {
		const { layout } = this.board;
		if (!layout.sized) this.close(winners);
		else if (this.score?.by != null) this.board.emit({ kind: 'call', at: layout.middleInCards(layout.nerts(this.score.by)) });
	}

	public rank(winners: number[] | null): void {
		if (this.phase.type !== 'closed' || winners == null) return;
		this.board.clearRiver();
		this.phase = { type: 'ranking', winners, started: 0, risen: this.board.places.map(() => still(0)) };
	}

	public spread(time: number): void {
		if (this.phase.type !== 'called' || this.phase.front == null) return;
		const { board } = this;
		const { w } = board.layout;
		const { caller, radius, reached } = this.phase.front;
		const origin = board.layout.nerts(caller);
		const ahead = board.spots().flatMap(({ pieces, x, y, lock }) => lock != null && !reached.has(lock) ? [{ pieces, lock, distance: hypot(x - origin.x, y - origin.y) / w, x: x - origin.x, y: y - origin.y }] : []);
		flow(radius, max(radius.x, ...ahead.map(({ distance }) => distance)) + 1, MOVE, time);
		for (const { pieces, lock, distance, x, y } of ahead) {
			if (distance > radius.x) continue;
			reached.add(lock);
			board.hop([...pieces], { x: x / max(distance * w, 1), y: y / max(distance * w, 1) });
		}
	}

	public advance(time: number, counted: boolean, winners: number[] | null): void {
		if (this.phase.type === 'called' && counted && this.board.sealed) {
			if (this.board.calm) this.close(winners);
			else this.phase = { type: 'counting', lanes: this.board.places.map(() => ({ sent: null, flying: [], due: 0 })) };
		}
		if (this.phase.type === 'counting' && this.count(this.phase.lanes)) this.close(winners);
		if (this.phase.type === 'ranking') this.climb(this.phase, time);
	}

	private close(winners: number[] | null): void {
		for (const player of this.score?.players ?? []) player.paid = player.points;
		this.phase = { type: 'closed' };
		this.rank(winners);
	}

	private count(lanes: Lane[]): boolean {
		const { board } = this;
		const { layout, river, places } = board;
		const { w } = layout;
		let done = true;
		for (const [player, lane] of lanes.entries()) {
			const place = places[player];
			const account = this.score?.players[player] ?? null;
			const at = layout.chair(player);
			const y = at.y + w * (1 - ASPECT) / 2;
			lane.flying = lane.flying.filter(piece => {
				if (piece.placement.type === 'paying' && hypot(piece.pose.x - at.x, piece.pose.y - y) > w / 2) return true;
				if (account != null) account.paid++;
				piece.placement = RESTING;
				hide(piece);
				board.settle([piece]);
				return false;
			});
			if (board.isLeaving(lane.sent)) {
				done = false;
			} else {
				const next = board.nearestPile(player, at.x)?.at(-1);
				if (next != null) {
					next.placement = { type: 'paying', at: { x: at.x, y, lift: HOVER, angle: layout.stock(player).angle } };
					board.stow([next]);
					lane.flying.push(next);
					lane.sent = board.launch(next);
					board.settle([next]);
				} else if (account != null && account.owed > 0 && lane.flying.length === 0 && board.now >= lane.due && !river.flat().some(piece => piece.owner === player)) {
					account.owed--;
					account.paid -= PENALTY;
					lane.due = board.now + HOP_TIME;
					board.hop([...place.nerts], { x: 0, y: layout.facing(player) });
				}
			}
			if (lane.flying.length > 0 || account != null && account.owed > 0 || board.now < lane.due) done = false;
		}
		return done && river.every(pieces => pieces.length === 0);
	}

	private climb(phase: Extract<Phase, { type: 'ranking' }>, time: number): void {
		const { board, player } = this;
		const { started, risen, winners } = phase;
		const ready = started > 0 ? risen[started - 1].x === 1 : board.places.every(place => !place.stock.some(piece => piece.live));
		if (ready && started < board.size) {
			phase.started++;
			if (phase.started === board.size && player != null) board.emit({ kind: winners.includes(player) ? 'win' : 'lose', at: board.layout.middleInCards(board.layout.riverMiddle) });
		}
		for (const state of risen.slice(0, phase.started)) approach(state, 1, board.rates.move, time, COARSE);
	}
}

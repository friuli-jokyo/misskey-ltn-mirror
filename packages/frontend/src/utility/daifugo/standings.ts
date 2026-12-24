/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { ranking } from 'misskey-games';
import type { Board } from './board.js';
import type { Motion } from '@/utility/tabletop/motion.js';
import { COARSE, approach, still } from '@/utility/tabletop/motion.js';

type Standing = { player: number; place: number; total: number };
export type Ranking = { standings: Standing[]; winners: number[] | null };

export const roundRanking = (order: number[], totals: number[]): Ranking => ({ standings: order.map((player, index) => ({ player, place: index + 1, total: totals[player] })), winners: null });

export const finalRanking = (totals: number[], winners: number[]): Ranking => ({ standings: ranking(totals, winners).map(standing => ({ ...standing, total: totals[standing.player] })), winners });

export class Standings {
	private started = 0;
	private readonly risen: Motion[];
	public shown: Ranking | null = null;

	constructor(private readonly board: Board) {
		this.risen = Array.from({ length: board.size }, () => still(0));
	}

	public height(index: number): number {
		return this.risen[index].x;
	}

	public get moving(): boolean {
		return this.risen.some(({ v }) => v !== 0);
	}

	public isComplete(wanted: Ranking | null): boolean {
		return wanted != null && this.shown === wanted && this.risen.every(({ x }) => x === 1);
	}

	public advance(wanted: Ranking | null, time: number): void {
		const { board, risen } = this;
		if (this.shown !== wanted) {
			if (risen.every(({ x }) => x === 0)) {
				this.shown = wanted;
				this.started = 0;
			} else {
				for (const state of risen) approach(state, 0, board.rates.move, time, COARSE);
			}
			return;
		}
		if (wanted == null) return;
		if (this.started < board.size && (this.started === 0 || risen[board.size - this.started].x === 1)) {
			this.started++;
			if (this.started === board.size && wanted.winners != null && board.viewer != null) {
				board.emit({ kind: wanted.winners.includes(board.viewer) ? 'win' : 'lose', at: board.layout.middleInCards(board.layout.standing(0)) });
			}
		}
		for (const state of risen.slice(board.size - this.started)) approach(state, 1, board.rates.move, time, COARSE);
	}
}

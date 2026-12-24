/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { fitsCenter } from 'misskey-games/nerts/index.js';
import type { Hand, Point } from 'misskey-games';
import type { Input, RunningStage } from 'misskey-games/nerts/index.js';
import type { LocalMatch } from './local-match.js';
import type { Table } from './table.js';
import { OPPONENT } from './local-match.js';
import type { Motion } from '@/utility/tabletop/motion.js';
import { MOVE, flow, still } from '@/utility/tabletop/motion.js';

const REACH = MOVE / 3;
const NEAR = 1 / 64;

type CenterInput = Extract<Input, { type: 'center' }>;
type OpponentStep = { type: 'resting' | 'waiting' } | { type: 'reaching'; hand: Hand } | { type: 'playing'; input: CenterInput };

export function opponentInput({ type, game: { players, center } }: RunningStage): CenterInput | null {
	const card = players[OPPONENT.player].top;
	if (type !== 'playing' || card == null) return null;
	const pile = center.findIndex(cards => cards.length > 0 && fitsCenter(card, cards.at(-1)!));
	return pile >= 0 ? { type: 'center', card, pile, onto: center[pile].at(-1)! } : null;
}

export class Opponent {
	private time = 0;
	private reaching: { x: Motion; y: Motion; carrying: boolean } | null = null;

	public step({ stage, replies }: Pick<LocalMatch, 'stage' | 'replies'>, { layout, moving }: Pick<Table, 'layout' | 'moving'>, elapsed: number): OpponentStep {
		const input = opponentInput(stage);
		if (input == null) {
			this.reaching = null;
			return { type: 'resting' };
		}
		const middle = (corner: Point) => layout.toBoard(layout.cardMiddle(corner));
		if (this.reaching == null) {
			if (moving) return { type: 'waiting' };
			const { x, y } = middle(layout.stock(OPPONENT.player));
			this.reaching = { x: still(x), y: still(y), carrying: false };
		}
		const { x, y, carrying } = this.reaching;
		const goal = middle(carrying ? layout.pile(input.pile) : layout.nerts(OPPONENT.player));
		flow(x, goal.x, REACH, elapsed);
		flow(y, goal.y, REACH, elapsed);
		if (Math.hypot(x.x - goal.x, y.x - goal.y) < NEAR) {
			if (carrying) {
				this.reaching = null;
				return { type: 'playing', input };
			}
			this.reaching.carrying = true;
		}
		this.time += elapsed;
		return {
			type: 'reaching',
			hand: { time: this.time, inputs: replies, at: { x: x.x, y: y.x }, card: this.reaching.carrying ? input.card : null, reach: { x: 0, y: 0 }, ping: NaN, jitter: NaN, loss: NaN },
		};
	}
}

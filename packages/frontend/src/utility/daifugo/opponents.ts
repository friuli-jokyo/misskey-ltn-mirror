/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { LocalMatch, Turn } from './local-match.js';
import type { Hand } from 'misskey-games';
import type { Motion } from '@/utility/tabletop/motion.js';
import { OPPONENTS } from './local-match.js';
import { MOVE, flow, still } from '@/utility/tabletop/motion.js';

const REACH = MOVE / 3;
const NEAR = 1 / 64;

export class Opponents {
	private time = 0;
	private reaching: { turn: Turn; way: Motion } | null = null;

	public advance(match: Pick<LocalMatch, 'turn' | 'reply'>, elapsed: number, show: (connection: string, hand: Hand | null) => void): boolean {
		const { turn } = match;
		if (turn == null || this.reaching != null && this.reaching.turn.player !== turn.player) this.withdraw(show);
		if (turn == null) return false;
		this.reaching ??= { turn, way: still(0) };
		const { way } = this.reaching;
		flow(way, 1, REACH, elapsed);
		this.time += elapsed;
		if (1 - way.x < NEAR) {
			this.withdraw(show);
			match.reply();
			return true;
		}
		show(this.connection(turn), { time: this.time, inputs: 0, at: { x: 0, y: way.x }, card: null, reach: { x: 0, y: 0 }, ping: NaN, jitter: NaN, loss: NaN });
		return true;
	}

	private connection({ player }: Turn): string {
		return OPPONENTS.find(opponent => opponent.player === player)!.connection;
	}

	private withdraw(show: (connection: string, hand: null) => void): void {
		if (this.reaching != null) show(this.connection(this.reaching.turn), null);
		this.reaching = null;
	}
}

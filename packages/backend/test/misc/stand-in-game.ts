/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { vi } from 'vitest';
import type { MatchResult, MatchSeat, Outcome, Readiness, StartedStage } from 'misskey-games';
import type { Game, Match } from '@/games/Game.js';
import type { GameName } from '@/games/names.js';

export class StandInMatch implements Match {
	public stage: StartedStage = { type: 'running', round: 1, game: 'view' };
	public readiness: Readiness = 'chosen';
	public limit: number | null = null;
	public hands: unknown[] = [];
	public outcome: Outcome = { events: [], stageChanged: false };
	public waitingFor: number[] = [];
	public onAdvance: () => boolean = () => false;
	public readonly result: MatchResult;
	public readonly setPresence = vi.fn(() => this.outcome);
	public readonly expire = vi.fn(() => this.outcome);
	public readonly advance = vi.fn(() => this.onAdvance());

	constructor(seats: MatchSeat[]) {
		this.result = { players: seats.map(({ user }) => ({ user, total: 0 })), winners: [1] };
	}

	public view(): StartedStage {
		return this.stage;
	}

	public hand(player: number): unknown {
		return this.hands[player] ?? null;
	}

	public input(player: number): { accepted: true } & Outcome | { accepted: false; reason: string } {
		return player === 0 ? { accepted: true, ...this.outcome } : { accepted: false, reason: 'later' };
	}

	public unfinished(): number[] {
		return this.waitingFor;
	}

	public finish(): void {
		this.stage = { ...this.stage, type: 'finished', winners: this.result.winners };
	}

	public surrender(): void {
		this.finish();
	}
}

export function openStandIn() {
	const matches: StandInMatch[] = [];
	const game: Game = {
		name: 'stand-in' as string as GameName,
		sizes: [3, 5],
		designs: { colors: 4, patterns: 2 },
		decodeInput: ({ type }) => type === 'play' ? { type } : null,
		start: seats => {
			const match = new StandInMatch(seats);
			matches.push(match);
			return match;
		},
	};
	return { game, matches };
}

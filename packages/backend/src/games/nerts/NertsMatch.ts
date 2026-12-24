/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { isWaiting, leaders, stageWinners } from 'misskey-games';
import { Game, awaitedPlayers, endRound, isDone, shuffledDeals, tallyRound, viewStage } from 'misskey-games/nerts/index.js';
import type { GatheringStage, MatchResult, MatchSeat, Outcome, Readiness, Seat } from 'misskey-games';
import type { Event, Input, MatchStage, Presence, Rejection, RunningStage } from 'misskey-games/nerts/index.js';
import type { Match } from '../Game.js';

type Stage = Exclude<MatchStage<Game>, GatheringStage>;

const presence = ({ connected, away }: Pick<Seat, 'connected' | 'away'>): Presence => away ? 'away' : connected ? 'present' : 'disconnected';

function isEveryoneReady(seats: (MatchSeat | null)[], decided: boolean): boolean {
	return seats.some(seat => seat != null && presence(seat) === 'present')
		&& awaitedPlayers(seats.map(seat => seat != null ? { ...seat, done: seat.ready } : null), decided).length === 0;
}

export class NertsMatch implements Match {
	public readonly limit = null;
	private current: Stage;
	private readonly entrants: string[];

	constructor(seats: MatchSeat[], private readonly random: (below: number) => number) {
		this.entrants = seats.map(({ user }) => user);
		this.current = this.deal(1, seats.map(() => 0), seats);
	}

	public get stage(): Stage {
		return this.current;
	}

	public get result(): MatchResult {
		const { totals } = this.current.game;
		return { players: this.entrants.map((user, player) => ({ user, total: totals[player] })), winners: stageWinners(this.current) ?? [] };
	}

	public get readiness(): Readiness {
		switch (this.current.type) {
			case 'playing': return 'ignored';
			case 'tallied': return 'automatic';
			case 'arranging':
			case 'finished': return 'chosen';
		}
	}

	public view(): Exclude<MatchStage, GatheringStage> {
		return viewStage(this.current);
	}

	public hand(): null {
		return null;
	}

	public setPresence(player: number, seat: Pick<Seat, 'connected' | 'away'>): Outcome {
		return this.settle(this.current.game.setPresence(player, presence(seat)));
	}

	public input(player: number, input: Input): { accepted: true } & Outcome | { accepted: false; reason: Rejection } {
		const result = this.current.game.input(player, input);
		return result.accepted ? { accepted: true, ...this.settle(result.events) } : result;
	}

	public expire(): Outcome {
		return { events: [], stageChanged: false };
	}

	public unfinished(seats: (MatchSeat | null)[]): number[] {
		const stage = this.view();
		if (isWaiting(stage)) return [];
		return seats.flatMap((seat, player) => isDone(stage, player, seat) ? [] : [player]);
	}

	public advance(seats: (MatchSeat | null)[]): boolean {
		const { current } = this;
		switch (current.type) {
			case 'finished':
			case 'playing': return false;
			case 'arranging': {
				if (!isEveryoneReady(seats, current.winners != null)) return false;
				if (current.winners != null) this.finish(current, current.winners);
				else this.current = tallyRound(current);
				return true;
			}
			case 'tallied': {
				if (!isEveryoneReady(seats, false)) return false;
				this.current = this.deal(current.round + 1, current.game.totals, seats);
				return true;
			}
		}
	}

	public surrender(player: number): void {
		const { current } = this;
		if (isWaiting(current)) return;
		const { totals } = current.game;
		this.finish(current, leaders(totals, [...totals.keys()].filter(other => other !== player)));
	}

	private settle(events: Event[]): Outcome {
		if (this.current.type !== 'playing' || !events.some(event => event.type === 'ended')) return { events, stageChanged: false };
		this.current = endRound(this.current, this.current.game.totals);
		return { events, stageChanged: true };
	}

	private deal(round: number, totals: number[], seats: (MatchSeat | null)[]): Stage {
		const game = new Game(shuffledDeals(totals, this.random));
		for (const [player, seat] of seats.entries()) if (seat != null) game.setPresence(player, presence(seat));
		return { type: 'playing', round, game };
	}

	private finish({ round, game }: RunningStage<Game>, winners: number[]): void {
		this.current = { type: 'finished', round, game, winners };
	}
}

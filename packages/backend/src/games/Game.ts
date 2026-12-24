/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Designs, GameInput, InputFields, MatchResult, MatchSeat, Outcome, Readiness, Seat, StartedStage } from 'misskey-games';
import type { GameName } from './names.js';

export interface Match {
	readonly stage: StartedStage;
	readonly result: MatchResult;
	readonly readiness: Readiness;
	readonly limit: number | null;
	view(): StartedStage;
	hand(player: number): unknown;
	setPresence(player: number, seat: Pick<Seat, 'connected' | 'away'>): Outcome;
	input(player: number, input: GameInput): { accepted: true } & Outcome | { accepted: false; reason: string };
	expire(): Outcome;
	unfinished(seats: (MatchSeat | null)[]): number[];
	advance(seats: (MatchSeat | null)[]): boolean;
	surrender(player: number): void;
}

export interface Game {
	readonly name: GameName;
	readonly sizes: readonly number[];
	readonly designs: Designs;
	decodeInput(this: void, fields: InputFields): GameInput | null;
	start(this: void, seats: MatchSeat[], random: (below: number) => number): Match;
}

export type Games = { readonly [Name in GameName]: Game & { readonly name: Name } };

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Seat } from './protocol.js';

export type Round<View = unknown> = { round: number; game: View };

export type GatheringStage = { type: 'gathering' };
export type FinishedStage<View = unknown> = { type: 'finished'; winners: number[] } & Round<View>;
export type StartedStage<View = unknown> = { type: string; winners?: number[] | null } & Round<View>;

export type MatchSeat = Pick<Seat, 'user' | 'connected' | 'away' | 'ready'>;
export type Readiness = 'ignored' | 'automatic' | 'chosen';
export type Outcome<Event = unknown> = { events: Event[]; stageChanged: boolean };

type Staged = { type: string; winners?: number[] | null };
type Waiting = { type: 'gathering' | 'finished' };

export const isWaiting = <Stage extends Staged>(stage: Stage): stage is Extract<Stage, Waiting> => stage.type === 'gathering' || stage.type === 'finished';
export const stageWinners = (stage: Staged): number[] | null => stage.winners ?? null;
export const isUndecided = <Stage extends Staged>(stage: Stage): stage is Exclude<Stage, Waiting> & { winners?: null } => !isWaiting(stage) && stageWinners(stage) == null;
export const isSameRound = (a: GatheringStage | StartedStage, b: GatheringStage | StartedStage): boolean => 'round' in a && 'round' in b ? a.round === b.round : a.type === b.type;

export function leaders(totals: number[], players: number[] = [...totals.keys()]): number[] {
	const best = Math.max(...players.map(player => totals[player]));
	return players.filter(player => totals[player] === best);
}

export function ranking(totals: number[], winners: number[]): { player: number; place: number }[] {
	const compare = (a: number, b: number) => Number(winners.includes(b)) - Number(winners.includes(a)) || totals[b] - totals[a];
	const players = [...totals.keys()].sort(compare);
	return players.map(player => ({ player, place: 1 + players.filter(other => compare(other, player) < 0).length }));
}

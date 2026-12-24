/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { matchWinners } from './game.js';
import type { Game, View } from './game.js';
import type { FinishedStage, GatheringStage, Round } from '../stage.js';

type PlayingStage<Played> = { type: 'playing' } & Round<Played>;
type ArrangingStage<Played> = { type: 'arranging'; winners: number[] | null } & Round<Played>;
type TalliedStage<Played> = { type: 'tallied' } & Round<Played>;

export type RunningStage<Played = View> = PlayingStage<Played> | ArrangingStage<Played> | TalliedStage<Played>;

export type MatchStage<Played = View> = GatheringStage | FinishedStage<Played> | RunningStage<Played>;

export const isDone = (stage: RunningStage, player: number, seat: { ready: boolean } | null): boolean => stage.type === 'playing' ? stage.game.players[player].stuck : seat?.ready === true;
type Viewed<Stage> = Stage extends Round<Game> ? Omit<Stage, 'game'> & { game: View } : Stage;
export const viewStage = <Stage extends MatchStage<Game>>(stage: Stage): Viewed<Stage> => (stage.type === 'gathering' ? stage : { ...stage, game: stage.game.view() }) as Viewed<Stage>;

export const endRound = <Played>({ round, game }: PlayingStage<Played>, totals: number[]): ArrangingStage<Played> => ({ type: 'arranging', round, game, winners: matchWinners(totals) });
export const tallyRound = <Played>({ round, game }: ArrangingStage<Played>): TalliedStage<Played> => ({ type: 'tallied', round, game });

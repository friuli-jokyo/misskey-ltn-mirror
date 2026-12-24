/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { leaders } from '../stage.js';
import type { FinishedStage, GatheringStage, Round } from '../stage.js';
import type { Trade } from './exchange.js';
import type { View } from './game.js';

export type ExchangeView = { hands: number[]; pending: Trade[] };

type Standing = { totals: number[]; order: number[] | null };

type ExchangingStage = { type: 'exchanging' } & Round<ExchangeView> & Standing;
type PlayingStage = { type: 'playing' } & Round<View> & Standing;
type RankedStage = { type: 'ranked'; winners: number[] | null } & Round<View> & Standing;

export type RunningStage = ExchangingStage | PlayingStage | RankedStage;

export type MatchStage = GatheringStage | FinishedStage<View> & Standing | RunningStage;

const WINS = 5;

export const roundPoints = (order: number[]): number[] => order.map((_, player) => order.length - 1 - order.indexOf(player));
export const matchTarget = (players: number): number => WINS * (players - 1);

export const matchWinners = (totals: number[]): number[] | null => Math.max(...totals) >= matchTarget(totals.length) ? leaders(totals) : null;

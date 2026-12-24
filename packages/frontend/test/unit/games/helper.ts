/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { GameTypes, GatheringStage, Seat, Snapshot } from 'misskey-games';

export const seat = (player: number, state: Partial<Seat> = {}): Seat => ({ user: `u${player}`, color: player, pattern: 0, device: null, connection: `c${player}`, url: null, connected: true, away: false, ready: false, owner: player === 0, ...state });

export const gathering: GatheringStage = { type: 'gathering' };

export const snapshot = <Types extends GameTypes = GameTypes>(stage: Snapshot<Types>['stage'], state: Partial<Snapshot<Types>> = {}): Snapshot<Types> => ({
	type: 'snapshot',
	stage,
	seats: [seat(0), seat(1)],
	answered: {},
	sealed: {},
	remaining: null,
	open: false,
	audience: [],
	results: [],
	...state,
});

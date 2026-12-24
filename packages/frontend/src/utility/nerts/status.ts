/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { roundPoints } from 'misskey-games/nerts/index.js';
import type { Gauge } from 'misskey-games';
import type { Board } from './board.js';
import type { Match } from './match.js';
import type { Rectangle } from '@/utility/tabletop/shapes.js';

export type ButtonId = 'nerts' | 'stuck' | 'ready' | 'close';
export type ButtonLabels = Record<ButtonId, string>;
export type ButtonPart = 'nerts' | 'stock';
export type Button = ({ id: 'stuck'; part: 'stock' } | { id: Exclude<ButtonId, 'stuck'>; part: 'nerts' }) & { area: Rectangle; enabled: boolean; lit: boolean };
export type SeatStatus = {
	player: number;
	user: string | null;
	marked: boolean;
	present: boolean;
	low: number;
	points: { total: number; round: number } | null;
	ping: number | null;
	jitter: number | null;
	loss: number | null;
};
export type Status = { seats: SeatStatus[]; buttons: Button[]; pressed: ButtonId | null; idle: number; ranking: boolean };

export const DIGITS = 3;
export const GAUGE_KEYS = ['ping', 'jitter', 'loss'] as const satisfies (keyof Gauge)[];
const HIGHEST = 10 ** DIGITS - 1;
const LOW = 4;

export function readButtons({ layout, places }: Board, { ending, stage, counted, playable, seats }: Match, player: number | null): Button[] {
	const own = player != null ? places[player] : null;
	const buttons: Button[] = [];
	const area = layout.button('nerts');
	if (ending?.ranked) buttons.push({ id: 'close', part: 'nerts', area, enabled: true, lit: false });
	else if (own != null && stage.type !== 'playing') buttons.push({ id: 'ready', part: 'nerts', area, enabled: !counted, lit: seats[own.player]?.ready ?? false });
	else if (own != null) buttons.push({ id: 'nerts', part: 'nerts', area, enabled: playable && own.nerts.length === 0, lit: false });
	if (own != null) buttons.push({ id: 'stuck', part: 'stock', area: layout.button('stock'), enabled: playable, lit: own.stuck });
	return buttons;
}

export function readSeats({ places, river }: Board, { game, ending, deal, playable, seats, totals, gauges }: Match): SeatStatus[] {
	return places.map(({ player, nerts, stuck }) => {
		const account = ending?.score?.players[player];
		const seat = seats[player];
		const gauge = gauges[player];
		const paid = account?.paid ?? 0;
		const running = () => {
			if (ending != null) return account?.points ?? 0;
			if (deal != null && game != null) return roundPoints(0, game.players[player].nerts);
			return roundPoints(river.flat().filter(piece => piece.owner === player).length, nerts.length);
		};
		const measured = (value: number | undefined) => value != null && !Number.isNaN(value) && seat?.connected === true ? Math.min(Math.round(value), HIGHEST) : null;
		return {
			player,
			user: seat?.user ?? null,
			marked: stuck || seat?.ready === true,
			present: seat?.connected === true && game?.players[player].connected !== false,
			low: playable ? Math.min(Math.max(LOW - nerts.length, 0), LOW - 1) / (LOW - 1) : 0,
			points: game != null ? { total: totals[player] + paid, round: running() - paid } : null,
			ping: measured(gauge?.ping),
			jitter: measured(gauge?.jitter),
			loss: measured(gauge?.loss),
		};
	});
}

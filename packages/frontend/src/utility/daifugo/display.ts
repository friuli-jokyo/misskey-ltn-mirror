/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Board } from './board.js';
import type { Hands } from './hands.js';
import type { Match } from './match.js';
import type { Standings } from './standings.js';
import type { Point } from 'misskey-games';
import type { View } from 'misskey-games/daifugo/index.js';
import { Counter } from '@/utility/tabletop/counter.js';
import { Eased } from '@/utility/tabletop/motion.js';

export const DIGITS = 2;

class SeatDisplay {
	public readonly marked = new Eased();
	public readonly present = new Eased();
	public readonly seen = new Eased();
	public readonly awaited = new Eased();
	public readonly total = new Counter(DIGITS, false);
	public readonly count = new Counter(DIGITS, false);
	public readonly place = new Counter(1, false);
	public readonly former = new Eased();
	public formerPlace = 0;
	public trade: { counts: number[]; index: number } | null = null;
}

class ButtonDisplay {
	public readonly on = new Eased();
	public readonly sunk = new Eased();
}

export class Display {
	public readonly seats: SeatDisplay[];
	public readonly button = new ButtonDisplay();
	public moving = false;

	constructor(private readonly board: Board) {
		this.seats = Array.from({ length: board.size }, () => new SeatDisplay());
	}

	public avatar(player: number, standings: Standings): Point {
		const { layout } = this.board;
		const { awaited, trade } = this.seats[player];
		const chair = layout.avatar(player);
		const slots = trade != null ? Array.from({ length: trade.counts[trade.index] }, (_, card) => layout.cardMiddle(layout.given(trade.counts, trade.index, card))) : [];
		const middle = slots.length > 0 ? { x: (slots[0].x + slots.at(-1)!.x - layout.w) / 2, y: slots[0].y - layout.w / 2 } : chair;
		const index = standings.shown?.standings.findIndex(standing => standing.player === player) ?? -1;
		const cell = index >= 0 ? layout.standingAvatar(index) : chair;
		const risen = index >= 0 ? standings.height(index) : 0;
		const at = { x: chair.x + (middle.x - chair.x) * awaited.value, y: chair.y + (middle.y - chair.y) * awaited.value };
		return { x: at.x + (cell.x - at.x) * risen, y: at.y + (cell.y - at.y) * risen };
	}

	public advance(match: Match, hands: Hands, { closable, pressed }: { closable: boolean; pressed: boolean }, time: number): void {
		const { view, totals, pending, seats, stage } = match;
		const { move, count, press } = this.board.rates;
		const arrivals: boolean[] = [];
		const winners = stage.type === 'finished' ? stage.winners : [];
		const holder = view != null && view.order == null && view.field.type !== 'open' ? view.field.by : null;
		const lefts = stage.type === 'gathering' ? null : match.gathered ? stage.game.hands.map(() => 0) : stage.game.hands;
		const counts = pending.map(trade => trade.count);
		const former = stage.type === 'exchanging' || stage.type === 'playing' ? stage.order : null;
		for (const [player, display] of this.seats.entries()) {
			const index = pending.findIndex(({ winner }) => winner === player);
			if (index >= 0) display.trade = { counts, index };
			if (former != null) display.formerPlace = former.indexOf(player) + 1;
			arrivals.push(
				display.marked.approach(player === holder || index >= 0 || winners.includes(player) ? 1 : 0, move, time),
				display.present.approach(seats[player]?.connected === true ? 1 : 0, move, time),
				display.seen.approach(hands.isPresent(player) ? 1 : 0, move, time),
				display.awaited.approach(index >= 0 ? 1 : 0, move, time),
				display.former.approach(former != null ? 1 : 0, move, time),
				display.total.approach(totals?.[player] ?? null, 0, count, time),
				display.count.approach(lefts?.[player] ?? null, 0, count, time),
				display.place.approach(stage.type === 'finished' ? match.ranking?.standings.find(standing => standing.player === player)?.place ?? null : view != null ? finishedPlace(view, player) : null, 0, count, time),
			);
		}
		arrivals.push(this.button.on.approach(closable ? 1 : 0, move, time), this.button.sunk.approach(pressed ? 1 : 0, press, time));
		this.moving = arrivals.includes(false);
	}
}

function finishedPlace({ hands, order, finished, fouled, dethroned }: Pick<View, 'hands' | 'order' | 'finished' | 'fouled' | 'dethroned'>, player: number): number | null {
	if (order != null) return order.indexOf(player) + 1;
	if (dethroned === player) return hands.length;
	if (fouled.includes(player)) return hands.length - (dethroned != null ? 1 : 0) - fouled.filter(other => other !== dethroned).indexOf(player);
	return finished.includes(player) ? finished.indexOf(player) + 1 : null;
}

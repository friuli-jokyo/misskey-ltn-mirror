/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { cardStep, isJoker } from './game.js';
import type { Card } from './game.js';

export type Trade = { winner: number; loser: number; count: number };

const COUNTS = [2, 1];
const PAIR = 2;

const power = (card: Card): number => isJoker(card) ? Infinity : cardStep(card);
const strongest = (hand: Card[], count: number): Card[] => hand.toSorted((a, b) => power(a) === power(b) ? a - b : power(b) - power(a)).slice(0, count);
export const weakest = (hand: Card[], count: number): Card[] => strongest(hand, hand.length).slice(-count);

export const trades = (order: number[]): Trade[] => COUNTS.slice(0, Math.floor(order.length / PAIR)).map((count, i) => ({ winner: order[i], loser: order.at(-1 - i)!, count }));

export class Exchange {
	private readonly hands: Set<Card>[];
	private readonly waiting: Trade[];

	constructor(hands: Card[][], order: number[]) {
		this.hands = hands.map(cards => new Set(cards));
		this.waiting = trades(order);
		for (const { winner, loser, count } of this.waiting) this.move(loser, winner, strongest(this.hand(loser), count));
	}

	public get pending(): Trade[] {
		return [...this.waiting];
	}

	public hand(player: number): Card[] {
		return [...this.hands[player]];
	}

	public give(player: number, cards: Card[]): boolean {
		const index = this.waiting.findIndex(({ winner }) => winner === player);
		const trade = this.waiting.at(index);
		if (index < 0 || trade == null || new Set(cards).size !== cards.length || cards.length !== trade.count || !cards.every(card => this.hands[player].has(card))) return false;
		this.waiting.splice(index, 1);
		this.move(player, trade.loser, cards);
		return true;
	}

	public expire(): void {
		for (const { winner, count } of this.pending) this.give(winner, weakest(this.hand(winner), count));
	}

	private move(from: number, to: number, cards: Card[]): void {
		for (const card of cards) {
			this.hands[from].delete(card);
			this.hands[to].add(card);
		}
	}
}

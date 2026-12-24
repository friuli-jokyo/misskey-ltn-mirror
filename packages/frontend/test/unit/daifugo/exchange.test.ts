/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { randomInt } from 'node:crypto';
import { expect, test } from 'vitest';
import { Exchange, SIZES, cardId, shuffledHands, trades } from 'misskey-games/daifugo/index.js';

test('the ends trade two cards and their neighbours one, with nobody trading twice', () => {
	expect(trades([2, 0, 1])).toEqual([{ winner: 2, loser: 1, count: 2 }]);
	expect(trades([3, 0, 2, 1])).toEqual([{ winner: 3, loser: 1, count: 2 }, { winner: 0, loser: 2, count: 1 }]);
	expect(trades([4, 3, 2, 1, 0])).toEqual([{ winner: 4, loser: 0, count: 2 }, { winner: 3, loser: 1, count: 1 }]);
});

test('the loser hands over the strongest at once and the winner chooses what to return', () => {
	const c = cardId;
	const exchange = new Exchange([[c(0, 3), c(0, 4), c(0, 5)], [c(1, 9), c(1, 10), c(1, 11)], [52, c(2, 2), c(2, 1)]], [0, 1, 2]);
	expect(exchange.hand(0)).toEqual([c(0, 3), c(0, 4), c(0, 5), 52, c(2, 2)]);
	expect(exchange.hand(2)).toEqual([c(2, 1)]);
	expect(!exchange.give(1, [c(1, 9), c(1, 10)])).toBe(true);
	expect(!exchange.give(2, [c(2, 1)])).toBe(true);
	expect(!exchange.give(0, [c(0, 3)])).toBe(true);
	expect(!exchange.give(0, [c(0, 3), c(0, 3)])).toBe(true);
	expect(!exchange.give(0, [c(0, 3), c(2, 1)])).toBe(true);
	expect(exchange.give(0, [c(0, 3), 52])).toBe(true);
	expect(exchange.pending).toEqual([]);
	expect(!exchange.give(0, [c(0, 4), c(0, 5)])).toBe(true);
	expect(exchange.hand(2)).toEqual([c(2, 1), c(0, 3), 52]);
});

test('every size ends with the hands it was dealt in number and no card lost', () => {
	for (const players of SIZES) {
		const hands = shuffledHands(players, below => randomInt(below));
		const exchange = new Exchange(hands, Array.from({ length: players }, (_, i) => i));
		for (const { winner, count } of exchange.pending.toReversed()) expect(exchange.give(winner, exchange.hand(winner).slice(0, count))).toBe(true);
		const after = hands.map((_, player) => exchange.hand(player));
		expect(after.map(({ length }) => length)).toEqual(hands.map(({ length }) => length));
		expect(after.flat().toSorted((a, b) => a - b)).toEqual(hands.flat().toSorted((a, b) => a - b));
	}
});

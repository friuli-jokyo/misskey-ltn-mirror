/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { cardId } from 'misskey-games/daifugo/index.js';
import { view } from './helper.js';
import { laidCards, sortedHand, strongestPlay } from '@/utility/daifugo/plays.js';

const JOKER = 52;
const OTHER_JOKER = 53;
const contested = (cards: number[], low: number | null, more: { bound?: number[]; turned?: boolean } = {}) => view({ field: { type: 'contested', by: 1, cards, low, common: null, bound: more.bound ?? null, turned: more.turned ?? false, final: false } });

describe('sortedHand', () => {
	const hand = [cardId(2, 2), JOKER, cardId(1, 3), cardId(0, 3), cardId(0, 1)];

	test('goes from the weakest to the strongest', () => {
		expect(sortedHand(hand, false)).toEqual([cardId(0, 3), cardId(1, 3), cardId(0, 1), cardId(2, 2), JOKER]);
	});

	test('turns with the strength and keeps the jokers strongest', () => {
		expect(sortedHand(hand, true)).toEqual([cardId(2, 2), cardId(0, 1), cardId(0, 3), cardId(1, 3), JOKER]);
	});
});

describe('strongestPlay', () => {
	test('reads cards of one rank as a set', () => {
		expect(strongestPlay([cardId(2, 9), JOKER, cardId(0, 9)], view())).toEqual({ cards: [cardId(0, 9), cardId(2, 9), JOKER], low: null });
	});

	test('puts the joker into the gap of a run', () => {
		expect(strongestPlay([JOKER, cardId(1, 7), cardId(1, 5)], view())).toEqual({ cards: [cardId(1, 5), JOKER, cardId(1, 7)], low: 2 });
	});

	test.each([[false, 2, [cardId(1, 5), cardId(1, 6), JOKER]], [true, 1, [JOKER, cardId(1, 5), cardId(1, 6)]]])('puts a loose joker where the run is strongest (revolution: %s)', (revolution, low, cards) => {
		expect(strongestPlay([cardId(1, 6), JOKER, cardId(1, 5)], view({ revolution }))).toEqual({ cards, low });
	});

	test('keeps a run below the top of the ranks', () => {
		expect(strongestPlay([cardId(1, 1), JOKER, cardId(1, 2)], view())).toEqual({ cards: [JOKER, cardId(1, 1), cardId(1, 2)], low: 10 });
	});

	test('reads one card with two jokers in the way the field asks for', () => {
		const cards = [cardId(0, 9), JOKER, OTHER_JOKER];
		expect(strongestPlay(cards, view())?.low).toBeNull();
		expect(strongestPlay(cards, contested([cardId(2, 4), cardId(2, 5), cardId(2, 6)], 1))?.low).toBe(6);
	});

	test('finds nothing in cards the field refuses', () => {
		expect(strongestPlay([cardId(0, 4)], contested([cardId(0, 5)], null))).toBeNull();
		expect(strongestPlay([cardId(0, 6)], contested([cardId(1, 5)], null, { bound: [1] }))).toBeNull();
		expect(strongestPlay([cardId(0, 4), cardId(0, 5)], view())).toBeNull();
		expect(strongestPlay([], view())).toBeNull();
	});

	test('lays a run in the order of its steps', () => {
		expect(laidCards({ cards: [JOKER, cardId(3, 8), cardId(3, 6)], low: 3 })).toEqual([cardId(3, 6), JOKER, cardId(3, 8)]);
	});
});

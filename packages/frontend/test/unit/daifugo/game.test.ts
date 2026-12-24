/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { randomInt } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { Game, SIZES, advance, cardId, isLegal, isReversed, isTimed, legalPlays, shuffledHands } from 'misskey-games/daifugo/index.js';
import { opponentPlay } from '@/utility/daifugo/opponent.js';
import type { Card, Event, View } from 'misskey-games/daifugo/index.js';

const [S, H, D, C] = [0, 1, 2, 3];
const [joker, other] = [52, 53];
const c = cardId;
const key = (cards: Card[]) => cards.toSorted((a, b) => a - b).join();

function started(...hands: Card[][]) {
	const game = new Game(hands);
	const act = (player: number, cards: Card[], low: number | null = null) => {
		const result = game.input(player, { type: 'play', cards, low, onto: game.view().turn });
		return result.accepted ? result.events.map(({ type }) => type) : result.reason;
	};
	return { game, act };
}

const rest = [c(C, 5), c(C, 9), c(D, 13)];

test('contested, reserved, open, and the first to arrive wins', () => {
	const { game, act } = started([c(S, 4), ...rest], [c(H, 5), c(H, 6), c(H, 7)], [c(D, 5), c(D, 6)]);
	expect(isTimed(game.view())).toBe(false);
	expect(act(0, [c(S, 4)])).toEqual(['played']);
	expect(act(1, [c(H, 5)])).toEqual(['played']);
	expect(game.input(2, { type: 'play', cards: [c(D, 6)], low: null, onto: 1 })).toEqual({ accepted: false, reason: 'stale' });
	expect(game.expire()).toEqual([{ type: 'cleared' }]);
	expect(act(2, [c(D, 5)])).toBe('reserved');
	expect(game.expire()).toEqual([{ type: 'opened' }]);
	expect(act(2, [c(D, 5)])).toEqual(['played']);
});

test('an eight opens the field at once without priority', () => {
	const { game, act } = started([c(S, 8), ...rest], [c(H, 3), ...rest], rest);
	expect(act(0, [c(S, 8)])).toEqual(['played', 'opened']);
	expect(act(1, [c(H, 3)])).toEqual(['played']);
	expect(game.view().field.type).toBe('contested');
});

test('an eight inside a run opens the field, a joker standing for it as well', () => {
	for (const cards of [[c(S, 7), c(S, 8), c(S, 9)], [c(S, 7), joker, c(S, 9)]]) expect(started([...cards, ...rest], rest, rest).act(0, cards, 4)).toEqual(['played', 'opened']);
});

test('four of a kind reverse the order until it happens again', () => {
	const fives = [S, H, D].map(suit => c(suit, 5));
	const { game, act } = started([...fives, joker, c(S, 9), c(S, 4)], [c(H, 7), c(H, 3), c(H, 13)], rest);
	act(0, [...fives, joker]);
	expect(game.view().revolution).toBe(true);
	game.expire();
	act(0, [c(S, 9)]);
	expect(act(1, [c(H, 13)])).toBe('illegal');
	expect(act(1, [c(H, 7)])).toEqual(['played']);
	expect(game.view().revolution).toBe(true);
});

test('a jack reverses the order until the field is cleared', () => {
	const { game, act } = started([c(S, 11), c(S, 4), ...rest], [c(H, 13), c(H, 7), c(H, 6)], rest);
	act(0, [c(S, 11)]);
	expect(isReversed(game.view())).toBe(true);
	expect(act(1, [c(H, 13)])).toBe('illegal');
	expect(act(1, [c(H, 7)])).toEqual(['played']);
	game.expire();
	expect(isReversed(game.view())).toBe(false);
});

test('the three of spades answers a lone joker and nothing covers it', () => {
	const { act } = started([joker, ...rest], [c(S, 3), c(H, 3), ...rest], [other, c(H, 4), ...rest]);
	act(0, [joker]);
	expect(act(1, [c(H, 3)])).toBe('illegal');
	expect(act(2, [other])).toBe('illegal');
	expect(act(1, [c(S, 3)])).toEqual(['played']);
	expect(act(2, [c(H, 4)])).toBe('illegal');
	expect(act(2, [other])).toBe('illegal');
});

test('matching every suit binds the field, matching some does not', () => {
	const pair = (rank: number, ...suits: number[]) => suits.map(suit => c(suit, rank));
	const bound = started([...pair(4, S, H), ...rest], [...pair(5, S, H), c(S, 12), joker, ...rest], [...pair(6, S, D), ...pair(7, S, H), ...rest]);
	bound.act(0, pair(4, S, H));
	bound.act(1, pair(5, S, H));
	expect(bound.act(2, pair(6, S, D))).toBe('illegal');
	expect(bound.act(2, pair(7, S, H))).toEqual(['played']);
	expect(bound.act(1, [c(S, 12), joker])).toEqual(['played']);
	const free = started([...pair(4, S, H), ...rest], [...pair(5, S, D), ...rest], [...pair(6, H, C), ...rest]);
	free.act(0, pair(4, S, H));
	free.act(1, pair(5, S, D));
	expect(free.act(2, pair(6, H, C))).toEqual(['played']);
});

describe('binding', () => {
	const SPADES = [4, 5, 6, 7].map(rank => c(S, rank));
	const boundAfter = (...plays: [number, Card][]) => {
		const { game, act } = started(...[0, 1, 2].map(player => [...plays.filter(([by]) => by === player).map(([, card]) => card), ...rest]));
		for (const [player, card] of plays) expect(act(player, [card])).toEqual(['played']);
		const { field } = game.view();
		return field.type === 'contested' ? field.bound : undefined;
	};

	test('does not start in the middle', () => {
		expect(boundAfter([0, c(H, 4)], [1, SPADES[1]], [2, SPADES[2]], [0, SPADES[3]])).toBeNull();
	});

	test('starts anew with the next field', () => {
		const { game, act } = started([c(H, 4), c(S, 6), ...rest], [c(S, 5), c(S, 7), ...rest]);
		act(0, [c(H, 4)]);
		act(1, [c(S, 5)]);
		game.expire();
		game.expire();
		act(0, [c(S, 6)]);
		act(1, [c(S, 7)]);
		expect(game.view().field).toMatchObject({ bound: [S] });
	});
});

test('runs bind too', () => {
	const run = (suit: number, ...ranks: number[]) => ranks.map(rank => c(suit, rank));
	const { act } = started([...run(S, 3, 4, 5), ...rest], [...run(S, 4, 5, 6), ...rest], [...run(H, 9, 10, 11), ...run(S, 9, 10, 11), ...rest]);
	act(0, run(S, 3, 4, 5), 0);
	expect(act(1, run(S, 4, 5, 6), 1)).toEqual(['played']);
	expect(act(2, run(H, 9, 10, 11), 6)).toBe('illegal');
	expect(act(2, run(S, 9, 10, 11), 6)).toEqual(['played']);
});

test('runs are of one suit, in order, without wrapping', () => {
	const open = { revolution: false, field: { type: 'open' } } as const;
	const legal = (cards: Card[], low: number) => isLegal({ cards, low }, open);
	expect(legal([c(S, 13), c(S, 1), c(S, 2)], 10)).toBe(true);
	expect(!legal([c(S, 1), c(S, 2), c(S, 3)], 11)).toBe(true);
	expect(!legal([c(S, 4), c(H, 5), c(S, 6)], 1)).toBe(true);
	expect(!legal([c(S, 4), c(S, 5)], 1)).toBe(true);
	expect(legal([c(S, 4), joker, other], 0)).toBe(true);
	expect(legal([c(S, 4), joker, other], 1)).toBe(true);
});

test('going out on a barred card puts the player last', () => {
	const last = (cards: Card[], low: number | null = null, prepare: Partial<View> = {}) => {
		const { game } = started(cards, rest, rest);
		Object.assign((game as unknown as { state: View }).state, prepare);
		game.input(0, { type: 'play', cards, low, onto: 0 });
		return game.view().fouled.length === 1;
	};
	for (const cards of [[c(S, 2)], [joker], [c(H, 8)], [c(S, 3)], [c(H, 3), c(S, 3)], [c(H, 9), joker]]) expect(last(cards)).toBe(true);
	for (const cards of [[c(H, 3)], [c(S, 1)], [c(S, 11)]]) expect(!last(cards)).toBe(true);
	expect(last([c(H, 3)], null, { revolution: true })).toBe(true);
	expect(!last([c(H, 2)], null, { revolution: true })).toBe(true);
	expect(last([c(H, 13), c(H, 1), c(H, 2)], 10)).toBe(true);
	const { game, act } = started([c(H, 2)], [c(H, 8)], [c(H, 4)], [c(H, 5), c(H, 6)]);
	act(0, [c(H, 2)]);
	game.expire();
	act(1, [c(H, 8)]);
	expect(act(2, [c(H, 4)])).toEqual(['played', 'ended']);
	expect(game.view().order).toEqual([2, 3, 1, 0]);
});

test('listed plays are exactly the legal ones', () => {
	for (let round = 0; round < 300; round++) {
		const deck = shuffledHands(3, below => randomInt(below)).flat();
		const hand = [...deck.slice(0, 7), joker, ...(round % 2 ? [other] : [])].filter((card, i, all) => all.indexOf(card) === i);
		const lead = legalPlays(deck.slice(20, 30), { revolution: false, field: { type: 'open' } });
		const base = lead[randomInt(lead.length)];
		const view = { revolution: round % 3 === 0, field: round % 5 === 0 ? { type: 'open' as const } : { type: 'contested' as const, by: 1, ...base, common: null, bound: null, turned: round % 7 === 0, final: false } };
		const wanted = new Set<string>();
		for (let mask = 1; mask < 1 << hand.length; mask++) {
			const cards = hand.filter((_, i) => mask >> i & 1);
			for (const low of [null, ...Array.from({ length: 13 }, (_, i) => i)]) if (isLegal({ cards, low }, view)) wanted.add(`${low} ${key(cards.map(card => card === other && !cards.includes(joker) ? joker : card))}`);
		}
		expect(new Set(legalPlays(hand, view).map(({ cards, low }) => `${low} ${key(cards)}`))).toEqual(wanted);
	}
});

test('opponents finish every size and followers stay in step', () => {
	for (let round = 0; round < 300; round++) {
		const players = SIZES[round % SIZES.length];
		const game = new Game(shuffledHands(players, below => randomInt(below)));
		const follower = game.view();
		for (let steps = 0; game.view().order == null; steps++) {
			expect(steps < 1000).toBe(true);
			const view = game.view();
			const ready = Array.from({ length: players }, (_, player) => ({ player, play: opponentPlay(game.hand(player), player, view) })).flatMap(({ player, play }) => play != null ? [{ player, play }] : []);
			let events: Event[];
			if (ready.length === 0) {
				events = game.expire();
				expect(events.length > 0).toBe(true);
			} else {
				const { player, play } = ready[randomInt(ready.length)];
				const result = game.input(player, { type: 'play', ...play, onto: view.turn });
				if (!result.accepted) throw new Error();
				events = result.events;
			}
			for (const event of events) advance(follower, structuredClone(event));
			expect(follower).toEqual(game.view());
		}
		expect(new Set(game.view().order).size).toBe(players);
	}
});

test('nobody plays on their own cards', () => {
	const { act, game } = started([c(S, 4), c(H, 5), c(D, 6), ...rest], [c(C, 6), ...rest], [...rest]);
	act(0, [c(S, 4)]);
	expect(act(0, [c(H, 5)])).toBe('illegal');
	game.expire();
	expect(act(0, [c(H, 5)])).toEqual(['played']);
	expect(act(1, [c(C, 6)])).toEqual(['played']);
});

describe('the winner of the round before', () => {
	const crowned = (...hands: Card[][]) => {
		const game = new Game(hands, 0);
		const act = (player: number, cards: Card[]) => {
			const result = game.input(player, { type: 'play', cards, low: null, onto: game.view().turn });
			return result.accepted ? result.events.map(({ type }) => type) : result.reason;
		};
		return { game, act };
	};

	test('falls to the last place as soon as another goes out first', () => {
		const { game, act } = crowned([c(S, 4), c(S, 5)], [c(H, 4)], [c(D, 6), c(D, 7)], [c(C, 9), c(C, 10)]);
		expect(act(1, [c(H, 4)])).toEqual(['played', 'dethroned']);
		expect(game.view()).toMatchObject({ hands: [0, 0, 2, 2], dethroned: 0, order: null });
		expect(game.hand(0)).toEqual([]);
		act(2, [c(D, 6)]);
		act(3, [c(C, 9)]);
		game.expire();
		expect(act(3, [c(C, 10)])).toEqual(['played', 'ended']);
		expect(game.view().order).toEqual([1, 3, 2, 0]);
	});

	test('stays by going out first', () => {
		const { act } = crowned([c(S, 4)], [c(H, 5)], [c(D, 6), c(D, 7)]);
		expect(act(0, [c(S, 4)])).toEqual(['played']);
		expect(act(1, [c(H, 5)])).toEqual(['played', 'ended']);
	});

	test('is below everyone who goes out by a foul, and falls by a foul too', () => {
		const other = crowned([c(S, 4), c(S, 5)], [c(H, 2)], [c(D, 6)], [c(C, 9), c(C, 10)]);
		other.act(1, [c(H, 2)]);
		other.game.expire();
		expect(other.act(2, [c(D, 6)])).toEqual(['played', 'dethroned', 'ended']);
		expect(other.game.view().order).toEqual([2, 3, 1, 0]);
		const own = crowned([c(S, 2)], [c(H, 2)], [c(D, 6)], [c(C, 9), c(C, 10)]);
		own.act(0, [c(S, 2)]);
		own.game.expire();
		own.act(1, [c(H, 2)]);
		own.game.expire();
		own.act(2, [c(D, 6)]);
		expect(own.game.view()).toMatchObject({ dethroned: 0, order: [2, 3, 1, 0] });
	});
});

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { leaders, ranking } from 'misskey-games';
import { Game, advance, awaitedPlayers, fitsCenter, fitsColumn, matchWinners, nertsSize, shuffledDeals } from 'misskey-games/nerts/index.js';
import type { Event, Input, View } from 'misskey-games/nerts/index.js';

const SPADES = 0;
const HEARTS = 1;
const DIAMONDS = 2;
const CLUBS = 3;
const card = (suit: number, rank: number, owner = 0) => owner * 52 + suit * 13 + rank - 1;

function generator(seed: number) {
	let state = seed;
	return (below: number) => {
		state = state * 48271 % 2147483647;
		return state % below;
	};
}

function choose(view: View, player: number): Input {
	const { top, waste, columns, nerts } = view.players[player];
	if (nerts === 0) return { type: 'nerts' };
	const cards = [top, waste.at(-1), ...columns.map(column => column.at(-1))].filter(candidate => candidate != null);
	for (const candidate of cards) {
		const pile = view.center.findIndex(pieces => fitsCenter(candidate, pieces.at(-1) ?? null));
		if (pile >= 0) return { type: 'center', card: candidate, pile, onto: view.center[pile].at(-1) ?? null };
	}
	for (const candidate of [top, waste.at(-1)].filter(value => value != null)) {
		const column = columns.findIndex(pieces => fitsColumn(candidate, pieces.at(-1) ?? null));
		if (column >= 0) return { type: 'column', card: candidate, column, onto: columns[column].at(-1) ?? null };
	}
	return { type: 'turn' };
}

function playUntilCallable(size: number): { game: Game; caller: number; seed: number } {
	for (let seed = 1; seed <= 100; seed++) {
		const game = new Game(shuffledDeals(Array.from({ length: size }, () => 0), generator(seed)));
		for (let turn = 0; turn < 20000; turn++) {
			const player = turn % size;
			const input = choose(game.view(), player);
			if (input.type === 'nerts') return { game, caller: player, seed };
			game.input(player, input);
		}
	}
	throw new Error('no seed leads to a call');
}

function chooseColumn(view: View, player: number): Extract<Input, { type: 'column' }> | null {
	const { top, waste, columns } = view.players[player];
	for (const candidate of [top, waste.at(-1), ...columns.flat()].filter(value => value != null)) {
		const column = columns.findIndex(pieces => !pieces.includes(candidate) && fitsColumn(candidate, pieces.at(-1) ?? null));
		if (column >= 0) return { type: 'column', card: candidate, column, onto: columns[column].at(-1) ?? null };
	}
	return null;
}

function accept(game: Game, player: number, input: Input): Event[] {
	const result = game.input(player, input);
	if (!result.accepted) throw new Error(`${input.type} was refused as ${result.reason}`);
	return result.events;
}

const unshuffled = (below: number) => below - 1;
const stuck = (game: Game, player: number) => accept(game, player, { type: 'stuck', declared: true });
const types = (events: Event[]) => events.map(({ type }) => type);

function turnThrough(game: Game, player: number): number[] {
	const cards: number[] = [];
	while (game.view().players[player].stock > 0) {
		for (const event of accept(game, player, { type: 'turn' })) {
			if (event.type === 'turned') cards.push(...event.cards);
		}
	}
	return cards;
}

describe('card placement', () => {
	test('river piles climb in one suit from the ace', () => {
		expect(fitsCenter(card(SPADES, 1), null)).toBe(true);
		expect(fitsCenter(card(SPADES, 2), null)).toBe(false);
		expect(fitsCenter(card(SPADES, 2, 1), card(SPADES, 1))).toBe(true);
		expect(fitsCenter(card(CLUBS, 2), card(SPADES, 1))).toBe(false);
		expect(fitsCenter(card(SPADES, 3), card(SPADES, 1))).toBe(false);
	});

	test('columns descend in alternating colors and take any card when empty', () => {
		expect(fitsColumn(card(HEARTS, 7), null)).toBe(true);
		expect(fitsColumn(card(HEARTS, 7), card(CLUBS, 8))).toBe(true);
		expect(fitsColumn(card(HEARTS, 7), card(DIAMONDS, 8))).toBe(false);
		expect(fitsColumn(card(HEARTS, 7), card(CLUBS, 7))).toBe(false);
	});
});

describe('nertsSize', () => {
	test.each([[0, 10], [24, 10], [25, 11], [50, 12], [-24, 10], [-25, 9], [-300, 1]])('%i points deal %i cards', (total, cards) => {
		expect(nertsSize(total)).toBe(cards);
	});
});

describe('matchWinners', () => {
	test('needs a sole leader at the goal', () => {
		expect(matchWinners([99, 10])).toBeNull();
		expect(matchWinners([100, 10])).toEqual([0]);
		expect(matchWinners([110, 110])).toBeNull();
		expect(matchWinners([110, 111])).toEqual([1]);
	});
});

describe('ranking', () => {
	test.each([
		['totals', [5, 30, 12], [1], [{ player: 1, place: 1 }, { player: 2, place: 2 }, { player: 0, place: 3 }]],
		['winners before higher totals', [5, 30, 12], [0], [{ player: 0, place: 1 }, { player: 1, place: 2 }, { player: 2, place: 3 }]],
		['the same place for equal totals', [7, 9, 9, 7], [1, 2], [{ player: 1, place: 1 }, { player: 2, place: 1 }, { player: 0, place: 3 }, { player: 3, place: 3 }]],
	])('follows %s', (_, totals, winners, places) => {
		expect(ranking(totals, winners)).toEqual(places);
	});
});

describe('leaders', () => {
	test('names everyone tied for the best total among the given players', () => {
		expect(leaders([5, 9, 9, 20], [0, 1, 2])).toEqual([1, 2]);
		expect(leaders([5, 9, 9, 20], [0, 1, 2, 3])).toEqual([3]);
	});
});

describe('dealing', () => {
	test.each([0, 1, 3, 5, 8])('refuses %i players', size => {
		expect(() => new Game(shuffledDeals(Array.from({ length: size }, () => 0), unshuffled))).toThrow(RangeError);
	});

	test('draws once for each swap from the last card down', () => {
		const draws: number[] = [];
		shuffledDeals([0, 0], below => {
			draws.push(below);
			return 0;
		});
		const deck = Array.from({ length: 51 }, (_, index) => 52 - index);
		expect(draws).toEqual([...deck, ...deck]);
	});

	test('deals the nerts pile, then the columns, then the stock', () => {
		const { players, center, idle, ended } = new Game(shuffledDeals([0, 25], unshuffled)).view();
		expect(players).toEqual([
			{ nerts: 10, top: 9, columns: [[10], [11], [12], [13]], stock: 38, waste: [], stuck: false, connected: true, total: 0 },
			{ nerts: 11, top: 62, columns: [[63], [64], [65], [66]], stock: 37, waste: [], stuck: false, connected: true, total: 25 },
		]);
		expect(center).toEqual(Array.from({ length: 8 }, () => []));
		expect({ idle, ended }).toEqual({ idle: 0, ended: false });
	});

	test('swaps each card with the drawn one', () => {
		const game = new Game(shuffledDeals([0, 0], () => 0));
		const { top, columns } = game.view().players[0];
		expect({ top, columns }).toEqual({ top: 10, columns: [[11], [12], [13], [14]] });
		expect(accept(game, 0, { type: 'turn' })).toEqual([{ type: 'turned', player: 0, cards: [0, 51, 50] }]);
	});
});

describe('moves', () => {
	test('turning takes three cards from the top and recycling keeps their order', () => {
		const game = new Game(shuffledDeals([0, 0], unshuffled));
		expect(accept(game, 0, { type: 'turn' })).toEqual([{ type: 'turned', player: 0, cards: [51, 50, 49] }]);
		expect(game.view().players[0].waste).toEqual([51, 50, 49]);
		const rest = turnThrough(game, 0);
		expect(rest.slice(-2)).toEqual([15, 14]);
		expect(accept(game, 0, { type: 'turn' })).toEqual([{ type: 'recycled', player: 0 }]);
		expect(turnThrough(game, 0)).toEqual([51, 50, 49, ...rest]);
	});

	test('a nerts card moved to an empty column reveals the next one', () => {
		const game = new Game(shuffledDeals([0, 0], unshuffled));
		expect(accept(game, 0, { type: 'center', card: 13, pile: 5, onto: null })).toEqual([{ type: 'moved', player: 0, from: { type: 'column', column: 3 }, to: { type: 'center', pile: 5 }, cards: [13], revealed: null }]);
		expect(accept(game, 0, { type: 'column', card: 9, column: 3, onto: null })).toEqual([{ type: 'moved', player: 0, from: { type: 'nerts' }, to: { type: 'column', column: 3 }, cards: [9], revealed: 8 }]);
		const { players: [{ nerts, top, columns }], center } = game.view();
		expect({ nerts, top, columns }).toEqual({ nerts: 9, top: 8, columns: [[10], [11], [12], [9]] });
		expect(center[5]).toEqual([13]);
	});

	test('a column card carries every card on it to a column but not to the river', () => {
		const game = new Game(shuffledDeals([0, 0], unshuffled));
		for (let turn = 0; turn < 5; turn++) accept(game, 0, { type: 'turn' });
		expect(accept(game, 0, { type: 'column', card: card(DIAMONDS, 12), column: 2, onto: card(SPADES, 13) })).toEqual([{ type: 'moved', player: 0, from: { type: 'waste' }, to: { type: 'column', column: 2 }, cards: [37], revealed: null }]);
		accept(game, 0, { type: 'column', card: card(SPADES, 11), column: 2, onto: card(DIAMONDS, 12) });
		expect(game.input(0, { type: 'center', card: 12, pile: 0, onto: null })).toEqual({ accepted: false, reason: 'stale' });
		expect(accept(game, 0, { type: 'column', card: 12, column: 0, onto: null })).toEqual([{ type: 'moved', player: 0, from: { type: 'column', column: 2 }, to: { type: 'column', column: 0 }, cards: [12, 37, 10], revealed: null }]);
		expect(game.view().players[0].columns).toEqual([[12, 37, 10], [11], [], [13]]);
	});

	test('a waste card can be moved only from the top', () => {
		const game = new Game(shuffledDeals([0, 0], unshuffled));
		accept(game, 0, { type: 'center', card: 13, pile: 0, onto: null });
		expect(accept(game, 0, { type: 'turn' })).toMatchObject([{ cards: [51, 50, 49] }]);
		expect(game.input(0, { type: 'column', card: 50, column: 3, onto: null })).toEqual({ accepted: false, reason: 'stale' });
		expect(accept(game, 0, { type: 'column', card: 49, column: 3, onto: null })).toMatchObject([{ from: { type: 'waste' }, cards: [49], revealed: null }]);
		expect(game.view().players[0].waste).toEqual([51, 50]);
	});

	test.each<[string, Input, 'stale' | 'illegal']>([
		['a river pile past the last', { type: 'center', card: 13, pile: 8, onto: null }, 'illegal'],
		['a river pile before the first', { type: 'center', card: 13, pile: -1, onto: null }, 'illegal'],
		['a river pile that has changed', { type: 'center', card: 13, pile: 0, onto: 12 }, 'stale'],
		['a river card out of order', { type: 'center', card: 9, pile: 0, onto: null }, 'illegal'],
		['a buried nerts card', { type: 'center', card: 0, pile: 0, onto: null }, 'stale'],
		['a card of another player', { type: 'center', card: 65, pile: 0, onto: null }, 'stale'],
		['a column past the last', { type: 'column', card: 9, column: 4, onto: null }, 'illegal'],
		['a column before the first', { type: 'column', card: 9, column: -1, onto: null }, 'illegal'],
		['a column that has changed', { type: 'column', card: 9, column: 0, onto: null }, 'stale'],
		['a column card out of order', { type: 'column', card: 9, column: 0, onto: 10 }, 'illegal'],
		['a card onto its own column', { type: 'column', card: 10, column: 0, onto: 10 }, 'illegal'],
	])('refuses %s and changes nothing', (_, input, reason) => {
		const game = new Game(shuffledDeals([0, 0], unshuffled));
		const before = game.view();
		expect(game.input(0, input)).toEqual({ accepted: false, reason });
		expect(game.view()).toEqual(before);
	});
});

describe('being stuck', () => {
	test.each([0, 1, 5, 13])('reshuffles by putting the top card under the pile after %i turns', turns => {
		const order = turnThrough(new Game(shuffledDeals([0, 0], generator(1))), 0);
		const game = new Game(shuffledDeals([0, 0], generator(1)));
		for (let turn = 0; turn < turns; turn++) accept(game, 0, { type: 'turn' });
		const next = game.view().players[0].stock > 0 ? game.view().players[0].waste.length : 0;
		expect(types([...stuck(game, 0), ...stuck(game, 1)])).toEqual(['stuck', 'stuck', 'shuffled']);
		expect(game.view().players[0]).toMatchObject({ stock: order.length, waste: [], stuck: false });
		expect(turnThrough(game, 0)).toEqual([...order.slice(next + 1), ...order.slice(0, next + 1)]);
	});

	test('reshuffles the pile of a disconnected player too', () => {
		const game = new Game(shuffledDeals([0, 0, 0, 0], unshuffled));
		accept(game, 3, { type: 'turn' });
		game.setPresence(3, 'disconnected');
		for (const player of [0, 1, 2]) stuck(game, player);
		expect(game.view().players[3]).toMatchObject({ stock: 38, waste: [] });
	});

	test('can be declared twice without effect and withdrawn', () => {
		const game = new Game(shuffledDeals([0, 0], unshuffled));
		expect(stuck(game, 0)).toEqual([{ type: 'stuck', player: 0, declared: true }]);
		expect(stuck(game, 0)).toEqual([]);
		expect(accept(game, 0, { type: 'stuck', declared: false })).toEqual([{ type: 'stuck', player: 0, declared: false }]);
		expect(types(stuck(game, 1))).toEqual(['stuck']);
	});

	test('is over for everyone after a move, which also restarts the count', () => {
		const game = new Game(shuffledDeals([0, 0], unshuffled));
		stuck(game, 0);
		stuck(game, 1);
		stuck(game, 0);
		expect(game.view().idle).toBe(1);
		accept(game, 1, { type: 'center', card: 65, pile: 0, onto: null });
		expect(game.view().idle).toBe(0);
		expect(game.view().players.map(player => player.stuck)).toEqual([false, false]);
	});

	test('is settled when the last undecided player disconnects', () => {
		const game = new Game(shuffledDeals([0, 0, 0, 0], unshuffled));
		for (const player of [0, 1, 2]) stuck(game, player);
		expect(game.setPresence(3, 'disconnected')).toEqual([{ type: 'connected', player: 3, connected: false }, { type: 'shuffled', idle: 1 }]);
	});

	test('waits for the others when a single player is left, until they are away', () => {
		const game = new Game(shuffledDeals([0, 0], unshuffled));
		stuck(game, 0);
		expect(game.setPresence(1, 'disconnected')).toEqual([{ type: 'connected', player: 1, connected: false }]);
		expect(game.setPresence(1, 'disconnected')).toEqual([]);
		expect(game.setPresence(1, 'away')).toEqual([{ type: 'shuffled', idle: 1 }]);
		expect(types(stuck(game, 0))).toEqual(['stuck', 'shuffled']);
	});

	test('waits when only one of several absent players is away', () => {
		const game = new Game(shuffledDeals([0, 0, 0, 0], unshuffled));
		game.setPresence(1, 'away');
		game.setPresence(2, 'away');
		game.setPresence(3, 'disconnected');
		expect(types(stuck(game, 0))).toEqual(['stuck']);
		expect(game.setPresence(3, 'away')).toEqual([{ type: 'shuffled', idle: 1 }]);
	});

	test('is not settled after a call', () => {
		const { game, caller } = playUntilCallable(4);
		for (const player of [0, 1, 2, 3]) if (player !== caller) stuck(game, player);
		accept(game, caller, { type: 'nerts' });
		expect(types(game.setPresence(caller, 'disconnected'))).toEqual(['connected']);
	});

	test('is never settled while nobody is connected', () => {
		const game = new Game(shuffledDeals([0, 0], unshuffled));
		expect(types(game.setPresence(0, 'away'))).toEqual(['connected']);
		expect(types(game.setPresence(1, 'away'))).toEqual(['connected']);
		expect(game.view().idle).toBe(0);
	});

	test('is forgotten when the player disconnects or returns', () => {
		const game = new Game(shuffledDeals([0, 0, 0, 0], unshuffled));
		stuck(game, 0);
		expect(types(game.setPresence(0, 'disconnected'))).toEqual(['connected']);
		expect(game.view().players[0]).toMatchObject({ connected: false, stuck: false });
		stuck(game, 0);
		expect(types(game.setPresence(0, 'present'))).toEqual(['connected']);
		expect(game.view().players[0]).toMatchObject({ connected: true, stuck: false });
	});
});

describe('Game', () => {
	test.each([2, 4, 6])('keeps every card of %i players', size => {
		const { game } = playUntilCallable(size);
		const { players, center } = game.view();
		const held = players.reduce((sum, { nerts, columns, stock, waste }) => sum + nerts + columns.flat().length + stock + waste.length, 0);
		expect(held + center.flat().length).toBe(52 * size);
	});

	test('scores a call by river cards and remaining nerts cards', () => {
		const { game, caller } = playUntilCallable(4);
		const before = game.view();
		const result = game.input(caller, { type: 'nerts' });
		const points = before.players.map(({ nerts }, player) => before.center.flat().filter(id => Math.floor(id / 52) === player).length - 2 * nerts);
		expect(result).toEqual({ accepted: true, events: [{ type: 'ended', by: caller, points }] });
		expect(game.view().players.map(({ total }) => total)).toEqual(points);
	});

	test('rejects a call while nerts cards remain', () => {
		const game = new Game(shuffledDeals([0, 0], generator(1)));
		expect(game.input(0, { type: 'nerts' })).toEqual({ accepted: false, reason: 'illegal' });
	});

	test('accepts only column moves after a call and keeps the score', () => {
		const { game, caller } = playUntilCallable(2);
		const other = 1 - caller;
		accept(game, caller, { type: 'nerts' });
		const before = game.view();
		for (const input of [{ type: 'turn' }, { type: 'center', card: 0, pile: 0, onto: null }, { type: 'stuck', declared: true }, { type: 'nerts' }] satisfies Input[]) {
			expect(game.input(other, input)).toEqual({ accepted: false, reason: 'ended' });
		}
		expect(game.view()).toEqual(before);
		const player = [other, caller].find(candidate => chooseColumn(before, candidate) != null)!;
		const input = chooseColumn(before, player)!;
		expect(accept(game, player, input)).toMatchObject([{ type: 'moved', player, to: { type: 'column', column: input.column } }]);
		const after = game.view();
		expect(after.players[player].columns[input.column]).toContain(input.card);
		expect(after.players.map(({ total }) => total)).toEqual(before.players.map(({ total }) => total));
		expect(after.center).toEqual(before.center);
		expect(after.ended).toBe(true);
	});

	test('ends after everyone is stuck three times in a row', () => {
		const game = new Game(shuffledDeals([0, 0], generator(1)));
		const declare = () => [0, 1].flatMap(player => stuck(game, player));
		expect(types(declare())).toEqual(['stuck', 'stuck', 'shuffled']);
		expect(types(declare())).toEqual(['stuck', 'stuck', 'shuffled']);
		expect(declare().slice(2)).toEqual([{ type: 'shuffled', idle: 3 }, { type: 'ended', by: null, points: [-20, -20] }]);
		expect(game.view().players.map(({ total }) => total)).toEqual([-20, -20]);
	});

	test('a view is a copy that neither follows the game nor changes it', () => {
		const game = new Game(shuffledDeals([0, 0], unshuffled));
		const before = game.view();
		const copy = structuredClone(before);
		accept(game, 0, { type: 'turn' });
		accept(game, 0, { type: 'center', card: 13, pile: 0, onto: null });
		accept(game, 0, { type: 'column', card: 9, column: 3, onto: null });
		expect(before).toEqual(copy);
		const after = game.view();
		const { center, players: [{ waste, columns }] } = game.view();
		for (const cards of [center[0], waste, columns[0]]) cards.push(1);
		expect(game.view()).toEqual(after);
	});

	test('a view advanced by events equals a fresh view', () => {
		const seen: Record<Event['type'], number> = { turned: 0, recycled: 0, moved: 0, stuck: 0, shuffled: 0, connected: 0, ended: 0 };
		for (const size of [2, 4, 6]) {
			const { seed } = playUntilCallable(size);
			const game = new Game(shuffledDeals(Array.from({ length: size }, () => 0), generator(seed)));
			const view = game.view();
			const follow = (events: Event[]) => {
				for (const event of events) {
					advance(view, event);
					seen[event.type]++;
				}
				expect(view).toEqual(game.view());
			};
			for (let turn = 0; turn < 20000 && !view.ended; turn++) {
				const player = turn % size;
				if (turn % 100 === 20) follow(stuck(game, player));
				if (turn % 100 === 30) follow(game.setPresence(player, 'disconnected'));
				if (turn % 100 === 40) for (let other = 0; other < size; other++) follow(game.setPresence(other, 'present'));
				if (turn % 100 === 50) for (let other = 0; other < size; other++) follow(stuck(game, other));
				if (!view.ended) follow(accept(game, player, choose(game.view(), player)));
			}
			expect(view.ended).toBe(true);
			for (let player = 0; player < size; player++) {
				const input = chooseColumn(view, player);
				if (input != null) follow(accept(game, player, input));
			}
		}
		expect(Object.entries(seen).filter(([, count]) => count === 0)).toEqual([]);
	});
});

describe('awaitedPlayers', () => {
	const seat = (state: { connected?: boolean; away?: boolean; done?: boolean } = {}) => ({ connected: true, away: false, done: false, ...state });
	const done = seat({ done: true });
	const gone = seat({ connected: false });

	test.each([
		['those present who are not done', [done, seat(), seat(), null], false, [1, 2]],
		['nobody disconnected while several are present', [done, done, gone], false, []],
		['the disconnected while one is present alone', [done, gone, null, gone], false, [1, 3]],
		['nobody disconnected once the winners are decided', [done, gone], true, []],
		['nobody away', [done, seat({ away: true }), seat({ away: true, connected: false })], false, []],
		['nobody when nobody is present', [gone, null, seat({ away: true })], false, []],
	])('are %s', (_, seats, decided, players) => {
		expect(awaitedPlayers(seats, decided)).toEqual(players);
	});
});

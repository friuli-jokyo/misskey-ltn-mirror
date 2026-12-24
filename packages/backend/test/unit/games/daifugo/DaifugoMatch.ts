/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { randomInt } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { DaifugoMatch, LIMIT, SIZES, cardStep, deckSize, legalPlays, matchTarget } from 'misskey-games/daifugo/index.js';
import type { MatchSeat } from 'misskey-games';
import type { MatchStage } from 'misskey-games/daifugo/index.js';

type Stages = { [T in MatchStage['type']]: Extract<MatchStage, { type: T }> };

const seatsWith = (players: number, change: Record<number, Partial<MatchSeat>> = {}): MatchSeat[] =>
	Array.from({ length: players }, (_, player) => ({ user: `u${player}`, connected: true, away: false, ready: true, ...change[player] }));

const start = (players: number) => new DaifugoMatch(seatsWith(players), below => randomInt(below));

function viewed<T extends keyof Stages>(match: DaifugoMatch, type: T): Stages[T] {
	const stage: MatchStage = match.view();
	if (stage.type !== type) throw new Error(stage.type);
	return stage as Stages[T];
}

function playRound(match: DaifugoMatch, players: number) {
	for (let steps = 0; steps < 2000; steps++) {
		const stage = match.view();
		if (stage.type !== 'playing') return;
		const { game } = stage;
		const { field } = game;
		expect(match.limit).toBe(field.type === 'open' ? null : LIMIT);
		const found = Array.from({ length: players }, (_, index) => (index + steps) % players)
			.filter(player => field.type === 'open' || (field.type === 'reserved') === (field.by === player))
			.flatMap(player => legalPlays(match.hand(player), game).slice(0, 1).map(play => ({ player, play })))
			.at(0);
		if (found == null) match.expire();
		else expect(match.input(found.player, { type: 'play', ...found.play, onto: game.turn }).accepted).toBe(true);
	}
	throw new Error('endless');
}

function giveAll(match: DaifugoMatch) {
	for (const { winner, count } of viewed(match, 'exchanging').game.pending) {
		expect(match.input(winner, { type: 'give', cards: match.hand(winner).slice(0, count) }).accepted).toBe(true);
	}
}

describe('DaifugoMatch', () => {
	test.each(SIZES)('goes through its rounds until someone reaches the target with %i players', players => {
		const match = start(players);
		const held = Math.floor(deckSize(players) / players);
		for (let round = 1; ; round++) {
			const stage = viewed(match, 'playing');
			expect(stage).toMatchObject({ round, game: { hands: Array.from({ length: players }, () => held) } });
			playRound(match, players);
			const ranked = viewed(match, 'ranked');
			expect(ranked.totals.reduce((sum, total) => sum + total, 0)).toBe(round * players * (players - 1) / 2);
			const best = Math.max(...ranked.totals);
			if (best >= matchTarget(players)) {
				expect(ranked.winners!.map(player => ranked.totals[player])).toEqual(ranked.winners!.map(() => best));
				break;
			}
			expect(ranked.winners).toBeNull();
			expect(match.advance(seatsWith(players))).toBe(true);
			expect(viewed(match, 'exchanging').game.pending).toHaveLength(players === 3 ? 1 : 2);
			giveAll(match);
		}
		expect(match.advance(seatsWith(players))).toBe(true);
		const { totals, winners } = viewed(match, 'finished');
		expect(match.result).toEqual({ players: totals.map((total, player) => ({ user: `u${player}`, total })), winners });
		expect(match.advance(seatsWith(players))).toBe(false);
	});

	test('waits for everyone present after a round', () => {
		const match = start(4);
		playRound(match, 4);
		expect(match.unfinished(seatsWith(4, { 1: { ready: false } }))).toEqual([1]);
		expect(match.advance(seatsWith(4, { 1: { ready: false } }))).toBe(false);
		expect(match.advance(seatsWith(4, { 0: { connected: false }, 1: { away: true }, 2: { away: true }, 3: { away: true } }))).toBe(false);
		expect(match.advance(seatsWith(4, { 0: { connected: false, ready: false }, 1: { away: true, ready: false } }))).toBe(true);
	});

	test('returns the weakest cards for a winner who is away and waits for the others', () => {
		const match = start(4);
		playRound(match, 4);
		match.advance(seatsWith(4));
		const [first, second] = viewed(match, 'exchanging').game.pending;
		expect(match.unfinished(seatsWith(4))).toEqual([first.winner, second.winner]);
		expect(match.advance(seatsWith(4, { [first.winner]: { connected: false } }))).toBe(false);
		expect(match.advance(seatsWith(4, { [first.winner]: { away: true } }))).toBe(true);
		expect(viewed(match, 'exchanging').game.pending).toEqual([second]);
		expect(match.advance(seatsWith(4, { [first.winner]: { away: true }, [second.winner]: { away: true } }))).toBe(true);
		expect(viewed(match, 'playing').game.hands).toEqual([13, 13, 13, 13]);
	});

	test('returns the weakest cards for whoever has not chosen when the time is up', () => {
		const match = start(4);
		playRound(match, 4);
		match.advance(seatsWith(4));
		const [first, second] = viewed(match, 'exchanging').game.pending;
		expect(match.limit).toBe(LIMIT);
		expect(match.input(first.winner, { type: 'give', cards: match.hand(first.winner).slice(0, 2) }).accepted).toBe(true);
		expect(viewed(match, 'exchanging').game.pending).toEqual([second]);
		const strength = (card: number) => card >= 52 ? Infinity : cardStep(card);
		const least = Math.min(...match.hand(second.winner).map(strength));
		expect(match.expire()).toEqual({ events: [], stageChanged: true });
		expect(viewed(match, 'playing').game.hands).toEqual([13, 13, 13, 13]);
		expect(match.hand(second.loser).map(strength)).toContain(least);
		expect(match.limit).toBeNull();
	});

	test('ends without the one who leaves, whatever the stage', () => {
		const match = start(3);
		match.surrender(1);
		expect(viewed(match, 'finished').winners).toEqual([0, 2]);
		const later = start(3);
		playRound(later, 3);
		const { totals } = viewed(later, 'ranked');
		later.advance(seatsWith(3));
		const best = totals.indexOf(2);
		later.surrender(best);
		expect(viewed(later, 'finished').winners).toEqual([totals.indexOf(1)]);
	});

	test('puts the winner of the round before last unless they win again', () => {
		const match = start(4);
		playRound(match, 4);
		for (let round = 0; round < 20 && match.view().type === 'ranked'; round++) {
			const { order, winners } = viewed(match, 'ranked');
			if (winners != null) return;
			const [champion] = order!;
			match.advance(seatsWith(4));
			giveAll(match);
			playRound(match, 4);
			const next = viewed(match, 'ranked').order!;
			expect([next[0], next[3]]).toContain(champion);
		}
	});

	test('refuses what does not belong to the stage', () => {
		const match = start(3);
		expect(match.input(0, { type: 'give', cards: match.hand(0).slice(0, 2) })).toEqual({ accepted: false, reason: 'illegal' });
		playRound(match, 3);
		expect(match.input(0, { type: 'play', cards: [], low: null, onto: 0 })).toEqual({ accepted: false, reason: 'ended' });
		expect(match.expire()).toEqual({ events: [], stageChanged: false });
	});
});

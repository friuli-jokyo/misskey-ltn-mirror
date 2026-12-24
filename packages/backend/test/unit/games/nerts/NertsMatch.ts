/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { NertsMatch } from '@/games/nerts/NertsMatch.js';

const seat = (user: string, state: { connected?: boolean; away?: boolean; ready?: boolean } = {}) => ({ user, connected: true, away: false, ready: true, ...state });

const startMatch = () => new NertsMatch([seat('a'), seat('b')], below => below - 1);

function endRound(match: NertsMatch) {
	return [0, 1, 2].flatMap(() => [0, 1].map(player => match.input(player, { type: 'stuck', declared: true })));
}

describe('NertsMatch', () => {
	test('goes through the stages and deals the next round with the presence of each player', () => {
		const match = startMatch();
		expect(match.view()).toMatchObject({ type: 'playing', round: 1 });
		expect(match.readiness).toBe('ignored');
		expect(match.advance([seat('a'), seat('b')])).toBe(false);
		endRound(match);
		expect(match.stage.type).toBe('arranging');
		expect(match.readiness).toBe('chosen');
		const seats = [seat('a'), seat('b', { away: true, ready: false })];
		expect(match.advance(seats)).toBe(true);
		expect(match.stage.type).toBe('tallied');
		expect(match.readiness).toBe('automatic');
		expect(match.advance(seats)).toBe(true);
		expect(match.view()).toMatchObject({ type: 'playing', round: 2, game: { players: [{ connected: true }, { connected: false }] } });
	});

	test('changes the stage only with the input that ends the round', () => {
		const outcomes = endRound(startMatch());
		expect(outcomes).toMatchObject([false, false, false, false, false, true].map(stageChanged => ({ accepted: true, stageChanged })));
		expect(outcomes.at(-1)).toMatchObject({ events: [{ type: 'stuck' }, { type: 'shuffled' }, { type: 'ended' }] });
	});

	test('changes the stage when the presence of a player ends the round', () => {
		const match = startMatch();
		for (let count = 0; count < 2; count++) for (const player of [0, 1]) match.input(player, { type: 'stuck', declared: true });
		match.input(0, { type: 'stuck', declared: true });
		expect(match.setPresence(1, { connected: true, away: true })).toMatchObject({ events: [{ type: 'connected' }, { type: 'shuffled' }, { type: 'ended' }], stageChanged: true });
		expect(match.stage.type).toBe('arranging');
	});

	test('names the players who are not done, and nobody once it is over', () => {
		const match = startMatch();
		match.input(0, { type: 'stuck', declared: true });
		expect(match.unfinished([seat('a'), seat('b')])).toEqual([1]);
		endRound(match);
		expect(match.unfinished([seat('a', { ready: false }), seat('b')])).toEqual([0]);
		match.surrender(0);
		expect(match.unfinished([null, seat('b')])).toEqual([]);
	});

	test('ends once by a surrender and keeps the result under the names it started with', () => {
		const match = startMatch();
		match.surrender(0);
		const result = { players: [{ user: 'a', total: 0 }, { user: 'b', total: 0 }], winners: [1] };
		expect(match.stage.type).toBe('finished');
		expect(match.result).toEqual(result);
		match.surrender(1);
		expect(match.result).toEqual(result);
		expect(match.advance([seat('a'), seat('b')])).toBe(false);
	});
});

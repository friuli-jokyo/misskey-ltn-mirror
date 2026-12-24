/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Opener } from 'misskey-games';
import { listRoom } from '@/games/listing.js';
import { Room } from '@/games/Room.js';
import { openStandIn } from '../../misc/stand-in-game.js';
import type { InputMessage, StateMessage } from 'misskey-games';

const ready: InputMessage = { type: 'ready', ready: true };

function openRoom() {
	const { game, matches } = openStandIn();
	const sent: StateMessage[] = [];
	const room = new Room('room', game, 'u0', below => below - 1, { send: message => { sent.push(message); }, change: () => {} });
	const enter = (player: number) => {
		const taken = room.admit(`u${player}`, `c${player}`, () => '');
		room.attach(`c${player}`);
		return taken;
	};
	enter(0);
	room.receive('c0', 0, { type: 'settings', open: true });
	return { room, matches, sent, enter };
}

function startMatch() {
	const opened = openRoom();
	const { room, matches, sent, enter } = opened;
	for (const player of [1, 2]) enter(player);
	for (const player of [0, 1, 2]) room.receive(`c${player}`, 1, ready);
	sent.length = 0;
	return { ...opened, match: matches[0], types: () => sent.splice(0).map(({ type }) => type) };
}

describe('a room of any game', () => {
	test('starts at the first size of its game and takes only the sizes of its game', () => {
		const { room } = openRoom();
		expect(room.size).toBe(3);
		room.receive('c0', 1, { type: 'settings', size: 4 });
		expect(room.size).toBe(3);
		room.receive('c0', 2, { type: 'settings', size: 5 });
		expect(room.size).toBe(5);
		expect(listRoom(room.entry, 'u0')).toMatchObject({ game: 'stand-in', size: 5 });
	});

	test('hands out the colors of its game', () => {
		const { room, enter } = openRoom();
		room.receive('c0', 1, { type: 'design', color: 3, pattern: 1 });
		expect([1, 2].map(enter)).toEqual([1, 2]);
		expect(room.snapshot().seats).toMatchObject([{ color: 3, pattern: 1 }, { color: 0 }, { color: 1 }]);
		room.receive('c1', 1, { type: 'design', color: 2, pattern: 0 });
		room.leave('u2');
		enter(3);
		expect(room.snapshot().seats).toMatchObject([{ color: 3 }, { color: 2 }, { user: 'u3', color: 0 }]);
	});

	test('starts one match with everyone who is ready and shows its view', () => {
		const { room, matches } = startMatch();
		expect(matches).toHaveLength(1);
		expect(matches[0].result.players).toEqual(['u0', 'u1', 'u2'].map(user => ({ user, total: 0 })));
		expect(room.snapshot().stage).toEqual({ type: 'running', round: 1, game: 'view' });
	});

	test.each([
		['ignored', false, true],
		['automatic', true, true],
		['chosen', true, false],
	] as const)('while being ready is %s it takes it: %s, and keeps the player away: %s', (readiness, taken, away) => {
		const { room, match } = startMatch();
		match.waitingFor = [1];
		room.receive('c0', 2, { type: 'proceed' });
		match.readiness = readiness;
		match.advance.mockClear();
		room.receive('c1', 2, ready);
		expect(room.snapshot().seats[1]).toMatchObject({ ready: taken, away });
		expect(match.advance).toHaveBeenCalledTimes(taken ? 1 : 0);
	});

	test('starts the next match whatever the last one says about being ready', () => {
		const { room, matches, match } = startMatch();
		match.readiness = 'ignored';
		match.onAdvance = () => {
			match.finish();
			return true;
		};
		room.detach('c2');
		room.admit('u2', 'c2', () => '');
		room.attach('c2');
		for (const player of [0, 1, 2]) room.receive(`c${player}`, 2, ready);
		expect(matches).toHaveLength(2);
		expect(room.waiting).toBe(false);
	});

	test.each([
		[[], false, []],
		[['gone'], false, ['events']],
		[[], true, ['snapshot']],
		[['gone'], true, ['events', 'snapshot']],
	])('reports the events %j and a changed stage (%s) after a player disconnects', (events, stageChanged, expected) => {
		const { room, match, types } = startMatch();
		match.outcome = { events, stageChanged };
		room.detach('c1');
		expect(match.setPresence).toHaveBeenLastCalledWith(1, { connected: false, away: false });
		expect(types()).toEqual([...expected, 'seats']);
	});

	test('passes on what the match makes of a move', () => {
		const { room, match, sent } = startMatch();
		match.outcome = { events: ['played'], stageChanged: true };
		room.receive('c0', 2, { type: 'play' });
		room.receive('c1', 2, { type: 'play' });
		expect(sent).toMatchObject([
			{ type: 'answer', input: 2, player: 0, events: ['played'] },
			{ type: 'snapshot' },
			{ type: 'refusal', input: 2, player: 1, reason: 'later' },
		]);
	});

	test('goes on without exactly those the match waits for, unless the owner is one of them', () => {
		const { room, match } = startMatch();
		const away = () => room.snapshot().seats.map(seat => seat!.away);
		match.waitingFor = [0, 2];
		room.receive('c0', 2, { type: 'proceed' });
		expect(away()).toEqual([false, false, false]);
		match.waitingFor = [2];
		room.receive('c0', 3, { type: 'proceed' });
		expect(away()).toEqual([false, false, true]);
		expect(match.setPresence).toHaveBeenLastCalledWith(2, { connected: true, away: true });
	});

	test.each(['advance', 'surrender'])('stores the result once when the match ends by %s', way => {
		const { room, match } = startMatch();
		match.onAdvance = () => {
			match.finish();
			return true;
		};
		if (way === 'advance') room.receive('c0', 2, ready);
		else room.leave('u0');
		expect(room.waiting).toBe(true);
		expect(room.snapshot().results).toEqual([match.result]);
		room.leave('u2');
		room.receive('c1', 2, ready);
		expect(room.snapshot().results).toEqual([match.result]);
	});

	test('stores no result while the match goes on to another stage', () => {
		const { room, match } = startMatch();
		match.onAdvance = () => {
			match.stage = { ...match.stage, type: 'counting' };
			return true;
		};
		room.receive('c0', 2, ready);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'counting' }, seats: [{ ready: false }, {}, {}], results: [] });
	});
});

describe('the deadline of a match', () => {
	beforeEach(() => { vi.useFakeTimers(); });
	afterEach(() => { vi.useRealTimers(); });

	function startTimed() {
		const started = startMatch();
		started.match.limit = 5000;
		started.match.outcome = { events: ['happened'], stageChanged: false };
		started.room.receive('c0', 2, { type: 'play' });
		started.types();
		return started;
	}

	test('starts over with every accepted input and with nothing else', () => {
		const { room } = startTimed();
		vi.advanceTimersByTime(3000);
		room.receive('c1', 2, { type: 'play' });
		room.detach('c2');
		expect(room.snapshot().remaining).toBe(2000);
		room.receive('c0', 3, { type: 'play' });
		expect(room.snapshot().remaining).toBe(5000);
	});

	test('goes on through an accepted input in which nothing happens and ends with the limit', () => {
		const { room, match } = startTimed();
		vi.advanceTimersByTime(3000);
		match.outcome = { events: [], stageChanged: true };
		room.receive('c0', 3, { type: 'play' });
		expect(room.snapshot().remaining).toBe(2000);
		match.limit = null;
		room.receive('c0', 4, { type: 'play' });
		expect(room.snapshot().remaining).toBeNull();
	});

	test('shows only the new stage when it passes and nothing happens', () => {
		const { match, types } = startTimed();
		match.outcome = { events: [], stageChanged: true };
		vi.advanceTimersByTime(5000);
		expect(types()).toEqual(['snapshot']);
	});

	test('tells everyone what happens when it passes and starts again while the match has a limit', () => {
		const { room, match, types } = startTimed();
		vi.advanceTimersByTime(5000);
		expect(match.expire).toHaveBeenCalledTimes(1);
		expect(types()).toEqual(['events']);
		expect(room.snapshot().remaining).toBe(5000);
		match.limit = null;
		vi.advanceTimersByTime(5000);
		expect(match.expire).toHaveBeenCalledTimes(2);
		expect(room.snapshot().remaining).toBeNull();
		vi.advanceTimersByTime(60000);
		expect(match.expire).toHaveBeenCalledTimes(2);
	});

	test.each<[string, (room: Room) => void]>([
		['the match ends', room => { room.leave('u1'); }],
		['the room closes', room => { room.close(); }],
	])('stops when %s', (_, stop) => {
		const { room, match } = startTimed();
		stop(room);
		vi.advanceTimersByTime(60000);
		expect(match.expire).not.toHaveBeenCalled();
	});
});

test('a hidden hand can be opened only with the key of its connection', async () => {
	const { room, match } = startMatch();
	match.hands = [[1, 2], null, [3]];
	const { sealed } = room.snapshot();
	expect(Object.keys(sealed)).toEqual(['c0', 'c2']);
	const [first, second] = await Promise.all(['c0', 'c2'].map(connection => Opener.create(room.sealingKey(connection)!)));
	expect(await first.open(sealed.c0)).toEqual([1, 2]);
	expect(await second.open(sealed.c2)).toEqual([3]);
	await expect(second.open(sealed.c0)).rejects.toThrow();
	expect(room.snapshot().sealed.c0).not.toBe(sealed.c0);
	expect(room.sealingKey('other')).toBeNull();
});

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { randomInt } from 'node:crypto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Opener } from 'misskey-games';
import { LIMIT, legalPlays } from 'misskey-games/daifugo/index.js';
import type { Card, MatchStage, StateMessage } from 'misskey-games/daifugo/index.js';
import { Room } from '@/games/Room.js';
import { daifugo } from '@/games/daifugo/daifugo.js';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function openRoom() {
	const sent: StateMessage[] = [];
	const room = new Room('room', daifugo, 'u0', below => randomInt(below), { send: message => { sent.push(message as StateMessage); }, change: () => {} });
	const connections = ['c0', 'c1', 'c2'];
	for (const [player, connection] of connections.entries()) {
		room.admit(`u${player}`, connection, () => '');
		room.attach(connection);
		if (player === 0) room.receive(connection, 0, { type: 'settings', open: true });
	}
	for (const connection of connections) room.receive(connection, 1, { type: 'ready', ready: true });
	return { sent, room, connections };
}

test('a room of three deals hidden hands, takes plays from anyone, and clears the field in time', async () => {
	const { sent, room, connections } = openRoom();
	const dealt = sent.at(-1);
	if (dealt?.type !== 'snapshot' || dealt.stage.type !== 'playing') throw new Error();
	expect(dealt.stage).toEqual({
		type: 'playing', round: 1, order: null, totals: [0, 0, 0],
		game: { hands: [17, 17, 17], field: { type: 'open' }, turn: 0, revolution: false, finished: [], fouled: [], dethroned: null, order: null },
	});
	const hands = await Promise.all(connections.map(async connection => await (await Opener.create(room.sealingKey(connection)!)).open(dealt.sealed[connection]) as Card[]));
	expect(new Set(hands.flat()).size).toBe(51);

	sent.length = 0;
	const card = hands[2].find(held => held < 52 && held % 13 !== 7)!;
	room.receive('c2', 2, { type: 'play', cards: [card], low: null, onto: 0 } as Parameters<Room['receive']>[2]);
	expect(sent).toEqual([{ type: 'answer', connection: 'c2', input: 2, player: 2, events: [{ type: 'played', player: 2, cards: [card], low: null }] }]);
	vi.advanceTimersByTime(LIMIT);
	vi.advanceTimersByTime(LIMIT);
	vi.advanceTimersByTime(LIMIT);
	expect(sent.slice(1)).toEqual([{ type: 'events', events: [{ type: 'cleared' }] }, { type: 'events', events: [{ type: 'opened' }] }]);
});

test('a room goes on to the next round when the winner chooses no cards in time', () => {
	const { room, connections } = openRoom();
	const { match } = room as unknown as { match: { hand: (player: number) => Card[] } };
	const stage = () => room.snapshot().stage as MatchStage;
	let input = 2;
	for (let shown = stage(); shown.type === 'playing'; shown = stage()) {
		const { game } = shown;
		const player = connections.findIndex((_, index) => !(game.field.type === 'contested' && game.field.by === index) && !(game.field.type === 'reserved' && game.field.by !== index) && legalPlays(match.hand(index), game).length > 0);
		if (player < 0) vi.advanceTimersByTime(LIMIT);
		else room.receive(connections[player], input++, { type: 'play', ...legalPlays(match.hand(player), game)[0], onto: game.turn } as Parameters<Room['receive']>[2]);
		expect(input).toBeLessThan(500);
	}
	expect(stage().type).toBe('ranked');
	for (const connection of connections) room.receive(connection, input++, { type: 'ready', ready: true });
	expect(stage().type).toBe('exchanging');
	expect(room.snapshot().remaining).toBe(LIMIT);
	vi.advanceTimersByTime(LIMIT - 1);
	expect(stage().type).toBe('exchanging');
	vi.advanceTimersByTime(1);
	expect(stage()).toMatchObject({ type: 'playing', round: 2, game: { hands: [17, 17, 17], field: { type: 'open' } } });
	expect(room.snapshot().remaining).toBeNull();
});

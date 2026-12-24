/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test, vi } from 'vitest';
import { PlayerConnection } from '@/games/PlayerConnection.js';
import { Room } from '@/games/Room.js';
import { nerts } from '@/games/nerts/nerts.js';
import { TRACKS, encodeHand, encodeJson } from 'misskey-games';
import { openStandIn } from '../../misc/stand-in-game.js';
import type { InputMessage, Session } from 'misskey-games';
import type { Game } from '@/games/Game.js';

type Receive = (received: { object: number; payload: Uint8Array }) => void;

function openConnection(game: Game = nerts) {
	const room = new Room('room', game, 'u0', below => below - 1, { send: () => {}, change: () => {} });
	room.admit('u0', 'c0', () => '');
	const opening = Promise.withResolvers<Session>();
	const lost = Promise.withResolvers<unknown>();
	const tracks = new Map<string, Receive>();
	const subscribed = { [TRACKS.input]: () => {}, [TRACKS.hand]: () => {} };
	const subscribe = vi.fn(async (_: string[], track: typeof TRACKS.input | typeof TRACKS.hand, receive: Receive) => {
		tracks.set(track, receive);
		subscribed[track]();
		return { ended: new Promise<void>(() => {}) };
	});
	const session = { subscribe, closed: lost.promise, close: vi.fn(() => { lost.resolve({}); }) };
	const handlers = { input: vi.fn(), hand: vi.fn() };
	const connection = new PlayerConnection('c0', 'u0', room, opening.promise, handlers);
	const send = (message: InputMessage) => { tracks.get(TRACKS.input)!({ object: 0, payload: encodeJson(message) }); };
	const point = () => { tracks.get(TRACKS.hand)!({ object: 0, payload: encodeHand({ time: 1, inputs: 0, at: null, card: null, reach: { x: 0, y: 0 }, ping: 0, jitter: 0, loss: 0 }) }); };
	return { room, session, handlers, subscribed, send, point, connection, lose: () => { lost.resolve({}); }, open: () => { opening.resolve(session as unknown as Session); }, fail: () => { opening.reject(new Error('down')); } };
}

describe('PlayerConnection', () => {
	test('is expected until it attaches and ends when it is lost', async () => {
		const { room, session, connection, open, lose } = openConnection();
		expect(connection.state).toBe('expected');
		const arriving = connection.arrive();
		expect(connection.state).toBe('expected');
		open();
		expect(await arriving).toBe('done');
		expect(connection.state).toBe('attached');
		expect(room.snapshot().seats[0]).toMatchObject({ connection: 'c0', connected: true });
		lose();
		await connection.ended;
		expect(connection.state).toBe('dismissed');
		expect(room.snapshot().seats[0]).toMatchObject({ connection: null, connected: false });
		await vi.waitFor(() => { expect(session.close).toHaveBeenCalledTimes(1); });
	});

	test('ends at once when it is dismissed while it attaches and closes the session that opens later', async () => {
		const { room, session, connection, open } = openConnection();
		const arriving = connection.arrive();
		room.leave('u0');
		connection.dismiss();
		await connection.ended;
		open();
		expect(await arriving).toBe('superseded');
		connection.dismiss();
		expect(connection.state).toBe('dismissed');
		expect(session.close).toHaveBeenCalledTimes(1);
	});

	test('cannot be reached when no session opens and leaves its seat to the next connection', async () => {
		const { room, connection, fail } = openConnection();
		expect(connection.player).toBe(0);
		fail();
		expect(await connection.arrive()).toBe('unreachable');
		await connection.ended;
		expect(connection.player).toBeNull();
		expect(room.users).toEqual(['u0']);
	});

	test.each(['fails to open', 'is lost'])('ends before it arrives when its session %s', async way => {
		const { room, connection, open, lose, fail } = openConnection();
		if (way === 'is lost') {
			open();
			lose();
		} else {
			fail();
		}
		await connection.ended;
		expect(connection.state).toBe('dismissed');
		expect(room.snapshot().seats[0]).toMatchObject({ user: 'u0', connection: null, connected: false });
		expect(await connection.arrive()).toBe('unreachable');
	});

	test('answers when it is dismissed while its session is still opening', async () => {
		const { connection } = openConnection();
		const arriving = connection.arrive();
		connection.dismiss();
		expect(await arriving).toBe('unreachable');
	});

	test('passes on nothing it receives before its seat is attached', async () => {
		const { connection, handlers, subscribed, send, point, open } = openConnection();
		subscribed[TRACKS.input] = () => { send({ type: 'ready', ready: true }); };
		subscribed[TRACKS.hand] = point;
		open();
		expect(await connection.arrive()).toBe('done');
		expect(handlers.input).not.toHaveBeenCalled();
		expect(handlers.hand).not.toHaveBeenCalled();
		send({ type: 'ready', ready: true });
		point();
		expect(handlers.input.mock.calls).toEqual([[0, 0, { type: 'ready', ready: true }]]);
		expect(handlers.hand).toHaveBeenCalledOnce();
	});

	test('reads the moves and designs of the game played in its room', async () => {
		const { connection, handlers, send, open } = openConnection(openStandIn().game);
		open();
		await connection.arrive();
		send({ type: 'turn' });
		send({ type: 'play' });
		send({ type: 'design', color: 4, pattern: 0 });
		send({ type: 'design', color: 3, pattern: 1 });
		expect(handlers.input.mock.calls.map(([, , message]) => message)).toEqual([{ type: 'play' }, { type: 'design', color: 3, pattern: 1 }]);
	});
});

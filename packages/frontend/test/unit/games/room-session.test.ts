/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { gathering, seat, snapshot } from './helper.js';
import type { Admission, GameTypes, StateMessage } from 'misskey-games';
import type { GameCanvas } from '@/utility/games/canvas.js';
import type { ConnectionHandlers } from '@/utility/games/connection.js';
import type { ConnectionEnd } from '@/utility/games/outgoing.js';
import { RoomSession } from '@/utility/games/room-session.js';
import { ShownTable } from '@/utility/games/shown-table.js';

const mocks = vi.hoisted(() => ({ api: vi.fn(), open: vi.fn(), stream: { state: 'connected', on: vi.fn(), off: vi.fn(), useChannel: vi.fn(() => ({ dispose: () => {} })) } }));

const policies = vi.hoisted(() => ({ canPlayGames: true }));
vi.mock('@/i.js', () => ({ $i: { id: 'u0', policies } }));
vi.mock('@/os.js', () => ({}));
vi.mock('@/stream.js', () => ({ useStream: () => mocks.stream }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: mocks.api }));
vi.mock('@/utility/games/connection.js', () => ({ RoomConnection: { open: mocks.open } }));
vi.mock('@/preferences.js', () => ({ prefer: { s: {}, r: { overridedDeviceKind: { value: 'desktop' } } } }));

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

let answers: Record<string, () => unknown>;
let end: PromiseWithResolvers<ConnectionEnd>;
let handlers: ConnectionHandlers<GameTypes>;
let session: RoomSession<GameTypes>;
let broken: PromiseWithResolvers<void>;
let host: { failed: Promise<void>; prepare: ReturnType<typeof vi.fn>; open: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; receive: ReturnType<typeof vi.fn>; loadAvatar: ReturnType<typeof vi.fn> };
const canvas = () => host as unknown as GameCanvas<GameTypes>;

beforeEach(() => {
	vi.clearAllMocks();
	mocks.stream.state = 'connected';
	answers = { 'games/join': () => ({ readUrl: 'read', writeUrl: 'write', room: 'room', connection: 'c0' }) };
	mocks.api.mockImplementation(async (endpoint: string) => answers[endpoint]?.() ?? []);
	mocks.open.mockImplementation(async (_: Admission, given: ConnectionHandlers<GameTypes>) => {
		end = Promise.withResolvers();
		handlers = given;
		return { closed: end.promise, close: () => { end.resolve('closed'); }, follow: () => {}, send: () => 0 };
	});
	broken = Promise.withResolvers();
	host = { failed: broken.promise, prepare: vi.fn(async () => true), open: vi.fn(() => ({ awaiting: false })), close: vi.fn(), receive: vi.fn(), loadAvatar: vi.fn(async () => {}) };
	vi.stubGlobal('WebTransport', class {});
	session = new RoomSession('room', canvas);
});

afterEach(() => {
	session.suspend();
	vi.unstubAllGlobals();
});

describe('RoomSession', () => {
	test('is suspended until it is resumed', async () => {
		expect(session.status.value).toEqual({ type: 'suspended' });
		session.takeSeat();
		await settle();
		expect(mocks.api).not.toHaveBeenCalled();
		session.resume();
		expect(session.status.value).toEqual({ type: 'connecting' });
		session.resume();
		await settle();
		expect(session.status.value).toEqual({ type: 'connected' });
		expect(mocks.open).toHaveBeenCalledOnce();
		session.suspend();
		expect(session.status.value).toEqual({ type: 'suspended' });
		await settle();
		expect(mocks.open).toHaveBeenCalledOnce();
	});

	test('closes the connection and stops when the canvas fails', async () => {
		session.resume();
		await settle();
		host.prepare.mockResolvedValue(false);
		broken.resolve();
		await settle();
		expect(await end.promise).toBe('closed');
		expect(session.status.value).toEqual({ type: 'stopped', reason: 'unsupported' });
		expect(mocks.open).toHaveBeenCalledOnce();
	});

	test('stays suspended when the canvas fails', async () => {
		session.resume();
		await settle();
		session.suspend();
		broken.resolve();
		await settle();
		expect(session.status.value).toEqual({ type: 'suspended' });
	});

	test('retries once the stream is back and stops listening when suspended', async () => {
		mocks.stream.state = 'reconnecting';
		answers['games/join'] = () => { throw new TypeError(); };
		session.resume();
		await settle();
		expect(session.status.value).toEqual({ type: 'retrying' });
		session.focus();
		expect(session.status.value).toEqual({ type: 'retrying' });
		const [[, listener]] = mocks.stream.on.mock.calls;
		session.suspend();
		await settle();
		expect(mocks.stream.off).toHaveBeenCalledExactlyOnceWith('_connected_', listener);
		expect(mocks.api).toHaveBeenCalledOnce();
	});

	test('ends the opening of a connection when suspended', async () => {
		const opening = Promise.withResolvers<never>();
		mocks.open.mockReturnValue(opening.promise);
		session.resume();
		await settle();
		const [[, , signal]] = mocks.open.mock.calls;
		expect(signal.aborted).toBe(false);
		session.suspend();
		expect(signal.aborted).toBe(true);
		opening.reject(new Error());
		await settle();
		expect(session.status.value).toEqual({ type: 'suspended' });
		expect(mocks.api).toHaveBeenCalledOnce();
	});

	test('knows the own seat only under its own connection', async () => {
		session.resume();
		await settle();
		handlers.state(snapshot(gathering, { seats: [seat(1), seat(0)] }));
		expect(session.own.value).toEqual(seat(0));
		handlers.state({ type: 'seats', seats: [seat(1), seat(0, { connection: 'other' })] });
		expect(session.own.value).toBeNull();
	});

	test('forbids a seat to somebody who may not play', async () => {
		policies.canPlayGames = false;
		onTestFinished(() => { policies.canPlayGames = true; });
		session.resume();
		await settle();
		handlers.state(snapshot(gathering, { open: true }));
		expect(session.seatAccess.value).toBe('forbidden');
	});

	test.each([
		['an open room', true, false, 'admitted'],
		['an open room, being invited', true, true, 'admitted'],
		['an open room, not yet in the audience', true, null, 'admitted'],
		['a closed room', false, false, 'uninvited'],
		['a closed room, being invited', false, true, 'admitted'],
		['a closed room, not yet in the audience', false, null, 'unknown'],
	] as const)('knows whether a seat is allowed in %s', async (_, open, admitted, expected) => {
		expect(session.seatAccess.value).toBe('unknown');
		session.resume();
		await settle();
		handlers.state(snapshot(gathering, { open }));
		handlers.state({ type: 'audience', audience: [{ user: 'u1', admitted: !admitted }, ...(admitted != null ? [{ user: 'u0', admitted }] : [])] });
		expect(session.seatAccess.value).toBe(expected);
	});
});

describe('ShownTable', () => {
	const none: StateMessage[] = [];
	const running = snapshot({ type: 'playing', round: 1, game: null });
	const over = snapshot({ type: 'finished', round: 1, game: null, winners: [0] });
	const lobby = snapshot(gathering);

	test.each([
		['nothing', 'gathering', none, lobby, false, [0, 0]],
		['nothing', 'playing', none, running, true, [1, 1]],
		['nothing', 'finished', none, over, false, [0, 0]],
		['a running table', 'gathering', [running], lobby, false, [0, 0]],
		['a running table', 'playing', [running], running, true, [0, 1]],
		['a running table', 'finished', [running], over, true, [0, 1]],
		['a finished table', 'gathering', [running, over], lobby, true, [0, 0]],
		['a finished table', 'playing', [running, over], running, true, [1, 1]],
		['a finished table', 'finished', [running, over], over, true, [0, 0]],
	])('turns %s at %s', (_, __, before, message, visible, [opened, received]) => {
		for (const expired of [false, true]) {
			const table = new ShownTable(canvas, () => null);
			for (const earlier of before) table.receive(earlier, 'c0', 0);
			host.open.mockClear();
			host.receive.mockClear();
			if (expired) table.expire();
			table.receive(message, 'c0', 0);
			const rebuilt = expired && before.length === 1 && message !== lobby;
			expect(table.visible.value).toBe(visible);
			expect(host.open).toHaveBeenCalledTimes(rebuilt ? 1 : opened);
			expect(host.receive).toHaveBeenCalledTimes(received);
		}
	});

	test('opens every table with the key of the latest admission', () => {
		const table = new ShownTable(canvas, () => null);
		for (const key of ['first', 'second', null]) {
			table.expire(key);
			table.receive(running, 'c0', 0);
			expect(host.open).toHaveBeenLastCalledWith(expect.objectContaining({ key }));
		}
		expect(host.open).toHaveBeenCalledTimes(3);
	});
});

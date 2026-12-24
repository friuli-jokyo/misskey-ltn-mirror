/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { constants, gunzipSync } from 'node:zlib';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { Game, shuffledDeals } from 'misskey-games/nerts/index.js';
import { MatchRecord } from '@/games/MatchRecord.js';
import type { Hand, Seat } from 'misskey-games';
import type { Snapshot } from 'misskey-games/nerts/index.js';

function openRecord() {
	const directory = mkdtempSync(join(tmpdir(), 'games-'));
	onTestFinished(() => { rmSync(directory, { recursive: true }); });
	let now = 1000;
	vi.spyOn(performance, 'now').mockImplementation(() => now);
	const onError = vi.fn();
	const record = new MatchRecord(directory, 'nerts', 2, onError);
	const path = () => join(directory, readdirSync(directory)[0]);
	const lines = () => gunzipSync(readFileSync(path()), { finishFlush: constants.Z_SYNC_FLUSH }).toString().trimEnd().split('\n').map(line => JSON.parse(line) as Record<string, unknown>);
	const finish = async () => {
		await record.close();
		return lines();
	};
	return { record, path, lines, finish, onError, wait: (time: number) => { now += time; } };
}

const view = new Game(shuffledDeals([0, 0], below => below - 1)).view();
const snapshot: Snapshot = { type: 'snapshot', stage: { type: 'playing', round: 1, game: view }, seats: [], answered: {}, sealed: {}, remaining: null, open: false, audience: [], results: [] };
const seat: Seat = { user: 'u0', color: 0, pattern: 0, device: null, connection: 'c0', url: 'https://relay.example/c0', connected: true, away: false, ready: false, owner: true };
const hand: Hand = { time: 5, inputs: 2, at: null, card: null, reach: { x: 0, y: 0 }, ping: 1, jitter: 2, loss: 0 };

describe('MatchRecord', () => {
	test('writes the match, each round once and the winners with the time since the start', async () => {
		const { record, path, finish, wait, onError } = openRecord();
		wait(1.239);
		record.state(snapshot);
		record.state(snapshot);
		wait(10);
		record.state({ ...snapshot, stage: { type: 'playing', round: 2, game: view } });
		record.state({ ...snapshot, stage: { type: 'arranging', round: 2, game: view, winners: [1] } });
		const lines = await finish();
		expect(lines).toEqual([
			{ at: 0, type: 'match', game: 'nerts', startedAt: expect.any(String), seats: 2 },
			{ at: 1.24, type: 'round', round: 1, view },
			{ at: 11.24, type: 'round', round: 2, view },
			{ at: 11.24, type: 'ended', winners: [1] },
		]);
		expect(path()).toMatch(/\.jsonl\.gz$/);
		expect(statSync(path()).mode & 0o777).toBe(0o600);
		expect(onError).not.toHaveBeenCalled();
	});

	test('writes inputs, answers and events without naming users or connections', async () => {
		const { record, finish } = openRecord();
		record.input(0, 3, { type: 'turn' });
		record.state({ type: 'answer', connection: 'c0', input: 3, player: 0, events: [{ type: 'recycled', player: 0 }] });
		record.state({ type: 'refusal', connection: 'c0', input: 4, player: 0, reason: 'stale' });
		record.state({ type: 'events', events: [{ type: 'connected', player: 1, connected: false }] });
		record.state({ type: 'seats', seats: [seat, null] });
		record.state({ type: 'audience', audience: [{ user: 'friend', admitted: true }] });
		expect((await finish()).slice(1)).toEqual([
			{ at: 0, type: 'input', player: 0, input: 3, message: { type: 'turn' } },
			{ at: 0, type: 'accepted', player: 0, input: 3, events: [{ type: 'recycled', player: 0 }] },
			{ at: 0, type: 'refused', player: 0, input: 4, reason: 'stale' },
			{ at: 0, type: 'events', events: [{ type: 'connected', player: 1, connected: false }] },
			{ at: 0, type: 'seats', seats: [{ connected: true, ready: false }, null] },
		]);
	});

	test('can be read up to the last change of seats before it is closed', async () => {
		const { record, lines, finish } = openRecord();
		record.input(0, 0, { type: 'turn' });
		record.state({ type: 'seats', seats: [null, null] });
		await vi.waitFor(() => { expect(lines().map(({ type }) => type)).toEqual(['match', 'input', 'seats']); });
		await finish();
	});

	test('writes the seats only when who is connected or ready changes', async () => {
		const { record, finish } = openRecord();
		for (const seats of [[seat], [{ ...seat, color: 1 }], [{ ...seat, ready: true }], [{ ...seat, ready: true, away: true }], [seat]]) record.state({ type: 'seats', seats });
		expect((await finish()).slice(1).map(({ seats }) => seats)).toEqual([false, true, false].map(ready => [{ connected: true, ready }]));
	});

	test('writes a hand only when it changes and its connection every hundred samples', async () => {
		const { record, finish } = openRecord();
		const held: Hand = { ...hand, time: 7.127, at: { x: 0.12345, y: 0.5 }, card: 8, reach: { x: 0.00049, y: -0.25 }, ping: 12.345, jitter: NaN, loss: 0.123456 };
		record.hand(0, hand);
		record.hand(0, { ...hand, time: 6, reach: { x: 1, y: 1 } });
		record.hand(1, hand);
		for (let sample = 2; sample < 100; sample++) record.hand(0, held);
		expect((await finish()).slice(1)).toEqual([
			{ at: 0, type: 'hand', player: 0, sent: 5, inputs: 2, position: null, card: null, reach: null },
			{ at: 0, type: 'hand', player: 1, sent: 5, inputs: 2, position: null, card: null, reach: null },
			{ at: 0, type: 'hand', player: 0, sent: 7.13, inputs: 2, position: [0.123, 0.5], card: 8, reach: [0, -0.25] },
			{ at: 0, type: 'gauge', player: 0, sent: 7.13, ping: 12.35, jitter: null, loss: 0.1235 },
		]);
	});

	test('limits what each player can make it write and lets more through as time passes', async () => {
		const { record, finish, wait } = openRecord();
		const flood = (player: number) => { for (let index = 0; index < 100; index++) record.input(player, index, { type: 'turn' }); };
		flood(0);
		flood(1);
		for (let index = 0; index < 100; index++) record.state({ type: 'refusal', connection: 'c0', input: index, player: 0, reason: 'stale' });
		wait(500);
		flood(0);
		for (let index = 0; index < 100; index++) record.state({ type: 'answer', connection: 'c0', input: index, player: 0, events: [] });
		const lines = await finish();
		const count = (type: string, player: number) => lines.filter(line => line.type === type && line.player === player).length;
		expect([count('input', 0), count('input', 1), count('refused', 0), count('accepted', 0)]).toEqual([90, 60, 60, 90]);
	});

	test('ignores what comes after it is closed and can be closed twice', async () => {
		const { record, finish, onError } = openRecord();
		await finish();
		record.input(0, 0, { type: 'turn' });
		expect((await finish()).map(({ type }) => type)).toEqual(['match']);
		expect(onError).not.toHaveBeenCalled();
	});

	test('reports a file that cannot be written and still closes', async () => {
		const onError = vi.fn();
		const record = new MatchRecord(join(tmpdir(), 'games-missing', 'directory'), 'nerts', 2, onError);
		await record.close();
		expect(onError.mock.calls).toMatchObject([[{ code: 'ENOENT' }]]);
	});
});

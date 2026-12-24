/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { once } from 'node:events';
import { mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { ControlServer } from '@/games/ControlServer.js';
import { listRoom } from '@/games/listing.js';
import { RelayHost } from '@/games/RelayHost.js';
import { daifugo } from '@/games/daifugo/daifugo.js';
import { nerts } from '@/games/nerts/nerts.js';
import { GamesService } from '@/core/GamesService.js';
import type { Config } from '@/config.js';
import type { Room } from '@/games/Room.js';

const fail = () => { throw new Error('unexpected'); };
const openServerRelay = async (path: string) => {
	if (path !== 'games/server') throw new Error('relay refused');
	return { readUrl: fail, writeUrl: fail, close: async () => {}, lifetime: null };
};

async function listen(control: ControlServer) {
	const directory = mkdtempSync(join(tmpdir(), 'games-'));
	const socketPath = join(directory, 'sock');
	writeFileSync(socketPath, '');
	await control.listen(socketPath);
	onTestFinished(() => { rmSync(directory, { recursive: true }); });
	return { socketPath, service: new GamesService({ games: { socket: socketPath } } as Config) };
}

async function openHost(open: boolean) {
	let announcements = 0;
	const errors: unknown[] = [];
	const host = await RelayHost.open({ nerts, daifugo }, { open: openServerRelay, reach: fail }, fail, null, fail, () => { announcements++; });
	const control = new ControlServer(host, error => { errors.push(error); });
	onTestFinished(() => control.close());
	const seat = (room: Room, user: string) => {
		room.admit(user, `c:${user}`, () => '');
		room.attach(`c:${user}`);
	};
	const room = await host.create('room', 'nerts', 'u0', created => {
		seat(created, 'u0');
		created.receive('c:u0', 0, { type: 'settings', size: 2, open });
		created.detach('c:u0');
		return created;
	});
	if (room == null) throw new Error('unreachable');
	const enter = (user: string) => { seat(room, user); };
	const rooms = async (user: string) => {
		const response = await control.handle({ type: 'list' });
		return response.rooms.flatMap(entry => listRoom(entry, user) ?? []);
	};
	const counted = async (run: () => unknown) => {
		const before = announcements;
		await run();
		return announcements - before;
	};
	return { control, host, room, enter, rooms, counted, errors };
}

describe('ControlServer', () => {
	test('announces and lists an open room while it waits, and its match afterwards', async () => {
		const { control, room, enter, rooms, counted } = await openHost(true);
		expect(await rooms('u1')).toEqual([]);
		expect(await counted(() => enter('u0'))).toBe(1);
		expect(await rooms('u1')).toEqual([{ id: 'room', game: 'nerts', size: 2, users: ['u0'], started: false, seated: false, invited: false, joinable: true }]);
		expect(await counted(() => enter('u1'))).toBe(1);
		expect(await rooms('u2')).toMatchObject([{ joinable: false, started: false }]);
		expect(await rooms('u1')).toMatchObject([{ seated: true, started: false }]);
		expect(await counted(() => room.receive('c:u0', 0, { type: 'ready', ready: true }))).toBe(0);
		expect(await counted(() => room.receive('c:u1', 0, { type: 'ready', ready: true }))).toBe(1);
		expect(await rooms('u2')).toMatchObject([{ users: ['u0', 'u1'], started: true }]);
		expect(await counted(() => control.handle({ type: 'leave', user: 'u1', room: 'room', surrender: true }))).toBeGreaterThan(0);
		expect(await rooms('u2')).toMatchObject([{ users: ['u0'], started: false }]);
	});

	test('shows a room without free participation to everyone and lets only invited people join', async () => {
		const { control, enter, rooms, counted } = await openHost(false);
		enter('u0');
		expect(await rooms('friend')).toMatchObject([{ id: 'room', invited: false, joinable: false }]);
		expect(await control.handle({ type: 'invite', user: 'stranger', room: 'room', invitee: 'friend' })).toEqual({ type: 'noSuchRoom' });
		expect(await counted(() => control.handle({ type: 'invite', user: 'u0', room: 'room', invitee: 'friend' }))).toBe(1);
		expect(await counted(() => control.handle({ type: 'invite', user: 'u0', room: 'room', invitee: 'friend' }))).toBe(0);
		expect(await rooms('friend')).toMatchObject([{ id: 'room', invited: true, joinable: true }]);
		expect(await rooms('stranger')).toMatchObject([{ invited: false, joinable: false }]);
		expect(await rooms('u0')).toMatchObject([{ seated: true }]);
		expect(await counted(() => control.handle({ type: 'leave', user: 'u0', room: 'room', surrender: true }))).toBeGreaterThan(0);
		expect(await rooms('friend')).toEqual([]);
	});

	test('tells a new invitation from one to somebody who already knows the room', async () => {
		const { control, room, enter } = await openHost(true);
		enter('u0');
		const invite = (invitee: string) => control.handle({ type: 'invite', user: 'u0', room: 'room', invitee });
		expect(await invite('friend')).toEqual({ type: 'invited', game: 'nerts' });
		expect(await invite('friend')).toEqual({ type: 'done' });
		const leave = room.addSpectator('watcher');
		expect(await invite('watcher')).toEqual({ type: 'done' });
		leave();
		enter('u1');
		expect(await invite('u1')).toEqual({ type: 'done' });
		expect(await invite('other')).toEqual({ type: 'invited', game: 'nerts' });
	});

	test('hides a room nobody is connected to from everyone but its players', async () => {
		const { room, enter, rooms } = await openHost(true);
		enter('u0');
		room.detach('c:u0');
		expect(await rooms('u1')).toEqual([]);
		expect(await rooms('u0')).toMatchObject([{ seated: true, users: [] }]);
	});

	test('keeps a spectator in the audience while the request stays open', async () => {
		const { control, room } = await openHost(false);
		const { socketPath } = await listen(control);
		const watch = (id: string) => http.request({ socketPath, method: 'POST' }).end(JSON.stringify({ type: 'watch', user: 'friend', room: id }));
		const request = watch('room');
		await once(request, 'response');
		expect(room.snapshot().audience).toEqual([{ user: 'friend', admitted: false }]);
		request.destroy();
		await vi.waitFor(() => { expect(room.snapshot().audience).toEqual([]); });
		const [missing] = await once(watch('missing'), 'response') as [http.IncomingMessage];
		await once(missing.resume(), 'end');
	});

	test('leaves a running match only as a surrender', async () => {
		const { control, room, enter } = await openHost(true);
		enter('u0');
		enter('u1');
		for (const user of ['u0', 'u1']) room.receive(`c:${user}`, 0, { type: 'ready', ready: true });
		const leave = (user: string, surrender: boolean) => control.handle({ type: 'leave', user, room: 'room', surrender });
		expect(await leave('u1', false)).toEqual({ type: 'matchStarted' });
		expect(room.snapshot().stage.type).toBe('playing');
		expect(await leave('u1', true)).toEqual({ type: 'done' });
		expect(room.snapshot().stage).toMatchObject({ type: 'finished', winners: [0] });
	});

	test('leaves a match that is decided without a surrender', async () => {
		const { control, room, enter } = await openHost(true);
		enter('u0');
		enter('u1');
		for (const user of ['u0', 'u1']) room.receive(`c:${user}`, 0, { type: 'ready', ready: true });
		vi.spyOn(room, 'undecided', 'get').mockReturnValue(false);
		expect(await control.handle({ type: 'leave', user: 'u1', room: 'room', surrender: false })).toEqual({ type: 'done' });
		expect(room.seatedAs('u1')).toBeNull();
	});

	test('moves to another room without asking once the match is decided', async () => {
		const { control, host, room, enter } = await openHost(true);
		vi.spyOn(host.link, 'connect').mockResolvedValue();
		enter('u0');
		enter('u1');
		for (const user of ['u0', 'u1']) room.receive(`c:${user}`, 0, { type: 'ready', ready: true });
		expect(await control.handle({ type: 'create', game: 'nerts', user: 'u1', leaveOther: false })).toEqual({ type: 'seatedElsewhere', room: 'room' });
		vi.spyOn(room, 'undecided', 'get').mockReturnValue(false);
		expect(await control.handle({ type: 'create', game: 'nerts', user: 'u1', leaveOther: false })).toMatchObject({ type: 'created' });
	});

	test('keeps the seat in another room when the new seat cannot be opened', async () => {
		const { control, host, room, enter, errors } = await openHost(true);
		vi.spyOn(host.link, 'connect').mockResolvedValue();
		enter('u0');
		const other = await host.create('other', 'nerts', 'u1', created => {
			created.admit('u1', 'c:u1', () => '');
			return created;
		});
		const { service } = await listen(control);
		expect(await service.request({ type: 'join', user: 'u1', room: 'room', seat: true, barred: false, leaveOther: false })).toBeNull();
		expect(errors).toEqual([new Error('relay refused')]);
		expect(other?.seatedAs('u1')).toBe(0);
		expect(room.seatedAs('u1')).toBeNull();
	});

	test('answers the requests of the service through a socket only its owner can use', async () => {
		const { control, room, enter, errors } = await openHost(true);
		enter('u0');
		const { socketPath, service } = await listen(control);
		expect(statSync(socketPath).mode & 0o777).toBe(0o600);
		expect(await service.request({ type: 'list' })).toMatchObject({ type: 'rooms', rooms: [{ id: 'room', seated: ['u0'], vacant: true }] });
		expect(await service.request({ type: 'invite', user: 'u0', room: 'room', invitee: 'friend' })).toEqual({ type: 'invited', game: 'nerts' });
		const leave = service.watch('friend', 'room');
		await vi.waitFor(() => { expect(room.snapshot().audience).toEqual([{ user: 'friend', admitted: true }]); });
		leave();
		await vi.waitFor(() => { expect(room.snapshot().audience).toEqual([]); });
		expect(errors).toEqual([]);
	});

	test('stops answering and lets its spectators go when it closes', async () => {
		const { control, room } = await openHost(false);
		const { service } = await listen(control);
		service.watch('friend', 'room');
		await vi.waitFor(() => { expect(room.snapshot().audience).toEqual([{ user: 'friend', admitted: false }]); });
		await control.close();
		await vi.waitFor(() => { expect(room.snapshot().audience).toEqual([]); });
		expect(await service.request({ type: 'list' })).toBeNull();
	});

	test('leaves the socket of a server that took its path over when it closes', async () => {
		const [{ control }, { control: next, room, enter }] = [await openHost(true), await openHost(true)];
		enter('u0');
		const { socketPath, service } = await listen(control);
		await next.listen(`${socketPath}.next`);
		renameSync(`${socketPath}.next`, socketPath);
		await control.close();
		expect(await service.request({ type: 'invite', user: 'u0', room: room.id, invitee: 'friend' })).toEqual({ type: 'invited', game: 'nerts' });
	});

	test.each([['nonsense', SyntaxError], [JSON.stringify({ type: 'republish', user: 'u'.repeat(1024), room: 'room' }), RangeError]])('refuses a body that is malformed or too long', async (body, reason) => {
		const { control, errors } = await openHost(true);
		const { socketPath } = await listen(control);
		const [response] = await once(http.request({ socketPath, method: 'POST' }).end(body), 'response') as [http.IncomingMessage];
		expect(response.resume().statusCode).toBe(400);
		expect(errors).toEqual([expect.any(reason)]);
	});

	test('answers a request it fails at', async () => {
		const { control, host, errors } = await openHost(true);
		const { socketPath, service } = await listen(control);
		const failure = new Error('broken');
		vi.spyOn(host, 'get').mockImplementation(() => { throw failure; });
		const request = { type: 'republish', user: 'u0', room: 'room' } as const;
		const [response] = await once(http.request({ socketPath, method: 'POST' }).end(JSON.stringify(request)), 'response') as [http.IncomingMessage];
		expect(response.resume().statusCode).toBe(400);
		expect(await service.request(request)).toBeNull();
		expect(errors).toEqual([failure, failure]);
	});

	test('gives the service nothing when no server is configured or listening', async () => {
		for (const games of [undefined, { socket: join(tmpdir(), 'games-missing') }]) {
			const service = new GamesService({ games } as Config);
			expect(await service.request({ type: 'list' })).toBeNull();
			service.watch('u0', 'room')();
		}
	});
});

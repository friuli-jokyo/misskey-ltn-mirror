/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { EventEmitter } from 'node:events';
import { describe, expect, test, vi } from 'vitest';
import { GamesListingService } from '@/core/GamesListingService.js';
import { GamesChannel } from '@/server/api/stream/channels/games.js';
import type { CacheService } from '@/core/CacheService.js';
import { FeedService } from '@/core/FeedService.js';
import type { FeedPopulation } from '@/core/FeedService.js';
import type { GamesService } from '@/core/GamesService.js';
import type { RoleService } from '@/core/RoleService.js';
import type { UserEntityService } from '@/core/entities/UserEntityService.js';
import type { RoomEntry } from '@/games/listing.js';
import type Connection from '@/server/api/stream/Connection.js';

const entry = (id: string, users: string[]): RoomEntry => ({ id, game: 'nerts', size: 2, users, seated: users, invited: [], admitted: users, started: false, connected: true, open: true, vacant: true });

function serve(rooms: RoomEntry[], muting: string[] = [], denied: { play?: string[]; appear?: string[] } = {}) {
	const ids = (excluded: string[]) => ({ fetch: async () => new Set(excluded) });
	const request = vi.fn(async () => ({ type: 'rooms', rooms: [...rooms] }));
	const packMany = vi.fn(async (users: string[]) => users.filter(id => id !== 'deleted').map(id => ({ id })));
	const roleService = { getUserPolicies: async (id: string) => id !== 'deleted' ? { canPlayGames: denied.play?.includes(id) !== true, canAppearInFeed: denied.appear?.includes(id) !== true } : Promise.reject(new Error()) } as unknown as RoleService;
	const listing = new GamesListingService({ userMutingsCache: ids(muting), userBlockingCache: ids([]), userBlockedCache: ids([]) } as unknown as CacheService, { request } as unknown as GamesService, roleService, { packMany } as unknown as UserEntityService);
	const subscriber = new EventEmitter();
	const open = async (population: FeedPopulation | 'noSuchList', params = {}) => {
		const sent: string[][] = [];
		const connection = { user: { id: 'viewer' }, subscriber, sendMessageToWs: (_: string, { body }: { body: { id: string }[] }) => { sent.push(body.map(({ id }) => id)); } } as unknown as Connection;
		const channel = new GamesChannel({ id: 'channel', connection }, Object.create(FeedService.prototype, { gamesListingService: { value: listing }, population: { value: async () => population } }) as FeedService);
		return { accepted: channel.init(params), sent };
	};
	return { rooms, request, subscriber, open, listing };
}

describe('GamesChannel', () => {
	test('sends every room without a timeline and those of its people with one', async () => {
		const { open } = serve([entry('a', ['friend']), entry('b', ['stranger'])]);
		const [all, home, missing] = [await open(new Set()), await open(new Set(['friend']), { timeline: 'home' }), await open('noSuchList', { timeline: 'list' })];
		await vi.waitFor(() => { expect([all.sent, home.sent, missing.sent]).toEqual([[['a', 'b']], [['a']], [[]]]); });
	});

	test('refuses an unknown timeline', async () => {
		expect((await serve([]).open('everyone', { timeline: 'unknown' })).accepted).toBe(false);
	});

	test('asks once for all connections and stays silent while nothing differs', async () => {
		const { rooms, request, subscriber, open } = serve([entry('a', ['friend'])]);
		const viewers = await Promise.all([open('everyone'), open('everyone'), open(new Set(['friend']), { timeline: 'home' })]);
		await vi.waitFor(() => { expect(viewers.every(({ sent }) => sent.length === 1)).toBe(true); });
		request.mockClear();
		rooms.push(entry('b', ['stranger']));
		subscriber.emit('gamesStream', { type: 'changed' });
		await vi.waitFor(() => { expect(viewers[0].sent).toEqual([['a'], ['a', 'b']]); });
		expect(request).toHaveBeenCalledTimes(1);
		expect(viewers.map(({ sent }) => sent.length)).toEqual([2, 2, 1]);
	});

	test('needs somebody of the timeline who may appear in the feed, or the viewer', async () => {
		const { open } = serve([entry('a', ['hidden']), entry('b', ['hidden', 'friend']), entry('c', ['viewer'])], [], { appear: ['hidden', 'viewer'] });
		const [all, local, home] = [await open('everyone'), await open('everyone', { timeline: 'local' }), await open(new Set(['viewer', 'hidden']), { timeline: 'home' })];
		await vi.waitFor(() => { expect([all.sent, local.sent, home.sent]).toEqual([[['a', 'b', 'c']], [['b', 'c']], [['c']]]); });
	});

	test('offers no seat to somebody who may not play', async () => {
		const { listing } = serve([entry('a', ['friend'])], [], { play: ['viewer'] });
		expect(await listing.rooms('viewer', null)).toMatchObject([{ joinable: false }]);
		expect(await listing.rooms('other', null)).toMatchObject([{ joinable: true }]);
	});

	test('still lists the rooms when somebody in one is deleted', async () => {
		const { listing } = serve([entry('a', ['deleted', 'friend'])]);
		expect(await listing.rooms('viewer', null)).toMatchObject([{ id: 'a', users: [{ id: 'friend' }] }]);
	});

	test('leaves out a waiting room with a muted person', async () => {
		const { sent } = await serve([entry('a', ['friend']), entry('b', ['muted'])], ['muted']).open('everyone');
		await vi.waitFor(() => { expect(sent).toEqual([['a']]); });
	});
});

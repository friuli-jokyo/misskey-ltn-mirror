/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

process.env.NODE_ENV = 'test';

import { beforeAll, describe, expect, test } from 'vitest';
import { api, failedApiCall, post, role, signup, successfulApiCall } from '../utils.js';
import type * as Misskey from 'misskey-js';

type Request = Misskey.entities.FeedUpdatesRequest;

describe('feed/updates', () => {
	let viewer: Misskey.entities.SignupResponse;
	let friend: Misskey.entities.SignupResponse;
	let stranger: Misskey.entities.SignupResponse;
	let list: Misskey.entities.UserList;
	const ids: Record<string, string> = {};

	const createClip = async (user: Misskey.entities.SignupResponse, name: string, options: Partial<Misskey.entities.ClipsCreateRequest>) => {
		const { id: clipId } = await successfulApiCall({ endpoint: 'clips/create', parameters: { name, isPublic: true, ...options }, user });
		return clipId;
	};
	const clipNote = async (user: Misskey.entities.SignupResponse, clipId: string) => {
		const note = await post(user, { text: 'clipped' });
		await api('clips/add-note', { clipId, noteId: note.id }, user);
	};
	const createFlash = async (user: Misskey.entities.SignupResponse, title: string, options: Partial<Misskey.entities.FlashCreateRequest>) =>
		(await successfulApiCall({ endpoint: 'flash/create', parameters: { title, summary: '', script: '', permissions: [], ...options }, user })).id;
	const read = (request: Request, user = viewer) => successfulApiCall({ endpoint: 'feed/updates', parameters: request, user });
	const titles = async (request: Request, user = viewer) => (await read(request, user)).map(({ title }) => title);

	beforeAll(async () => {
		[viewer, friend, stranger] = [await signup({ username: 'viewer' }), await signup({ username: 'friend' }), await signup({ username: 'stranger' })];
		await api('following/create', { userId: friend.id }, viewer);
		list = await successfulApiCall({ endpoint: 'users/lists/create', parameters: { name: 'list' }, user: viewer });
		await api('users/lists/push', { listId: list.id, userId: stranger.id }, viewer);

		ids.clip = await createClip(friend, 'friend clip', { isShownInFeed: true });
		await clipNote(friend, ids.clip);
		await clipNote(friend, await createClip(friend, 'unset clip', {}));
		await clipNote(friend, await createClip(friend, 'private clip', { isPublic: false, isShownInFeed: true }));
		await createClip(friend, 'empty clip', { isShownInFeed: true });
		ids.flash = await createFlash(stranger, 'stranger play', { isShownInFeed: true });
		await createFlash(stranger, 'unset play', {});
		await createFlash(stranger, 'private play', { visibility: 'private', isShownInFeed: true });
		ids.page = (await successfulApiCall({ endpoint: 'pages/create', parameters: { title: 'friend page', name: 'friend-page', content: [], variables: [], script: '', isShownInFeed: true }, user: friend })).id;
		await createFlash(viewer, 'own play', { isShownInFeed: true });
	}, 1000 * 60);

	test('the timeline bounds whose updates are listed', async () => {
		expect(await titles({ timeline: 'home' })).toEqual(['friend page', 'friend clip']);
		for (const timeline of ['local', 'social', 'global'] as const) expect(await titles({ timeline })).toEqual(['friend page', 'stranger play', 'friend clip']);
		expect(await titles({ timeline: 'list', listId: list.id })).toEqual(['stranger play']);
	});

	test('describes each update', async () => {
		expect(await read({ timeline: 'local' })).toMatchObject([
			{ type: 'page', id: ids.page, name: 'friend-page', user: { id: friend.id } },
			{ type: 'flash', id: ids.flash, name: null, user: { id: stranger.id } },
			{ type: 'clip', id: ids.clip, name: null, user: { id: friend.id } },
		]);
	});

	test('continues from the last update', async () => {
		const seen: string[] = [];
		let cursor = {};
		for (let i = 0; i < 4; i++) {
			const [update] = await read({ timeline: 'local', limit: 1, ...cursor });
			if (update == null) break;
			seen.push(update.title);
			cursor = { untilDate: Date.parse(update.updatedAt), untilId: update.id };
		}
		expect(seen).toEqual(['friend page', 'stranger play', 'friend clip']);
	});

	test('refuses a list of somebody else', async () => {
		for (const request of [{ timeline: 'list', listId: list.id }, { timeline: 'list' }] satisfies Request[]) {
			await failedApiCall({ endpoint: 'feed/updates', parameters: request, user: friend }, { status: 400, code: 'NO_SUCH_LIST', id: '0ef5ea58-88ed-4578-b1c3-1823b3d82343' });
		}
	});

	test('moves an updated item to the front and drops one whose setting is turned off', async () => {
		await clipNote(friend, ids.clip);
		await expect.poll(() => titles({ timeline: 'home' })).toEqual(['friend clip', 'friend page']);
		await successfulApiCall({ endpoint: 'clips/update', parameters: { clipId: ids.clip, name: 'friend clip', isShownInFeed: false }, user: friend });
		await api('pages/update', { pageId: ids.page, isShownInFeed: false }, friend);
		await api('flash/update', { flashId: ids.flash, isShownInFeed: false }, stranger);
		expect(await titles({ timeline: 'local' })).toEqual([]);
		await successfulApiCall({ endpoint: 'clips/update', parameters: { clipId: ids.clip, name: 'renamed' }, user: friend });
		expect(await successfulApiCall({ endpoint: 'clips/show', parameters: { clipId: ids.clip }, user: friend })).toMatchObject({ name: 'renamed', isPublic: true, isShownInFeed: false });
		await api('flash/update', { flashId: ids.flash, isShownInFeed: true }, stranger);
	});

	test('keeps the time of an item whose setting alone is changed', async () => {
		const [before] = await read({ timeline: 'local' });
		for (const isShownInFeed of [false, true]) {
			await api('flash/update', { flashId: ids.flash, title: 'stranger play', isShownInFeed }, stranger);
			await api('pages/update', { pageId: ids.page, title: 'friend page', content: [], variables: [], isShownInFeed }, friend);
		}
		const [page, play] = await read({ timeline: 'local' });
		expect(play).toEqual(before);
		expect(page.title).toBe('friend page');
		await api('pages/update', { pageId: ids.page, title: 'renamed page' }, friend);
		expect(await titles({ timeline: 'local' })).toEqual(['renamed page', 'stranger play']);
		await api('pages/update', { pageId: ids.page, isShownInFeed: false }, friend);
	});

	test('fills a page past somebody who may not appear in the feed', async () => {
		await api('pages/update', { pageId: ids.page, isShownInFeed: true }, friend);
		expect(await titles({ timeline: 'local' })).toEqual(['renamed page', 'stranger play']);
		const denied = await role(viewer, {}, { canAppearInFeed: { priority: 1, useDefault: false, value: false } });
		await api('admin/roles/assign', { roleId: denied.id, userId: friend.id }, viewer);
		await expect.poll(() => titles({ timeline: 'local', limit: 1 })).toEqual(['stranger play']);
		expect(await titles({ timeline: 'home' })).toEqual([]);
		await api('admin/roles/unassign', { roleId: denied.id, userId: friend.id }, viewer);
		await expect.poll(() => titles({ timeline: 'local', limit: 1 })).toEqual(['renamed page']);
		await api('pages/update', { pageId: ids.page, isShownInFeed: false }, friend);
	});

	test.each(['canCreateGameRoom', 'canPlayGames'])('refuses to create a room without %s', async policy => {
		const create = () => api('games/create', { game: 'nerts' }, friend).then(({ body }) => (body as unknown as { error: { code: string } }).error.code);
		expect(await create()).toBe('UNAVAILABLE');
		const denied = await role(viewer, {}, { [policy]: { priority: 1, useDefault: false, value: false } });
		await api('admin/roles/assign', { roleId: denied.id, userId: friend.id }, viewer);
		await expect.poll(create).toBe('ROLE_PERMISSION_DENIED');
		await api('admin/roles/unassign', { roleId: denied.id, userId: friend.id }, viewer);
		await expect.poll(create).toBe('UNAVAILABLE');
	});

	test('leaves out muted people', async () => {
		expect(await titles({ timeline: 'local' })).toEqual(['stranger play']);
		await api('mute/create', { userId: stranger.id }, viewer);
		await expect.poll(() => titles({ timeline: 'local' })).toEqual([]);
	});
});

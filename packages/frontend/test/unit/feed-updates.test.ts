/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { createApp, defineComponent, KeepAlive, h, nextTick, ref } from 'vue';
import { useFeedUpdates } from '@/composables/use-feed-updates.js';
import { closeFeedRoom, closeFeedUpdate, feedUpdatePath, isFeedRoomClosed } from '@/utility/feed.js';
import type { FeedUpdate } from '@/utility/feed.js';

const { misskeyApi } = vi.hoisted(() => ({ misskeyApi: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi }));

const update = (index: number, prefix: string): FeedUpdate => ({ type: 'clip', id: `${prefix}${index}`, title: `${index}`, name: null, updatedAt: new Date(1e12 - index).toISOString(), user: { username: 'friend' } } as FeedUpdate);

function open(updates: FeedUpdate[]) {
	misskeyApi.mockImplementation(async (_: string, { limit, untilDate }: { limit: number; untilDate?: number }) => updates.filter(({ updatedAt }) => untilDate == null || Date.parse(updatedAt) < untilDate).slice(0, limit));
	let feed!: ReturnType<typeof useFeedUpdates>;
	const Feed = defineComponent({ setup: () => { feed = useFeedUpdates({ timeline: 'home' }); return () => null; } });
	const shown = ref(true);
	const app = createApp(defineComponent({ setup: () => () => h(KeepAlive, () => shown.value ? h(Feed) : null) }));
	app.mount(window.document.createElement('div'));
	onTestFinished(() => { app.unmount(); });
	return { shown, titles: () => feed.updates.value.map(({ title }) => Number(title)), feed };
}

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => from + index);

describe('useFeedUpdates', () => {
	beforeEach(() => { misskeyApi.mockReset(); });

	test('reads page by page until the end', async () => {
		const { titles, feed } = open(range(0, 45).map(index => update(index, 'a')));
		await vi.waitFor(() => { expect(titles()).toEqual(range(0, 20)); });
		await feed.more();
		await feed.more();
		expect(titles()).toEqual(range(0, 45));
		expect(feed.cursor.value).toBeNull();
		await feed.more();
		expect(misskeyApi).toHaveBeenCalledTimes(3);
	});

	test('reads on past a page that is opened already', async () => {
		const updates = range(0, 25).map(index => update(index, 'b'));
		for (const { id, updatedAt } of updates.slice(0, 22)) closeFeedUpdate(id, updatedAt);
		const { titles } = open(updates);
		await vi.waitFor(() => { expect(titles()).toEqual([22, 23, 24]); });
	});

	test('ends when everything is opened', async () => {
		const updates = range(0, 20).map(index => update(index, 'c'));
		for (const { id, updatedAt } of updates) closeFeedUpdate(id, updatedAt);
		const { titles } = open(updates);
		await vi.waitFor(() => { expect(misskeyApi).toHaveBeenCalledTimes(2); });
		await nextTick();
		expect(titles()).toEqual([]);
		expect(misskeyApi).toHaveBeenCalledTimes(2);
	});

	test('drops an opened update at once and shows it again after a newer one', async () => {
		const updates = [update(5, 'd'), update(6, 'd')];
		const { titles, shown } = open(updates);
		await vi.waitFor(() => { expect(titles()).toEqual([5, 6]); });
		closeFeedUpdate(updates[0].id, updates[0].updatedAt);
		expect(titles()).toEqual([6]);
		shown.value = false;
		await nextTick();
		updates.unshift({ ...updates[0], updatedAt: new Date(1e12).toISOString() });
		updates.splice(1, 1);
		shown.value = true;
		await vi.waitFor(() => { expect(titles()).toEqual([5, 6]); });
	});
});

test('feedUpdatePath leads to the updated item', () => {
	const item = update(0, 'e');
	expect(feedUpdatePath(item)).toBe('/clips/e0');
	expect(feedUpdatePath({ ...item, type: 'flash' })).toBe('/play/e0');
	expect(feedUpdatePath({ ...item, type: 'page', name: 'note' })).toBe('/@friend/pages/note');
});

test('closeFeedRoom closes only that room', () => {
	closeFeedRoom('room');
	expect([isFeedRoomClosed('room'), isFeedRoomClosed('other')]).toEqual([true, false]);
});

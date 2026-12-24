/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { computed, onActivated, onDeactivated, onMounted, shallowRef } from 'vue';
import type * as Misskey from 'misskey-js';
import type { ComputedRef, ShallowRef } from 'vue';
import type { FeedUpdate } from '@/utility/feed.js';
import { isFeedUpdateClosed } from '@/utility/feed.js';
import { misskeyApi } from '@/utility/misskey-api.js';

const LIMIT = 20;

type Cursor = { untilDate: number; untilId: string };

export function useFeedUpdates(source: Pick<Misskey.entities.FeedUpdatesRequest, 'timeline' | 'listId'>): { updates: ComputedRef<FeedUpdate[]>; cursor: Readonly<ShallowRef<Cursor | null>>; more: () => Promise<void>; reload: () => Promise<void> } {
	const loaded = shallowRef<FeedUpdate[]>([]);
	const cursor = shallowRef<Cursor | null>(null);
	let generation = 0;
	let away = false;

	async function read(from: Cursor | null, preceding: FeedUpdate[]) {
		const current = ++generation;
		cursor.value = null;
		let until = from;
		let updates = preceding;
		do {
			const page: FeedUpdate[] = await misskeyApi('feed/updates', { ...source, limit: LIMIT, ...until }).catch(() => []);
			if (current !== generation) return;
			updates = [...updates, ...page.filter(update => !isFeedUpdateClosed(update))];
			const last = page.at(-1);
			until = page.length === LIMIT && last != null ? { untilDate: Date.parse(last.updatedAt), untilId: last.id } : null;
		} while (until != null && updates.length === preceding.length);
		loaded.value = updates;
		cursor.value = until;
	}

	async function more() {
		if (cursor.value != null) await read(cursor.value, loaded.value);
	}

	const reload = () => read(null, []);

	onMounted(reload);
	onDeactivated(() => { away = true; });
	onActivated(() => {
		if (away) void reload();
		away = false;
	});

	return { updates: computed(() => loaded.value.filter(update => !isFeedUpdateClosed(update))), cursor, more, reload };
}

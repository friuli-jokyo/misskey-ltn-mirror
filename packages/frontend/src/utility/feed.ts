/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { shallowReactive } from 'vue';
import type * as Misskey from 'misskey-js';
import { miLocalStorage } from '@/local-storage.js';

export type FeedUpdate = Misskey.entities.FeedUpdatesResponse[number];

const closed = shallowReactive(new Map<string, string>());

function closedAt(id: string): string | null {
	return closed.get(id) ?? miLocalStorage.getItem(`feedClosedItem:${id}`);
}

function close(id: string, at: string): void {
	closed.set(id, at);
	miLocalStorage.setItem(`feedClosedItem:${id}`, at);
}

export function closeFeedUpdate(id: string, updatedAt: string): void {
	close(id, updatedAt);
}

export function closeFeedRoom(id: string): void {
	close(id, new Date().toISOString());
}

export function isFeedRoomClosed(id: string): boolean {
	return closedAt(id) != null;
}

export function isFeedUpdateClosed({ id, updatedAt }: Pick<FeedUpdate, 'id' | 'updatedAt'>): boolean {
	const at = closedAt(id);
	return at != null && Date.parse(updatedAt) <= Date.parse(at);
}

export function feedUpdatePath({ type, id, name, user }: FeedUpdate): string {
	switch (type) {
		case 'clip': return `/clips/${id}`;
		case 'flash': return `/play/${id}`;
		case 'page': return `/@${user.username}/pages/${name}`;
	}
}

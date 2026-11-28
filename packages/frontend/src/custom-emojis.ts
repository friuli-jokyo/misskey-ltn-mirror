/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { shallowRef, computed, markRaw, watch } from 'vue';
import * as Misskey from 'misskey-js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { get, set } from '@/utility/idb-proxy.js';

const storageCache = await get('emojis');
export const customEmojis = shallowRef<Misskey.entities.EmojiSimple[]>(Array.isArray(storageCache) ? storageCache : []);
export const customEmojiCategories = computed<[ ...string[], null ]>(() => {
	const categories = new Set<string>();
	for (const emoji of customEmojis.value) {
		if (emoji.category && emoji.category !== 'null') {
			categories.add(emoji.category);
		}
	}
	return markRaw([...Array.from(categories), null]);
});

export const customEmojisMap = new Map<string, Misskey.entities.EmojiSimple>();
watch(customEmojis, emojis => {
	customEmojisMap.clear();
	for (const emoji of emojis) {
		customEmojisMap.set(emoji.name, emoji);
	}
}, { immediate: true });

const storageIdCache = await get('emojiIds');
export const customEmojiIdsByCode = new Map<string, string>(Array.isArray(storageIdCache) ? storageIdCache : []);
export const customEmojiCodesById = new Map<string, string>();

function rebuildCodesById() {
	customEmojiCodesById.clear();
	for (const [code, id] of customEmojiIdsByCode) customEmojiCodesById.set(id, code);
}

rebuildCodesById();

export async function fetchCustomEmojis(force = false, accountId: string | null = null) {
	const now = Date.now();

	if (!force && (await get('emojisAccountId') ?? null) === accountId) {
		const lastFetchedAt = await get('lastEmojisFetchedAt');
		if (lastFetchedAt && (now - lastFetchedAt) < 1000 * 60 * 60) return;
	}

	const packs = await misskeyApi('expressions/packs/usable', {});

	const emojis: Misskey.entities.EmojiSimple[] = [];
	const ids: [string, string][] = [];
	for (const pack of packs) {
		for (const emoji of pack.emojis ?? []) {
			if (emoji.userCode == null) continue;
			emojis.push({
				name: emoji.userCode,
				aliases: emoji.aliases,
				category: pack.name !== '' ? pack.name : null,
				url: emoji.url,
				localOnly: emoji.localOnly || undefined,
				isSensitive: emoji.isSensitive || undefined,
				conspicuousScale: emoji.conspicuousScale === 1 ? undefined : emoji.conspicuousScale,
				roleIdsThatCanBeUsedThisEmojiAsReaction: emoji.roleIdsThatCanBeUsedThisEmojiAsReaction.length > 0 ? emoji.roleIdsThatCanBeUsedThisEmojiAsReaction : undefined,
			});
			ids.push([emoji.userCode, emoji.id]);
		}
	}

	customEmojiIdsByCode.clear();
	for (const [code, id] of ids) customEmojiIdsByCode.set(code, id);
	rebuildCodesById();
	customEmojis.value = emojis;
	set('emojis', emojis);
	set('emojiIds', ids);
	set('emojisAccountId', accountId);
	set('lastEmojisFetchedAt', now);
}

let cachedTags: string[] | null = null;
export function getCustomEmojiTags() {
	if (cachedTags) return cachedTags;

	const tags = new Set<string>();
	for (const emoji of customEmojis.value) {
		for (const tag of emoji.aliases) {
			tags.add(tag);
		}
	}
	const res = Array.from(tags);
	cachedTags = res;
	return res;
}

const localCustomEmojiKeyRegexp = /^:([\w+-]+)(?:@\.)?:$/;

export function toStoredEmojiKey(key: string): string {
	const match = key.match(localCustomEmojiKeyRegexp);
	if (match == null) return key;
	if (match[1].startsWith('_')) return `:${match[1]}:`;
	const id = customEmojiIdsByCode.get(match[1]);
	return id != null ? `:_${id}:` : key;
}

export function toWrittenEmojiKey(key: string): string {
	const match = key.match(localCustomEmojiKeyRegexp);
	if (match == null || !match[1].startsWith('_')) return key;
	const code = customEmojiCodesById.get(match[1].slice(1));
	return code != null ? `:${code}:` : `:${match[1]}:`;
}

export function getUsableCustomEmoji(name: string): Misskey.entities.EmojiSimple | undefined {
	if (name.startsWith('_')) {
		const code = customEmojiCodesById.get(name.slice(1));
		if (code != null) return customEmojisMap.get(code);
	}
	return customEmojisMap.get(name);
}

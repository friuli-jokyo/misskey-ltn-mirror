/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { toStoredEmojiKey } from '@/custom-emojis.js';
import { prefer } from '@/preferences.js';
import { store } from '@/store.js';

function convert(keys: string[]): string[] {
	return [...new Set(keys.map(toStoredEmojiKey))];
}

function changed(before: string[], after: string[]): boolean {
	return before.length !== after.length || before.some((x, i) => x !== after[i]);
}

export function migrateEmojiPrefsToIds() {
	const palettes = prefer.s.emojiPalettes;
	const migratedPalettes = palettes.map(palette => ({ ...palette, emojis: convert(palette.emojis) }));
	if (palettes.some((palette, i) => changed(palette.emojis, migratedPalettes[i].emojis))) {
		prefer.commit('emojiPalettes', migratedPalettes);
	}

	const muting = prefer.s.mutingEmojis;
	const migratedMuting = convert(muting);
	if (changed(muting, migratedMuting)) prefer.commit('mutingEmojis', migratedMuting);

	const recents = store.s.recentlyUsedEmojis;
	const migratedRecents = convert(recents);
	if (changed(recents, migratedRecents)) store.set('recentlyUsedEmojis', migratedRecents);
}

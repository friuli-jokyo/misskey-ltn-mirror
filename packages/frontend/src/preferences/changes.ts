/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { PREF_DEF } from './def.js';

export type PrefChangeKey = Exclude<keyof typeof PREF_DEF, 'widgets' | 'deck.profile' | 'aiChanMode' | 'game.dropAndFusion' | 'showReactionsCount' | 'reportError' | 'deck.profiles'>;

export type PrefChangeKind = 'added' | 'defaultChanged';

export const PREF_CHANGES: {
	version: string;
	added?: PrefChangeKey[];
	defaultChanged?: PrefChangeKey[];
}[] = [{
	version: '2026.11.1-ltn.29149',
	added: ['autoplayEmbededPlayerOfUrlPreview', 'expandUrlPreviewAutomatically'],
}];

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { ListedRoom } from '@/utility/games/room-listing.js';
import { i18n } from '@/i18n.js';

export function gameTitle(game: ListedRoom['game']): string {
	switch (game) {
		case 'nerts': return i18n.ts._nerts.nerts;
		case 'daifugo': return i18n.ts._daifugo.daifugo;
	}
}

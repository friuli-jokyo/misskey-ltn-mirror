/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { DESIGNS, DaifugoMatch, SIZES, decodeInput } from 'misskey-games/daifugo/index.js';
import type { Game } from '../Game.js';

export const daifugo = {
	name: 'daifugo',
	sizes: SIZES,
	designs: DESIGNS,
	decodeInput,
	start: (seats, random) => new DaifugoMatch(seats, random),
} as const satisfies Game;

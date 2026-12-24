/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { DESIGNS, SIZES, decodeMove } from 'misskey-games/nerts/index.js';
import { NertsMatch } from './NertsMatch.js';
import type { Game } from '../Game.js';

export const nerts = {
	name: 'nerts',
	sizes: SIZES,
	designs: DESIGNS,
	decodeInput: decodeMove,
	start: (seats, random) => new NertsMatch(seats, random),
} as const satisfies Game;

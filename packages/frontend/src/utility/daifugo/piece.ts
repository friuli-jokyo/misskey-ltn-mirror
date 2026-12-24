/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { cardSuit, isJoker } from 'misskey-games/daifugo/index.js';
import type { Card } from 'misskey-games/daifugo/index.js';
import type { Motion } from '@/utility/tabletop/motion.js';
import type { Piece as TabletopPiece } from '@/utility/tabletop/piece.js';
import type { Spot } from '@/utility/tabletop/shapes.js';
import { createPiece as createTabletopPiece } from '@/utility/tabletop/piece.js';

export type Placement =
	| { type: 'resting' }
	| { type: 'claimed'; spot: () => Spot }
	| { type: 'gripped'; offset: { x: Motion; y: Motion } };
export type Piece = TabletopPiece & { id: Card | null; placement: Placement };

export const RESTING: Placement = { type: 'resting' };
const BACK_COLOR = 1;
const RANKS = 13;
const SUITED = 52;
const JOKER = 16;

export const createPiece = (): Piece => ({ ...createTabletopPiece(BACK_COLOR), id: null, placement: RESTING });

export function identify(piece: Piece, id: Card): void {
	piece.id = id;
	piece.face = isJoker(id) ? { suit: id - SUITED, rank: JOKER } : { suit: cardSuit(id), rank: id % RANKS + 1 };
	piece.up = true;
}

export function hide(piece: Piece): void {
	piece.id = null;
	piece.up = false;
}

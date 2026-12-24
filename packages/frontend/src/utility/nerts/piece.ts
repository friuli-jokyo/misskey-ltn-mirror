/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { cardRank, cardSuit } from 'misskey-games/nerts/index.js';
import type { Point } from 'misskey-games';
import type { Card } from 'misskey-games/nerts/index.js';
import type { Piece as TabletopPiece, Pose } from '@/utility/tabletop/piece.js';
import { UNIT } from '@/utility/tabletop/card-design.js';
import { EDGE, createPiece as createTabletopPiece } from '@/utility/tabletop/piece.js';

export type Placement =
	| { type: 'resting' }
	| { type: 'claimed' | 'knocked' | 'released' | 'paying'; at: Partial<Pose> }
	| { type: 'held'; player: number }
	| { type: 'gripped'; offset: Point };
export type Piece = TabletopPiece & { id: Card | null; placement: Placement; claim: number | null; toss: Point | null };

export const RESTING: Placement = { type: 'resting' };
export const HOVER = 24 * UNIT;

export const isHovering = ({ placement }: Piece): boolean => 'at' in placement;

export const uppermost = (pieces: Piece[]): Piece | null => pieces.at(-1) ?? null;

export const createPiece = (owner: number): Piece => ({ ...createTabletopPiece(owner), id: null, placement: RESTING, claim: null, toss: null });

export function identify(piece: Piece, id: Card): void {
	piece.id = id;
	piece.face = { suit: cardSuit(id), rank: cardRank(id) };
	piece.up = true;
}

export function hide(piece: Piece): void {
	piece.id = null;
	piece.up = false;
}

export function expose(piece: Piece): void {
	if (piece.pose.phi >= EDGE) piece.face = null;
	piece.up = true;
}

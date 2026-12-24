/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Seat } from 'misskey-games';
import type { Board } from './board.js';
import type { Piece } from './piece.js';
import type { CardShape, Slot } from '@/utility/tabletop/shapes.js';
import { drawStack } from '@/utility/tabletop/cards.js';
import { LAYERS, POSE_KEYS, isFaceDown } from '@/utility/tabletop/piece.js';

const { abs, min, max } = Math;

const LAYER_SPAN = 1e4;

export function drawCards(board: Board, seats: (Seat | null)[], open: number): CardShape[] {
	const { w, h } = board.layout;
	const spots = board.spots();
	const slots = spots.filter(({ pieces }) => pieces.every(piece => piece.live || piece.placement.type === 'gripped')).map(({ x, y, river }): Slot => ({ kind: 'slot', x, y, w, h, opacity: river ? open : 1 }));
	const layers = new Map<Piece, number>();
	for (const { pieces } of spots) {
		let below: number = LAYERS.settled;
		for (const piece of pieces) {
			const layer = max(piece.placement.type === 'gripped' ? LAYERS.gripped : piece.placement.type !== 'resting' ? LAYERS.flying : piece.live ? piece.layer : LAYERS.settled, below);
			layers.set(piece, layer);
			if (layer === LAYERS.turning) below = LAYERS.turning;
		}
	}
	const orders = new Map<Piece, number>();
	const downward = (a: Piece, b: Piece) => (orders.get(b) ?? 0) - (orders.get(a) ?? 0);
	const ordered = board.pieces().map((piece, index) => {
		const layer = layers.get(piece) ?? LAYERS.settled;
		const beforeEdge = layer === LAYERS.turning && isFaceDown(piece.pose) === piece.up;
		orders.set(piece, beforeEdge ? LAYERS.rising * LAYER_SPAN - index : layer * LAYER_SPAN + index);
		return piece;
	}).sort(downward);
	const seen = new Set<string>();
	const hidden = new Set<Piece>();
	for (const piece of ordered) {
		const key = POSE_KEYS.map(name => piece.pose[name].toFixed(name === 'x' || name === 'y' ? 1 : 3)).join();
		if (seen.has(key)) hidden.add(piece);
		else seen.add(key);
	}
	const shade = ({ pose }: Piece) => min(spots.reduce((sum, { x, y, lock }) => sum + (lock?.x ?? 0) * max(1 - abs(pose.x - x) / w, 0) * max(1 - abs(pose.y - y) / h, 0), 0), 1);
	const drawings = new Map(spots.flatMap(({ pieces }) => drawStack(board, pieces.toSorted(downward).reverse(), shade, seats)).map(drawing => [drawing.piece, drawing]));
	return [...slots, ...ordered.reverse().flatMap(piece => {
		const drawing = drawings.get(piece);
		if (drawing == null) return [];
		return [...(drawing.shadow != null ? [drawing.shadow] : []), ...(hidden.has(piece) ? [] : [drawing.card])];
	})];
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { nearness } from './layout.js';
import type { Board } from './board.js';
import type { Piece } from './piece.js';
import type { CardShape, PlayingCard, Shadow } from '@/utility/tabletop/shapes.js';
import { ASPECT } from '@/utility/tabletop/card-design.js';
import { drawStack } from '@/utility/tabletop/cards.js';
import { smooth } from '@/utility/tabletop/motion.js';
import { LAYERS, POSE_KEYS } from '@/utility/tabletop/piece.js';

const { abs, cos, max, min, sin } = Math;

const RAISED = 0.125;
const LAYER_SPAN = 1e4;
const AGREED = 0.125;

const unshaded = (): number => 0;

function columns(field: Piece[][]): Piece[][] {
	const longest = max(0, ...field.map(({ length }) => length));
	return Array.from({ length: longest }, (_, index) => field.flatMap(pieces => pieces.at(index) ?? []));
}

function fanContact(w: number, { pose: lower }: Piece, { pose: upper }: Piece): PlayingCard['contact'] {
	const size = w * nearness(lower.lift);
	const across = cos(upper.angle);
	const along = sin(upper.angle);
	const dx = (lower.x - upper.x) / size;
	const dy = (lower.y - upper.y) / size;
	const x = dx * across + dy * along;
	const y = dy * across - dx * along;
	const apart = abs(upper.lift - lower.lift) + abs(upper.phi - lower.phi) + abs(upper.angle - lower.angle);
	const overlap = min(max(min(1 - abs(x), ASPECT - abs(y)) * 8, 0), 1);
	return { x, y, angle: lower.angle - upper.angle, strength: overlap * (1 - smooth(min(max(apart - AGREED, 0) * 4, 1))) };
}

export function drawCards(board: Board): { cards: CardShape[]; raised: (PlayingCard | Shadow)[] } {
	const { own, blind, discards, hands, field, viewer, layout } = board;
	const isRaised = (piece: Piece) => own.includes(piece) || piece.pose.lift > RAISED;
	const stacks = [blind, discards, ...hands.filter((_, player) => player !== viewer), ...columns(field)].map(pieces => pieces.filter(piece => !isRaised(piece)));
	const order = new Map([...blind, ...discards, ...hands.flat(), ...field.flat()].map((piece, index) => [piece, (piece.live ? piece.layer : LAYERS.settled) * LAYER_SPAN + index]));
	const upward = (a: Piece, b: Piece) => order.get(a)! - order.get(b)!;
	const drawings = new Map(stacks.flatMap(pieces => drawStack(board, pieces.toSorted(upward), unshaded, [])).map(drawing => [drawing.piece, drawing]));
	const seen = new Set<string>();
	const hidden = new Set<Piece>();
	const lying = [...drawings.keys()].sort(upward);
	for (const piece of lying.toReversed()) {
		const key = POSE_KEYS.map(name => piece.pose[name].toFixed(name === 'x' || name === 'y' ? 1 : 3)).join();
		if (seen.has(key)) hidden.add(piece);
		else seen.add(key);
	}
	const { held } = board;
	const flying = board.pieces.filter(piece => isRaised(piece) && !held.includes(piece)).sort((a, b) => Number(a.placement.type === 'gripped') - Number(b.placement.type === 'gripped') || upward(a, b));
	const raised = [...held, ...flying].flatMap((piece, index) => {
		const [{ card, shadow }] = drawStack(board, [piece], unshaded, []);
		const beneath = index < held.length ? held.at(index - 1) : null;
		const shown = beneath != null && index > 0 ? { ...card, contact: fanContact(layout.w, beneath, piece) } : card;
		return [...(shadow != null ? [shadow] : []), shown];
	});
	return {
		cards: lying.flatMap(piece => {
			const { card, shadow } = drawings.get(piece)!;
			return [...(shadow != null ? [shadow] : []), ...(hidden.has(piece) ? [] : [card])];
		}),
		raised,
	};
}

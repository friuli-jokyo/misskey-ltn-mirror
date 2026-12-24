/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { ASPECT, UNIT } from './card-design.js';
import { smooth } from './motion.js';
import { isFaceDown } from './piece.js';
import { LOCK_DIM, SUITS, fade, mix, tint } from './shapes.js';
import type { Point, Seat } from 'misskey-games';
import type { Piece, Pose } from './piece.js';
import type { PlayingCard, Posture, Shadow, Side } from './shapes.js';

const { PI, abs, min, max, sin, cos, hypot } = Math;

type CardSize = { w: number; h: number };
type Link = Point & { bond: number };
type CardDrawing<T extends Piece> = { piece: T; card: PlayingCard; shadow: Shadow | null };

export const REST = 4 * UNIT;
const BUNDLE_LIFT = 8 * UNIT;
const ALIGNED = 2 * UNIT;

function link(w: number, lower: Posture, upper: Posture): Link {
	const across = cos(upper.angle);
	const along = sin(upper.angle);
	const dx = (upper.x - lower.x) / w;
	const dy = (upper.y - lower.y) / w;
	const x = dx * across + dy * along;
	const y = dy * across - dx * along;
	const apart = abs(upper.lift - lower.lift) + abs(upper.tiltX - lower.tiltX) + abs(upper.tiltY - lower.tiltY) + abs(upper.angle - lower.angle);
	const overlap = min(max(min(1 - abs(x), ASPECT - abs(y)) * 8, 0), 1);
	const askew = smooth(min(min(abs(x), abs(y)) / ALIGNED, 1));
	return { x, y, bond: overlap * (1 - askew) * (1 - smooth(min(max(apart - 2 * REST, 0) * 4, 1))) };
}

function joinEnds(links: Link[]): Point[] {
	const ends: Point[] = [];
	for (const { x, y, bond } of links) {
		const before = ends.at(-1) ?? { x: 0, y: 0 };
		ends.push({ x: bond * (before.x + x), y: bond * (before.y + y) });
	}
	return ends;
}

function readPosture({ phi, ...posture }: Pose, faceDown: boolean): Posture {
	return { ...posture, tiltX: posture.tiltX + (faceDown ? phi - PI : phi) };
}

function readStart({ pose, start, blur }: Piece): Posture {
	const back = (key: keyof Pose) => mix(pose[key], start[key], blur.x);
	return readPosture({ x: back('x'), y: back('y'), lift: back('lift'), tiltX: back('tiltX'), tiltY: back('tiltY'), angle: back('angle'), phi: back('phi') }, isFaceDown(pose));
}

function readSide({ pose, face, owner }: Piece, seats: (Seat | null)[]): Side {
	return face == null || isFaceDown(pose) ? { kind: 'back', pattern: seats[owner]?.pattern ?? 0 } : { kind: 'face', ...face };
}

function castShadow({ w, h }: CardSize, card: PlayingCard, bond: number, above: { stack: number; link: Link }[]): Shadow {
	const box = { left: 0, top: 0, right: 1, bottom: ASPECT };
	let weight = 1;
	let stack = card.stack;
	let height = 0;
	let at = { x: 0, y: 0 };
	for (const next of above) {
		if (weight <= 0.001) break;
		weight *= next.link.bond;
		at = { x: at.x + next.link.x, y: at.y + next.link.y };
		box.left += min(at.x - box.left, 0) * weight;
		box.top += min(at.y - box.top, 0) * weight;
		box.right += max(at.x + 1 - box.right, 0) * weight;
		box.bottom += max(at.y + ASPECT - box.bottom, 0) * weight;
		stack = max(stack, next.stack * weight);
		height = max(height, weight * min(8 * hypot(at.x, at.y), 1));
	}
	const across = cos(card.angle);
	const along = sin(card.angle);
	const cx = ((box.left + box.right) / 2 - 0.5) * w;
	const cy = ((box.top + box.bottom) / 2 - ASPECT / 2) * w;
	const size = { w: (box.right - box.left) * w, h: (box.bottom - box.top) * w };
	const { start } = card;
	const x = card.x + w / 2 + cx * across - cy * along - size.w / 2;
	const y = card.y + h / 2 + cx * along + cy * across - size.h / 2;
	return {
		kind: 'shadow', ...size, x, y,
		start: { ...start, x: x + start.x - card.x, y: y + start.y - card.y, lift: start.lift + BUNDLE_LIFT * height },
		lift: card.lift + BUNDLE_LIFT * height, tiltX: card.tiltX, tiltY: card.tiltY, angle: card.angle, bow: card.bow, bowed: { x: card.bowed.x + cx / w, y: card.bowed.y + cy / w },
		stack, color: card.color, print: card.kind === 'face' ? card.suit : card.pattern, strength: 1 - bond,
	};
}

export function drawStack<T extends Piece>({ layout, calm }: { layout: CardSize; calm: boolean }, pieces: T[], shade: (piece: T) => number, seats: (Seat | null)[]): CardDrawing<T>[] {
	const { w, h } = layout;
	const postures = pieces.map(({ pose }) => readPosture(pose, isFaceDown(pose)));
	const links = postures.map((posture, index) => index > 0 ? link(w, postures[index - 1], posture) : { x: 0, y: 0, bond: 0 });
	const stacks: number[] = [];
	for (const [index, { x, y, bond }] of links.entries()) {
		const aligned = bond * (1 - smooth(min(4 * hypot(x, y), 1)));
		stacks.push(index > 0 ? 1 + aligned * stacks[index - 1] : 1);
	}
	const lower = joinEnds(links);
	const upper = joinEnds([...links.slice(1), { x: 0, y: 0, bond: 0 }].reverse()).reverse();
	const above = links.map((next, index) => ({ stack: stacks[index], link: next }));
	return pieces.map((piece, index) => {
		const { x, y, bond } = links[index];
		const side = readSide(piece, seats);
		const grounded = 1 - smooth(min(max(piece.pose.lift, 0) * 4, 1));
		const wide = 1 + abs(lower[index].x + upper[index].x);
		const long = 1 + abs(lower[index].y + upper[index].y) / ASPECT;
		const card: PlayingCard = {
			...side, ...postures[index], w, h,
			bow: [piece.bow[0] / wide ** 2, piece.bow[1] / long ** 2, piece.bow[2] / wide / long],
			bowed: { x: (lower[index].x - upper[index].x) / 2, y: (lower[index].y - upper[index].y) / 2 },
			start: calm ? postures[index] : readStart(piece),
			stack: stacks[index],
			color: fade(side.kind === 'face' ? SUITS[side.suit] : tint(seats, piece.owner), 1 - LOCK_DIM * shade(piece) * grounded),
			contact: { x: -x, y: -y, strength: bond },
			grounded,
		};
		return { piece, card, shadow: bond > 0.999 ? null : castShadow(layout, card, bond, above.slice(index + 1)) };
	});
}

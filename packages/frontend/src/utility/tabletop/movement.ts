/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { UNIT } from './card-design.js';
import { MOVE, flow, isNear, limit, still } from './motion.js';
import { EDGE, POSE_KEYS, isFaceDown, rest } from './piece.js';
import type { Point } from 'misskey-games';
import type { Motion, Rates, Tolerance } from './motion.js';
import type { Piece, Pose } from './piece.js';
import type { Sound } from './speaker.js';

type Tabletop = { layout: { w: number; middleInCards(corner: Point): Point }; calm: boolean; rates: Rates; emit(sound: Sound): void };
type Guide = { x: Motion; y: Motion; angle: number; lift?: number };

const { PI, abs, min, max, sin, cos, hypot } = Math;

export const LEAN = 40;
const ARC = 0.875;
const TOUCH = 8 * UNIT;
const PEAK = 2 * MOVE / Math.E ** 2;
const STEEPEST = 0.22;
const FLIGHT_BOW = 1 / STEEPEST;
const TURN_BOW = 0.75 / (PI * PEAK);
const PIXELS: Tolerance = { x: 0.02, v: 1 };
const SHARE: Tolerance = { x: 2e-4, v: 0.01 };

function listen(tabletop: Tabletop, piece: Piece, before: Pose, time: number, guide: Guide | null, floating: boolean): void {
	const { layout, calm } = tabletop;
	const { w } = layout;
	const { pose, goal } = piece;
	const speed = (distance: number) => calm ? distance * PEAK : distance / time;
	const left = ({ x, y, lift }: Pose) => hypot((x - goal.x) / w, (y - goal.y) / w, lift - goal.lift);
	const pace = guide != null ? hypot(guide.x.v, guide.y.v) / w : speed(hypot((pose.x - before.x) / w, (pose.y - before.y) / w, pose.lift - before.lift));
	if ((guide != null || left(before) > 2 * TOUCH) && pace > piece.pace) {
		piece.pace = pace;
		piece.passed = layout.middleInCards(before);
	}
	if (guide != null || piece.pace === 0 || floating || left(pose) > TOUCH) return;
	tabletop.emit({ kind: 'touch', from: piece.passed, at: layout.middleInCards(pose), pace: piece.pace });
	piece.pace = 0;
}

export function movePiece(tabletop: Tabletop, piece: Piece, time: number, { guide = null, floating = false }: { guide?: Guide | null; floating?: boolean }): void {
	const { layout, calm, rates } = tabletop;
	const { motion, goal } = piece;
	const rate = rates.move;
	const blind = !calm && piece.up && piece.face == null;
	if (guide != null) {
		motion.x = guide.x;
		motion.y = guide.y;
		piece.blur = still(0);
	} else {
		flow(motion.x, goal.x, rate, time);
		flow(motion.y, goal.y, rate, time);
		flow(piece.blur, 1, rate, time);
	}
	flow(motion.angle, guide?.angle ?? goal.angle, guide != null ? rates.grasp : rate, time);
	flow(motion.lift, guide != null ? guide.lift ?? 1 : goal.lift, rate, time);
	flow(motion.tiltX, guide != null ? 0 : goal.tiltX, rate, time);
	flow(motion.tiltY, guide != null ? 0 : goal.tiltY, rate, time);
	flow(motion.phi, blind ? max(goal.phi, min(motion.phi.x, EDGE)) : goal.phi, rate, time);
	const across = cos(motion.angle.x);
	const along = sin(motion.angle.x);
	const vx = motion.x.v / layout.w;
	const vy = motion.y.v / layout.w;
	const sway = !calm && (guide != null || piece.swaying) ? 1 : 0;
	flow(motion.leanX, sway * limit((vx * across + vy * along) / 50, STEEPEST), LEAN, time);
	flow(motion.leanY, sway * limit((vy * across - vx * along) / 50, STEEPEST), LEAN, time);
	const phi = min(max(motion.phi.x, 0), PI);
	const before = piece.pose;
	piece.pose = {
		x: motion.x.x,
		y: motion.y.x,
		lift: motion.lift.x + (calm ? 0 : ARC * sin(phi)),
		tiltX: motion.tiltX.x + motion.leanX.x,
		tiltY: motion.tiltY.x + motion.leanY.x,
		angle: motion.angle.x,
		phi,
	};
	const leanX = motion.leanX.x;
	const leanY = motion.leanY.x;
	const upright = 1 - (cos(phi + piece.pose.tiltX) * cos(piece.pose.tiltY)) ** 2;
	const free = piece.blur.x * (1 - upright ** 2);
	const heading = free * FLIGHT_BOW / max(hypot(leanX, leanY), SHARE.x);
	const trailing = calm ? 0 : free * TURN_BOW * motion.phi.v * (isFaceDown(piece.pose) ? 1 : -1);
	piece.bow = [heading * leanX * leanX, heading * leanY * leanY + trailing, heading * leanX * leanY];
	listen(tabletop, piece, before, time, guide, floating);
	if (guide != null || blind || abs(motion.leanX.x) + abs(motion.leanY.x) > SHARE.x) return;
	if (POSE_KEYS.every(key => isNear(motion[key], goal[key], key === 'x' || key === 'y' ? PIXELS : SHARE))) rest(piece, goal);
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { still } from './motion.js';
import type { Point } from 'misskey-games';
import type { Motion } from './motion.js';

export type Pose = { x: number; y: number; lift: number; tiltX: number; tiltY: number; angle: number; phi: number };
type PoseKey = keyof Pose;
export type Bow = readonly [across: number, along: number, twist: number];
export type Piece = {
	owner: number;
	face: { suit: number; rank: number } | null;
	up: boolean;
	goal: Pose;
	pose: Pose;
	start: Pose;
	blur: Motion;
	bow: Bow;
	motion: Record<PoseKey | 'leanX' | 'leanY', Motion>;
	live: boolean;
	layer: number;
	swaying: boolean;
	pace: number;
	passed: Point;
};

export const POSE_KEYS = ['x', 'y', 'lift', 'tiltX', 'tiltY', 'angle', 'phi'] as const satisfies PoseKey[];
export const STRAIGHT: Bow = [0, 0, 0];
export const LAYERS = { settled: 0, turning: 1, rising: 2, flying: 3, gripped: 4 } as const;
export const EDGE = 0.52 * Math.PI;

export const flat = (x: number, y: number, angle: number): Pose => ({ x, y, lift: 0, tiltX: 0, tiltY: 0, angle, phi: 0 });

export const isFaceDown = ({ phi }: Pose): boolean => phi > Math.PI / 2;

export function createPiece(owner: number): Piece {
	const pose = flat(0, 0, 0);
	const motion = Object.fromEntries([...POSE_KEYS, 'leanX', 'leanY'].map(key => [key, still(0)])) as Piece['motion'];
	return { owner, face: null, up: false, goal: pose, pose, start: pose, blur: still(1), bow: STRAIGHT, motion, live: false, layer: LAYERS.settled, swaying: false, pace: 0, passed: { x: 0, y: 0 } };
}

export function rest(piece: Piece, goal: Pose): void {
	piece.goal = goal;
	piece.pose = { ...goal };
	piece.start = piece.pose;
	piece.blur = still(1);
	piece.bow = STRAIGHT;
	piece.live = false;
	piece.layer = LAYERS.settled;
	piece.swaying = false;
	piece.pace = 0;
	for (const key of POSE_KEYS) piece.motion[key] = still(goal[key]);
	piece.motion.leanX = still(0);
	piece.motion.leanY = still(0);
}

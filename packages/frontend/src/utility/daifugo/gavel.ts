/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Point } from 'misskey-games';
import type { Motion, Rates } from '@/utility/tabletop/motion.js';
import type { Figure, Rectangle } from '@/utility/tabletop/shapes.js';
import { flow, smooth, still } from '@/utility/tabletop/motion.js';
import { mix } from '@/utility/tabletop/shapes.js';

export type Rest = Point & { angle: number };
type Vector = Point & { z: number };
type Pose = { head: Vector; handle: Vector; face: Vector };
type Hold = Vector & { yaw: number; pitch: number; roll: number };
type Phase = 'resting' | 'winding' | 'striking' | 'lifting' | 'rebounding';

const { PI, abs, asin, cos, hypot, max, min, round, sin } = Math;

const HEAD = { radius: 11, half: 19 };
export const BLOCK = { radius: 26, height: 8, seat: 7 };
export const REACH = 112;
const END = { along: 108, radius: 4 };
const GRIP = 84;
const STRUCK: Hold = { x: 82, y: 16, z: BLOCK.seat + HEAD.half, yaw: PI / 16, pitch: 0, roll: PI / 2 };
const LIFTED: Hold = { x: 90, y: 16, z: 16, yaw: 0.328125 * PI, pitch: 0.125 * PI, roll: 0.1875 * PI };
const WOUND: Hold = { x: 93, y: 16, z: 18, yaw: 0.40625 * PI, pitch: 0.171875 * PI, roll: 0.234375 * PI };
const REBOUND: Hold = { x: 82, y: 16, z: 24, yaw: 0.125 * PI, pitch: 0.09375 * PI, roll: 0.234375 * PI };
const HOLD_KEYS = ['x', 'y', 'z', 'yaw', 'pitch', 'roll'] as const satisfies (keyof Hold)[];
const WINDING = 0.625;
const CARRY = { slope: 0.25, height: 24 };
const CLEAR = 8;
const LIFTED_CLEAR = 1;
const TOUCHING = 0.5;
const STILL = 1e-3;
const EYE_HEIGHT = 512;
const LAMP = { x: -0.25, y: -0.625, size: 0.5 };
const DIMMING = 40;
const TOGETHER = 96;
const REST_PITCH = asin((HEAD.radius - END.radius) / END.along);
const LYING_GRIP = HEAD.radius - sin(REST_PITCH) * GRIP;
const FORM = 4;
const GAVEL_SHOWN = 1;
const BLOCK_SHOWN = 2;
const HIDDEN: Pose = { head: { x: 0, y: 0, z: 0 }, handle: { x: 1, y: 0, z: 0 }, face: { x: 0, y: 1, z: 0 } };

const moved = (from: Vector, way: Vector, far: number): Vector => ({ x: from.x + way.x * far, y: from.y + way.y * far, z: from.z + way.z * far });

function pose({ yaw, pitch, roll, ...grip }: Hold): Pose {
	const handle = { x: cos(pitch) * cos(yaw), y: cos(pitch) * sin(yaw), z: -sin(pitch) };
	const side = { x: -sin(yaw), y: cos(yaw), z: 0 };
	const up = { x: sin(pitch) * cos(yaw), y: sin(pitch) * sin(yaw), z: cos(pitch) };
	return { head: moved(grip, handle, -GRIP), handle, face: moved(moved({ x: 0, y: 0, z: 0 }, side, cos(roll)), up, -sin(roll)) };
}

const lyingHold = ({ x, y, angle }: Rest): Hold => ({ x: x + cos(angle) * cos(REST_PITCH) * GRIP, y: y + sin(angle) * cos(REST_PITCH) * GRIP, z: LYING_GRIP, yaw: angle, pitch: REST_PITCH, roll: 0 });

const besideBlock = (block: Point, { x, y, ...held }: Hold): Hold => ({ x: block.x + x, y: block.y + y, ...held });

const between = (from: Hold, to: Hold, share: number): Hold => Object.fromEntries(HOLD_KEYS.map(key => [key, mix(from[key], to[key], share)])) as Hold;

function raisedHold(rest: Rest, block: Point, raised: number): Hold {
	const lifted = between(lyingHold(rest), besideBlock(block, LIFTED), raised);
	return between(lifted, besideBlock(block, WOUND), smooth(max(raised - WINDING, 0) / (1 - WINDING)));
}

function modelBounds(shown: Pose | null, block: Point | null, eye: Point): Rectangle {
	const balls: { at: Vector; radius: number }[] = [];
	if (block != null) balls.push({ at: { ...block, z: 0 }, radius: BLOCK.radius }, { at: { ...block, z: BLOCK.height }, radius: BLOCK.radius });
	if (shown != null) balls.push({ at: shown.head, radius: hypot(HEAD.radius, HEAD.half) }, { at: moved(shown.head, shown.handle, END.along), radius: END.radius });
	const discs = balls.flatMap(({ at: { x, y, z }, radius }) => {
		const nearer = EYE_HEIGHT / (EYE_HEIGHT - z - radius);
		return [
			{ x: eye.x + (x - eye.x) * nearer, y: eye.y + (y - eye.y) * nearer, radius: radius * nearer + 2 },
			{ x: x - LAMP.x * z, y: y - LAMP.y * z, radius: radius + LAMP.size * z },
			{ x, y, radius: radius + DIMMING },
		];
	});
	const across = max(...discs.map(({ x, radius }) => abs(x - eye.x) + radius));
	const down = max(...discs.map(({ y, radius }) => abs(y - eye.y) + radius));
	return { x: eye.x - across, y: eye.y - down, w: 2 * across, h: 2 * down };
}

function modelFigure(shown: Pose | null, block: Point | null, eye: Point, unit: number): Figure {
	const { x, y, w, h } = modelBounds(shown, block, eye);
	const { head, handle, face } = shown ?? HIDDEN;
	const middle = block ?? eye;
	return {
		x: x * unit, y: y * unit, w: w * unit, h: h * unit,
		fill: shown != null ? [head.x - eye.x, head.y - eye.y, head.z, middle.x - eye.x] : [0, 0, 0, middle.x - eye.x],
		edge: [handle.x, handle.y, handle.z, middle.y - eye.y],
		shape: [face.x, face.y, face.z, 0],
		form: FORM * ((shown != null ? GAVEL_SHOWN : 0) + (block != null ? BLOCK_SHOWN : 0)),
	};
}

export class Gavel {
	private motion: Record<keyof Hold, Motion> | null = null;
	private phase: Phase = 'resting';
	private landed = 0;
	public moving = false;

	constructor(private readonly blows: number) {}

	public get striking(): boolean {
		return this.phase === 'winding' || this.phase === 'striking';
	}

	public strike(): void {
		this.phase = 'winding';
		this.landed = 0;
	}

	public reset(): void {
		this.motion = null;
	}

	public advance({ rest, block, raised, rates, time }: { rest: Rest; block: Point; raised: number; rates: Rates; time: number }): number {
		const motion = this.motion ??= Object.fromEntries(Object.entries(raisedHold(rest, block, raised)).map(([key, value]) => [key, still(value)])) as Record<keyof Hold, Motion>;
		const goal = this.goal(rest, block, raised);
		goal.yaw += 2 * PI * round((motion.yaw.x - goal.yaw) / (2 * PI));
		const away = hypot(motion.x.x - goal.x, motion.y.x - goal.y);
		if (this.phase === 'resting') goal.z += min(away * CARRY.slope, CARRY.height);
		const rate = this.striking ? rates.press : rates.move;
		for (const key of HOLD_KEYS) flow(motion[key], goal[key], rate, time);
		const left = hypot(motion.x.x - goal.x, motion.y.x - goal.y, motion.z.x - goal.z, GRIP * (motion.pitch.x - goal.pitch), HEAD.half * (motion.roll.x - goal.roll));
		this.moving = this.phase !== 'resting' || left > STILL || HOLD_KEYS.some(key => abs(motion[key].v) > STILL);
		if (this.phase === 'resting' && !this.moving) for (const key of HOLD_KEYS) motion[key] = still(goal[key]);
		if (this.phase === 'winding' && left < CLEAR || this.phase === 'lifting' && left < LIFTED_CLEAR) this.phase = 'striking';
		else if (this.phase === 'rebounding' && left < CLEAR) this.phase = 'resting';
		else if (this.phase === 'striking' && left < TOUCHING) {
			this.phase = ++this.landed < this.blows ? 'lifting' : 'rebounding';
			return this.landed;
		}
		return 0;
	}

	private goal(rest: Rest, block: Point, raised: number): Hold {
		switch (this.phase) {
			case 'resting': return raisedHold(rest, block, raised);
			case 'winding':
			case 'lifting': return besideBlock(block, WOUND);
			case 'striking': return besideBlock(block, STRUCK);
			case 'rebounding': return besideBlock(block, REBOUND);
		}
	}

	public figures(block: Point, unit: number): Figure[] {
		if (this.motion == null) return [modelFigure(null, block, block, unit)];
		const { x, y, z, yaw, pitch, roll } = this.motion;
		const shown = pose({ x: x.x, y: y.x, z: z.x, yaw: yaw.x, pitch: pitch.x, roll: roll.x });
		const center = moved(shown.head, shown.handle, REACH / 2);
		const away = hypot(center.x - block.x, center.y - block.y);
		if (away <= TOGETHER) return [modelFigure(shown, block, block, unit)];
		const share = smooth(min(away / TOGETHER - 1, 1));
		const eye = { x: mix(block.x, center.x, share), y: mix(block.y, center.y, share) };
		return [modelFigure(null, block, block, unit), modelFigure(shown, null, eye, unit)];
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export type Motion = { x: number; v: number; a: number };
export type Tolerance = { x: number; v: number };
export type Rates = typeof RATES;

export const MOVE = 34;
export const COARSE: Tolerance = { x: 1e-3, v: 1e-2 };
const INSTANT = 4000;
const RATES = { move: MOVE, grasp: 160, count: 26, press: 70 };
const CALM_RATES: Rates = { move: INSTANT, grasp: INSTANT, count: INSTANT, press: INSTANT };

export const chooseRates = (calm: boolean): Rates => calm ? CALM_RATES : RATES;

export const still = (x: number): Motion => ({ x, v: 0, a: 0 });

export function flow(motion: Motion, target: number, rate: number, time: number): void {
	const offset = motion.x - target;
	const slope = motion.v + rate * offset;
	const bend = (motion.a + 2 * rate * motion.v + rate * rate * offset) / 2;
	const decay = Math.exp(-rate * time);
	const value = offset + slope * time + bend * time * time;
	const change = slope + 2 * bend * time;
	motion.x = target + value * decay;
	motion.v = (change - rate * value) * decay;
	motion.a = (2 * bend - 2 * rate * change + rate * rate * value) * decay;
}

export const smooth = (t: number): number => t * t * (3 - 2 * t);

export const limit = (value: number, bound: number): number => bound * Math.tanh(value / bound);

export const isNear = (motion: Motion, target: number, { x, v }: Tolerance): boolean => Math.abs(motion.x - target) < x && Math.abs(motion.v) < v;

export function approach(motion: Motion, target: number, rate: number, time: number, tolerance: Tolerance): boolean {
	flow(motion, target, rate, time);
	const arrived = isNear(motion, target, tolerance);
	if (arrived) Object.assign(motion, still(target));
	return arrived;
}

export class Eased {
	private motion: Motion | null = null;

	public get value(): number {
		return this.motion?.x ?? 0;
	}

	public approach(target: number, rate: number, time: number): boolean {
		if (this.motion != null) return approach(this.motion, target, rate, time, COARSE);
		this.motion = still(target);
		return true;
	}
}

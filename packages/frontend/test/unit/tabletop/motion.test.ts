/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { COARSE, Eased, MOVE, approach, chooseRates, still } from '@/utility/tabletop/motion.js';

const STEP = 1 / 60;

describe('approach', () => {
	test('reports the arrival once it rests exactly on the target', () => {
		const motion = still(0);
		const values: number[] = [];
		while (!approach(motion, 1, MOVE, STEP, COARSE)) values.push(motion.x);
		expect(values.length).toBeGreaterThan(5);
		expect(values).toEqual([...values].sort((a, b) => a - b));
		expect(motion).toEqual(still(1));
	});

	test('keeps moving through a target it passes quickly', () => {
		const motion = { x: 1, v: 5, a: 0 };
		expect(approach(motion, 1, MOVE, 1e-6, COARSE)).toBe(false);
		expect(motion.x).toBeGreaterThan(1);
	});

	test('arrives within one frame when calm', () => {
		const motion = still(0);
		expect(approach(motion, 1, chooseRates(true).move, STEP, COARSE)).toBe(true);
	});
});

describe('Eased', () => {
	test('starts at its first target and moves to the next one', () => {
		const eased = new Eased();
		expect(eased.value).toBe(0);
		expect(eased.approach(3, MOVE, STEP)).toBe(true);
		expect(eased.value).toBe(3);
		expect(eased.approach(4, MOVE, STEP)).toBe(false);
		expect(eased.value).toBeGreaterThan(3);
		expect(eased.value).toBeLessThan(4);
	});

	test('reports a new target before any time has passed', () => {
		const eased = new Eased();
		eased.approach(0, MOVE, 0);
		expect(eased.approach(1, MOVE, 0)).toBe(false);
		expect(eased.value).toBeCloseTo(0);
	});
});

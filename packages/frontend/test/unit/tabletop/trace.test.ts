/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { Trace } from '@/utility/tabletop/trace.js';

describe('Trace', () => {
	test('stands still until time passes', () => {
		const trace = new Trace({ x: 1, y: 2 }, 5);
		trace.move({ x: 3, y: 2 }, 5);
		expect(trace.at).toEqual({ x: 3, y: 2 });
		expect(trace.velocity(5)).toEqual({ x: 0, y: 0 });
	});

	test('takes every point of one moment into the same step', () => {
		const trace = new Trace({ x: 0, y: 0 }, 0);
		trace.move({ x: 1, y: 0 }, 0.5);
		trace.move({ x: 2, y: 1 }, 0.5);
		expect(trace.velocity(0.5)).toEqual({ x: 4, y: 2 });
	});

	test('slows down while no point arrives', () => {
		const trace = new Trace({ x: 0, y: 0 }, 0);
		trace.move({ x: 1, y: 0 }, 0.5);
		expect(trace.velocity(1)).toEqual({ x: 1, y: 0 });
	});

	test('measures by the given period', () => {
		const trace = new Trace({ x: 0, y: 0 }, 0);
		trace.move({ x: 1, y: 0 }, 8, 0.25);
		expect(trace.velocity(8)).toEqual({ x: 4, y: 0 });
	});
});

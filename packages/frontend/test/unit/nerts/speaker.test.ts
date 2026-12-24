/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { Layout } from '@/utility/nerts/layout.js';
import { hear } from '@/utility/tabletop/speaker.js';

const layout = new Layout(4, 0, { width: 1600, height: 900 });

describe('hear', () => {
	test('pans across the canvas and measures the distance from the near edge', () => {
		const places = [{ x: 0, y: 450 }, { x: 800, y: 450 }, { x: 1600, y: 450 }].map(at => layout.toCards(at));
		const heard = hear(places.map(at => ({ kind: 'press', at })), layout);
		for (const [index, pan] of [-1, 0, 1].entries()) expect(heard[index].at.pan).toBeCloseTo(pan);
		const [near, far] = [layout.stock(0), layout.stock(2)].map(corner => hear([{ kind: 'call', at: layout.middleInCards(corner) }], layout)[0].at.distance);
		expect(near).toBeGreaterThan(0);
		expect(far).toBeGreaterThan(near);
	});
});

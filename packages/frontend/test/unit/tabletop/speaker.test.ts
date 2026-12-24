/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import type { Sound } from '@/utility/tabletop/speaker.js';
import { hear } from '@/utility/tabletop/speaker.js';

const audience = { listener: { x: 8, y: 9 }, halfWidth: 8 };
const touch = (x: number, y: number, pace: number): Sound => ({ kind: 'touch', from: { x, y }, at: { x, y }, pace });

describe('hear', () => {
	test('joins touches less than one card width apart', () => {
		const sounds = [touch(3, 3, 10), touch(3.9, 3, 30), touch(4, 3, 20), touch(3, 3.9, 5)];
		expect(hear(sounds, audience).map(sound => sound.kind === 'touch' ? [sound.cards, sound.pace] : null)).toEqual([[3, 30], [1, 20]]);
		expect(sounds[0]).toEqual(touch(3, 3, 10));
	});

	test('keeps other sounds apart', () => {
		const at = { x: 3, y: 3 };
		expect(hear([{ kind: 'press', at }, { kind: 'press', at }, touch(3, 3, 1), { kind: 'call', at }], audience).map(({ kind }) => kind)).toEqual(['press', 'press', 'touch', 'call']);
	});
});

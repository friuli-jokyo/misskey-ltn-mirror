/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { CARD_COLORS, CARD_PATTERNS } from 'misskey-games/nerts/index.js';
import { GROUNDS } from '@/utility/tabletop/card-design.js';
import shader from '@/utility/tabletop/renderer.wgsl';

describe('card design', () => {
	test('paints the colors in their order', () => {
		expect(Object.keys(GROUNDS).slice(0, CARD_COLORS.length)).toEqual(CARD_COLORS);
	});

	test('numbers the patterns in the shader in their order', () => {
		const chosen = Array.from(shader.matchAll(/\bpattern\s*==\s*(\w+)/g), ([, name]) => name);
		expect(chosen).toEqual(CARD_PATTERNS.slice(1).map(name => name.toUpperCase()));
		expect(chosen.map(name => shader.match(new RegExp(`\\bconst\\s+${name}\\s*:\\s*u32\\s*=\\s*(\\d+)u;`))?.[1])).toEqual(CARD_PATTERNS.slice(1).map((_, index) => String(index + 1)));
	});
});

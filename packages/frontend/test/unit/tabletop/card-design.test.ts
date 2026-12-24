/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { cardInstance } from '@/utility/tabletop/instances.js';
import { CARD, LATTICE_LIGHT, PAPER } from '@/utility/tabletop/card-design.js';
import shader from '@/utility/tabletop/renderer.wgsl';

const constants = new Map(Array.from(shader.matchAll(/\bconst\s+(\w+)\s*:\s*\w+\s*=\s*([^;]+);/g), ([, name, value]) => [name, value.replace(/\s/g, '')]));

function readValue(text: string): number[] {
	const product = text.match(/^(.+)([*/])([^*/]+)$/);
	if (product != null) {
		const [, left, operator, right] = product;
		const [by] = readValue(right);
		return readValue(left).map(value => operator === '*' ? value * by : value / by);
	}
	const vector = text.match(/^vec3f\((.+)\)$/);
	if (vector != null) return vector[1].split(',').flatMap(readValue);
	const constant = constants.get(text);
	return constant != null ? readValue(constant) : [Number(text.replace(/u$/, ''))];
}

describe('card design', () => {
	test.each<[string, readonly number[]]>([
		['UNIT', [1 / CARD.width]],
		['INDEX_HEIGHT', [CARD.index / CARD.width]],
		['CORNER', [CARD.corner / CARD.width]],
		['BACK_INSET', [CARD.inset / CARD.width]],
		['LATTICE', [CARD.lattice / CARD.width]],
		['LATTICE_LINE', [CARD.line / CARD.width]],
		['DOT', [CARD.dot / CARD.width]],
		['LATTICE_LIGHT', [LATTICE_LIGHT]],
		['PAPER', PAPER],
	])('has the same %s in the shader', (name, expected) => {
		expect(readValue(name)).toEqual(expected);
	});

	test('numbers the kinds of cards as the shader does', () => {
		const solid = { x: 0, y: 0, w: 1, h: 1, lift: 0, tiltX: 0, tiltY: 0, angle: 0, start: { x: 0, y: 0, lift: 0, tiltX: 0, tiltY: 0, angle: 0 }, bow: [0, 0, 0], bowed: { x: 0, y: 0 }, stack: 1, color: [0, 0, 0, 1] } as const;
		const kinds = {
			BACK: cardInstance({ ...solid, kind: 'back', pattern: 1, contact: { x: 0, y: 0, strength: 0 }, grounded: 1 }),
			SLOT: cardInstance({ kind: 'slot', x: 0, y: 0, w: 1, h: 1, opacity: 1 }),
			SHADOW: cardInstance({ ...solid, kind: 'shadow', print: 1, strength: 1 }),
		};
		expect(Object.keys(kinds).map(readValue)).toEqual(Object.values(kinds).map(({ face: [kind] }) => [kind]));
	});
});

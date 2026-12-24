/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import type { CardShape, Color, PlayingCard } from '@/utility/tabletop/shapes.js';
import { CARD_LAYOUT, InstanceLayout, LABEL_LAYOUT, PANEL_LAYOUT, cardInstance, labelInstance, panelInstance, reliefInstance } from '@/utility/tabletop/instances.js';

const color: Color = [0.25, 0.5, 0.75, 0.5];
const solid = { x: 1, y: 2, w: 3, h: 4, color, lift: 5, tiltX: 6, tiltY: 7, angle: 8, start: { x: 0.5, y: 1.75, lift: 20, tiltX: 21, tiltY: 22, angle: 23 }, bow: [24, 25, 26], bowed: { x: 27, y: 28 }, stack: 9 } as const;
const lying = { ...solid, contact: { x: 10, y: 11, strength: 12 }, grounded: 0.125 };
const face: PlayingCard = { ...lying, kind: 'face', rank: 13, suit: 2 };

const words = (data: ArrayBuffer, integers: number[] = []): number[] => {
	const whole = new Uint32Array(data);
	return Array.from(new Float32Array(data), (value, index) => integers.includes(index) ? whole[index] : value);
};
const cardWords = (shape: CardShape) => words(CARD_LAYOUT.encode([cardInstance(shape)]), [4, 5]);

describe('instances', () => {
	test('places the fields one after another in every instance', () => {
		const layout = new InstanceLayout({ first: 'float32', second: 'uint32x2', third: 'float32x4' });
		expect(layout.buffer).toEqual({
			arrayStride: 28, stepMode: 'instance',
			attributes: [
				{ shaderLocation: 0, offset: 0, format: 'float32' },
				{ shaderLocation: 1, offset: 4, format: 'uint32x2' },
				{ shaderLocation: 2, offset: 12, format: 'float32x4' },
			],
		});
		const data = layout.encode([{ third: [4, 5, 6, 7], second: [2, 3], first: [1] }, { first: [8], second: [9, 10], third: [11, 12, 13, 14] }]);
		expect(words(data, [1, 2, 8, 9])).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
		expect(layout.encode([]).byteLength).toBe(0);
	});

	test.each<[string, CardShape, number[]]>([
		['face', face, [1, 2, 3, 4, 13, 2, ...color, 5, 6, 7, 8, 9, 10, 11, 1, 12, 20, 21, 22, 23, 0.5, 0.25, 24, 25, 26, 27, 28]],
		['back', { ...lying, kind: 'back', pattern: 3 }, [1, 2, 3, 4, 0, 3, ...color, 5, 6, 7, 8, 9, 10, 11, 1, 12, 20, 21, 22, 23, 0.5, 0.25, 24, 25, 26, 27, 28]],
		['shadow', { ...solid, kind: 'shadow', print: 2, strength: 0.5 }, [1, 2, 3, 4, 15, 2, ...color, 5, 6, 7, 8, 9, 0, 0, 0, 0.5, 20, 21, 22, 23, 0.5, 0.25, 24, 25, 26, 27, 28]],
		['slot', { kind: 'slot', x: 1, y: 2, w: 3, h: 4, opacity: 0.5 }, [1, 2, 3, 4, 14, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
	])('encodes a %s', (_, shape, expected) => {
		expect(cardWords(shape)).toEqual(expected);
	});

	test('keeps only the closeness to the ground as the colour of a relief', () => {
		expect(reliefInstance(face)).toEqual({ ...cardInstance(face), color: [0, 0, 0, 0.125] });
	});

	test.each([[false, [7, 0, -9, 0, 1]], [true, [2.75, 0, -9, 0, 0]]])('encodes boxes, belts, discs, and tokens (square: %s)', (square, token) => {
		expect(words(PANEL_LAYOUT.encode([
			panelInstance({ kind: 'box', x: 1, y: 2, w: 3, h: 4, fill: color, round: 5, depth: 6, bevel: 7 }, square),
			panelInstance({ kind: 'belts', x: 1, y: 2, w: 3, h: 4, fill: color, filled: 5, pitch: 6, depth: 7 }, square),
			panelInstance({ kind: 'disc', x: 10, y: 20, fill: color, size: 14, depth: -3, border: { color: [1, 1, 1, 1], width: 8 } }, square),
			panelInstance({ kind: 'token', x: 10, y: 20, fill: color, size: square ? 13.75 : 14, depth: -9 }, square),
		]), [16, 33, 50, 67])).toEqual([
			1, 2, 3, 4, ...color, 0, 0, 0, 0, 5, 0, 6, 7, 0,
			1, 2, 3, 4, ...color, 0, 0, 0, 0, 5, 6, 7, 0, 2,
			10, 20, 14, 14, ...color, 1, 1, 1, 1, 7, 8, -3, 0, 1,
			10, 20, square ? 13.75 : 14, square ? 13.75 : 14, ...color, 0, 0, 0, 0, ...token,
		]);
	});

	test('encodes texts, numerals, and avatars', () => {
		const glyph = { x: 30, y: 40, w: 50, h: 21 };
		const letters = { text: 'a', size: 14, bold: true, color, x: 10.6, y: 20 };
		expect(words(LABEL_LAYOUT.encode([
			labelInstance({ ...letters, kind: 'text', ground: 'paper' }, glyph),
			labelInstance({ ...letters, kind: 'text', ground: 'felt' }, glyph),
			labelInstance({ ...letters, kind: 'numeral', shift: 3, opening: { x: 4, y: 5, w: 6, h: 7, pitch: 8, depth: 9 } }, glyph),
			labelInstance({ kind: 'avatar', user: 'u0', size: 16, x: 10.6, y: 20, light: 0.25, body: 1, rim: color, height: 1 }, glyph),
		]))).toEqual([
			9, 10, 50, 21, 30, 40, 0, 0, 0.125, 0.25, 0.375, 0.5, 0, 0, 0, 0,
			9, 10, 50, 21, 30, 40, 1, 0, 0.125, 0.25, 0.375, 0.5, 0, 0, 0, 0,
			9, 13, 50, 21, 30, 40, 3, 9, 0.125, 0.25, 0.375, 0.5, 4, 5, 6, 7,
			12, 21, 50, 21, 30, 40, 2, 0, 0.25, 0.25, 0.25, 1, 0, 0, 0, 0,
		]);
	});
});

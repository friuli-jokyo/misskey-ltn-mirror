/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Atlas, PORTRAIT_INSET } from '@/utility/tabletop/atlas.js';
import type { Print } from '@/utility/tabletop/atlas.js';

const pen = {
	font: '',
	measureText: vi.fn((text: string) => ({ width: text.length * 10, actualBoundingBoxAscent: 14 })),
	fillText: vi.fn(),
	clearRect: vi.fn(),
	save: vi.fn(),
	beginPath: vi.fn(),
	roundRect: vi.fn(),
	clip: vi.fn(),
	drawImage: vi.fn(),
	restore: vi.fn(),
};

const text = (content: string, size = 20): Print => ({ kind: 'text', text: content, size, bold: false, ground: 'felt', color: [1, 1, 1, 1], x: 0, y: 0 });
const portrait = (user: string, printed: number): Print => ({ kind: 'avatar', user, size: printed / (1 - 2 * PORTRAIT_INSET), x: 0, y: 0, light: 1, body: 1, rim: [1, 1, 1, 1], height: 0, image: { width: 300, height: 200 } as ImageBitmap });

describe('Atlas', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubGlobal('OffscreenCanvas', class {
			getContext() { return pen; }
		});
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	test('places glyphs side by side and draws each once', () => {
		const atlas = new Atlas('serif', false);
		const glyphs = [{ x: 0, y: 0, w: 24, h: 30 }, { x: 24, y: 0, w: 40, h: 40 }, { x: 0, y: 0, w: 24, h: 30 }];
		const prints = [text('ab'), portrait('u0', 40.4), text('ab')];
		expect(atlas.pack(prints)).toEqual({ glyphs, changed: true });
		expect(atlas.pack(prints)).toEqual({ glyphs, changed: false });
		expect(pen.fillText.mock.calls).toEqual([['ab', 2, 22]]);
		expect(pen.drawImage.mock.calls).toEqual([[expect.anything(), 50, 0, 200, 200, 24, 0, 40, 40]]);
	});

	test('rounds avatars fully unless they are square', () => {
		new Atlas('serif', false).pack([portrait('u0', 40)]);
		new Atlas('serif', true).pack([portrait('u0', 40)]);
		expect(pen.roundRect.mock.calls).toEqual([[0, 0, 40, 40, 20], [0, 0, 40, 40, 8]]);
	});

	test('starts a new shelf below the highest glyph', () => {
		const atlas = new Atlas('serif', false);
		expect(atlas.pack([portrait('u0', 1000), portrait('u1', 900), portrait('u2', 200)]).glyphs).toEqual([
			{ x: 0, y: 0, w: 1000, h: 1000 }, { x: 1000, y: 0, w: 900, h: 900 }, { x: 0, y: 1000, w: 200, h: 200 },
		]);
	});

	test('starts over when it is full', () => {
		const atlas = new Atlas('serif', false);
		atlas.pack([portrait('u0', 2000)]);
		expect(atlas.pack([text('ab'), portrait('u1', 1000)])).toEqual({ glyphs: [{ x: 0, y: 0, w: 24, h: 30 }, { x: 24, y: 0, w: 1000, h: 1000 }], changed: true });
		expect(pen.clearRect).toHaveBeenCalledOnce();
	});

	test('gives no glyphs when they do not fit together', () => {
		expect(new Atlas('serif', false).pack([text('ab'), portrait('u0', 2049)]).glyphs).toEqual([]);
	});

	test('forgets the widths when it starts over', () => {
		const atlas = new Atlas('serif', false);
		atlas.measure('abc', 20, true);
		atlas.pack([portrait('u0', 2000)]);
		atlas.pack([portrait('u1', 2000)]);
		pen.measureText.mockClear();
		expect(atlas.measure('abc', 20, true)).toBe(30);
		expect(pen.measureText).toHaveBeenCalledOnce();
	});

	test('measures each text once', () => {
		const atlas = new Atlas('serif', false);
		expect([atlas.measure('abc', 20, true), atlas.measure('abc', 20, true)]).toEqual([30, 30]);
		expect(pen.font).toBe('700 20px serif');
		expect(pen.measureText).toHaveBeenCalledOnce();
	});
});

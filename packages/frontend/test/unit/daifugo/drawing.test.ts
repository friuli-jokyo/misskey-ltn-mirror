/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { cardId } from 'misskey-games/daifugo/index.js';
import { openTable, playing, view } from './helper.js';
import cardFace from '@/utility/daifugo/card-face.wgsl';
import figures from '@/utility/daifugo/figures.wgsl';
import { identify, createPiece } from '@/utility/daifugo/piece.js';
import outlines from '@/utility/tabletop/outlines.wgsl';
import shaders from '@/utility/tabletop/renderer.wgsl';

const numbers = (text: string, name: string): number[] => text.match(new RegExp(`${name}\\s*=\\s*array<[^(]*\\(([^)]*)\\)`))![1].match(/[\d.]+(?=u|,|$)/g)!.map(Number);
const constant = (text: string, name: string): number => Number(text.match(new RegExp(`const ${name}\\s*:\\s*\\w+\\s*=\\s*([\\d.]+)`))![1]);

describe('the shaders', () => {
	test('know the width of every rank from its outline', () => {
		const ranges = numbers(outlines, 'RANGES');
		const curves = numbers(outlines, 'CURVES');
		const widths = Array.from({ length: 13 }, (_, rank) => Math.max(...curves.slice(3 * ranges[rank], 3 * ranges[rank + 1]).map(word => ((word >>> 16) - 1024) / 16)));
		expect(numbers(cardFace, 'GLYPH_WIDTHS')).toEqual(widths);
		expect(ranges).toHaveLength(constant(cardFace, 'WORD_SHAPE') + 2);
	});

	test('draw the joker as the piece names it', () => {
		const piece = createPiece();
		identify(piece, 53);
		expect(piece.face).toEqual({ suit: 1, rank: constant(cardFace, 'JOKER') });
		identify(piece, cardId(2, 13));
		expect(piece.face).toEqual({ suit: 2, rank: 13 });
	});

	test('give no name twice', () => {
		const names = [shaders, outlines, figures, cardFace].flatMap(text => Array.from(text.matchAll(/\b(?:fn|const|struct) (\w+)/g), ([, name]) => name));
		expect(names).toContain('figure_fragment');
		expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
	});

	test('number the figures as the table does', async () => {
		const bench = await openTable();
		await bench.show(playing(view()), []);
		const { flat, standing } = bench.draw().figures!;
		expect([...new Set(flat.map(({ form }) => form))]).toEqual([constant(figures, 'SIGN'), constant(figures, 'WEDGE')]);
		expect(standing.map(({ form }) => form >> 2)).toEqual([constant(figures, 'GAVEL_SHOWN') + constant(figures, 'BLOCK_SHOWN')]);
	});
});

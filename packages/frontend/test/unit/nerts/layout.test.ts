/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { COLUMNS, PILES } from 'misskey-games/nerts/index.js';
import { CANVAS } from './helper.js';
import type { Point } from 'misskey-games';
import { Layout, SEAT_PARTS, covers } from '@/utility/nerts/layout.js';

const VIEWS = [2, 4, 6].flatMap(size => Array.from({ length: size }, (_, viewer) => [size, viewer] as const));
const players = (size: number) => [...Array(size).keys()];
const piles = (size: number) => [...Array(size * PILES).keys()];
const open = (size: number, viewer: number) => new Layout(size, viewer, CANVAS);

function expectPoint(at: Point, { x, y }: Point) {
	expect(at.x).toBeCloseTo(x);
	expect(at.y).toBeCloseTo(y);
}

describe('Layout', () => {
	test.each(VIEWS)('keeps every card inside its area and the canvas (seats: %i, viewer: %i)', (size, viewer) => {
		const layout = open(size, viewer);
		const canvas = { x: 0, y: 0, w: CANVAS.width, h: CANVAS.height };
		for (const player of players(size)) {
			const [nerts, columns, stock] = SEAT_PARTS.map(part => layout.partArea(player, part, 0));
			const cards = [
				[nerts, layout.nerts(player, 0)], [nerts, layout.nerts(player)],
				...Array.from({ length: COLUMNS }, (_, column) => [[columns, layout.column(player, column)], [columns, layout.column(player, column, 13, 12)]] as const).flat(),
				[stock, layout.stock(player)], [stock, layout.waste(player, 2)],
			] as const;
			for (const [area, card] of cards) {
				expect(covers(area, layout.cardMiddle(card))).toBe(true);
				expect(covers(layout.seatArea(player, 0), layout.cardMiddle(card))).toBe(true);
				expect(covers(canvas, layout.cardMiddle(card))).toBe(true);
			}
		}
		for (const pile of piles(size)) expect(covers(layout.riverArea(0), layout.cardMiddle(layout.pile(pile)))).toBe(true);
	});

	test.each(VIEWS)('puts the viewer on the near side and has one place on the board for everyone (seats: %i, viewer: %i)', (size, viewer) => {
		const layout = open(size, viewer);
		const first = open(size, 0);
		expect(layout.far(viewer)).toBe(false);
		expect(players(size).filter(player => layout.far(player))).toHaveLength(size / 2);
		const board = (from: Layout, corner: Point) => from.toBoard(from.cardMiddle(corner));
		for (const player of players(size)) expectPoint(board(layout, layout.waste(player, 1)), board(first, first.waste(player, 1)));
		for (const pile of piles(size)) expectPoint(board(layout, layout.pile(pile)), board(first, first.pile(pile)));
	});

	test.each([[2, 0], [2, 1]])('converts to cards and back (seats: %i, viewer: %i)', (size, viewer) => {
		const layout = open(size, viewer);
		const at = { x: 123, y: 456 };
		expectPoint(layout.toPixels(layout.toCards(at)), at);
		expectPoint(layout.toPixels(layout.turn(layout.toBoard(at))), at);
		expectPoint(layout.cardCorner(layout.cardMiddle(at)), at);
		expectPoint(layout.turnReach(layout.turnReach(at)), at);
	});

	test.each([[2, 0], [4, 3]])('finds the piles on both sides (seats: %i, viewer: %i)', (size, viewer) => {
		const layout = open(size, viewer);
		for (const pile of piles(size)) {
			for (const side of [-1, 1]) {
				const beside = layout.pileBeside(pile, side);
				if (beside != null) expect(layout.pile(beside).x - layout.pile(pile).x).toBeCloseTo(side * layout.pitch);
			}
		}
		expect(piles(size).flatMap(pile => [-1, 1].filter(side => layout.pileBeside(pile, side) == null))).toHaveLength(2);
	});

	test('catches a card near a pile or the next place of a column', () => {
		const layout = open(2, 0);
		const { w, h } = layout;
		const pile = layout.pile(3);
		expect(layout.pileCatch(3, pile)).toBe(0);
		expect(layout.pileCatch(3, { x: pile.x + 0.8 * w, y: pile.y })).toBeCloseTo(0.8 * w);
		expect(layout.pileCatch(3, { x: pile.x + 0.95 * w, y: pile.y })).toBeNull();
		expect(layout.pileCatch(3, { x: pile.x, y: pile.y - 0.95 * h })).toBeNull();
		const next = layout.column(0, 1, 4, 3);
		expect(layout.columnCatch(1, 3, next)).toBe(0);
		expect(layout.columnCatch(1, 3, layout.column(0, 1))).toBe(0);
		expect(layout.columnCatch(1, 3, { x: next.x, y: next.y + 0.5 * h })).toBeCloseTo(0.5 * h);
		expect(layout.columnCatch(1, 3, { x: next.x, y: next.y + 0.95 * h })).toBeNull();
		expect(layout.columnCatch(1, 3, { x: next.x - 0.95 * w, y: next.y })).toBeNull();
	});

	test('hits a card only within its edges', () => {
		const layout = open(2, 0);
		const { x, y } = layout.stock(0);
		expect(layout.onCard({ x, y }, { x, y })).toBe(true);
		expect(layout.onCard({ x, y }, { x: x + layout.w + 1, y })).toBe(false);
		expect(layout.onCard({ x, y }, { x, y: y + layout.h + 1 })).toBe(false);
	});

	test('is not sized without a canvas', () => {
		expect(new Layout(2, 0, null)).toMatchObject({ sized: false, w: 1 });
		expect(open(2, 0).sized).toBe(true);
	});
});

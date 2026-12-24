/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { deckSize } from 'misskey-games/daifugo/index.js';
import { TALL, WIDE } from './helper.js';
import type { Rectangle } from '@/utility/tabletop/shapes.js';
import { Layout, nearness } from '@/utility/daifugo/layout.js';
import { UNIT } from '@/utility/tabletop/card-design.js';

const SIZES = [3, 4, 5, 6, 7, 8];
const CANVASES = { wide: WIDE, tall: TALL };
const TABLES = (['wide', 'tall'] as const).flatMap(canvas => SIZES.flatMap(size => [0, size - 1, null].map(viewer => ({ canvas, size, viewer }))));
const BEFORE = { wide: 71.8, tall: 80.5 };

const players = (size: number) => [...Array(size).keys()];
const inside = (outer: Rectangle, { x, y, w, h }: Rectangle) => x >= outer.x - 1e-6 && y >= outer.y - 1e-6 && x + w <= outer.x + outer.w + 1e-6 && y + h <= outer.y + outer.h + 1e-6;
const meets = (a: Rectangle, b: Rectangle) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

function expectApart(places: Record<string, Rectangle>): void {
	const entries = Object.entries(places);
	expect(entries.flatMap(([name, place], index) => entries.slice(index + 1).filter(([, other]) => meets(place, other)).map(([other]) => `${name} meets ${other}`))).toEqual([]);
}

describe.each(TABLES)('Layout ($canvas, seats: $size, viewer: $viewer)', ({ canvas, size, viewer }) => {
	const { width, height } = CANVASES[canvas];
	const whole = { x: 0, y: 0, w: width, h: height };
	const layout = new Layout(size, viewer, CANVASES[canvas]);
	const { w, h } = layout;
	const others = players(size).filter(player => player !== viewer);
	const card = ({ x, y }: { x: number; y: number }): Rectangle => ({ x, y, w, h });
	const belt = (at: { x: number; y: number }): Rectangle => ({ x: at.x - 40 * UNIT * w, y: at.y, w: 40 * UNIT * w, h: 36 * UNIT * w });
	const former = (player: number): Rectangle => {
		const { x, y } = layout.formerPlace(player);
		return { x: x - 8 * UNIT * w, y: y - 10 * UNIT * w, w: 16 * UNIT * w, h: 20 * UNIT * w };
	};
	const ownPlaces: Record<string, Rectangle> = viewer != null ? { avatar: { ...layout.avatar(viewer), w, h: w }, total: belt(layout.total(viewer, 40)), place: former(viewer) } : {};
	const signs = Object.fromEntries([[0, 1], [1, 2], [3, 1]].map(([column, columns]) => [`sign ${column}`, layout.strength(column, columns)]));

	test('keeps the places apart and on the table', () => {
		const places = { ...Object.fromEntries(others.map(player => [`seat ${player}`, layout.seatArea(player, 0)])), pile: layout.pileArea(0), field: layout.fieldArea(0), gavel: layout.gavelArea(0), button: layout.button, ...signs, ...ownPlaces };
		expectApart(places);
		for (const place of Object.values(places)) expect(inside(whole, place)).toBe(true);
	});

	test('keeps the former place inside its seat and apart from the rest of it', () => {
		for (const player of others) {
			const parts = { place: former(player), avatar: { ...layout.avatar(player), w, h: w }, total: belt(layout.total(player, 40)), hand: layout.handArea(player, 0), count: belt(layout.count(player, 40)) };
			expectApart(parts);
			for (const part of Object.values(parts)) expect(inside(layout.seatArea(player, 0), part)).toBe(true);
		}
	});

	test('keeps the standings apart from everything that stays', () => {
		const standings = Object.fromEntries(players(size).map(index => [`standing ${index}`, layout.standing(index)]));
		expectApart({ ...standings, field: layout.fieldArea(0), button: layout.button, ...signs, ...ownPlaces });
		for (const [index, place] of Object.values(standings).entries()) {
			expect(inside(whole, place)).toBe(true);
			expect(inside(place, { ...layout.standingAvatar(index), w, h: w })).toBe(true);
		}
	});

	test('keeps every lying card in its area', () => {
		for (const player of others) {
			for (const index of [0, 16]) expect(inside(layout.handArea(player, 0), card(layout.held(player, 17, index)))).toBe(true);
		}
		for (let index = 0; index < deckSize(size) % size; index++) expect(inside(layout.pileArea(0), card(layout.blind(index)))).toBe(true);
		expect(inside(layout.pileArea(0), card(layout.discards))).toBe(true);
		for (const count of [1, 4, 6, 13]) for (const latest of [true, false]) for (const index of [0, count - 1]) expect(inside(layout.fieldArea(0), card(layout.played(count, index, latest)))).toBe(true);
		for (const counts of [[2], [1], [2, 1]]) {
			const slots = Object.fromEntries(counts.flatMap((count, trade) => Array.from({ length: count }, (_, index) => [`${trade} ${index}`, card(layout.given(counts, trade, index))])));
			expectApart(slots);
			for (const slot of Object.values(slots)) expect(inside(layout.fieldArea(0), slot)).toBe(true);
		}
	});

	test.runIf(viewer != null)('shows the rank and the suit of every held card in one fan', () => {
		const most = Math.floor(deckSize(size) / size) + 2;
		for (let count = 1; count <= most; count++) {
			const fan = layout.fan(count);
			const spots = Array.from({ length: count }, (_, index) => layout.own(fan, index, 0));
			const scale = nearness(2) * w;
			for (const [index, { x, y, angle }] of spots.entries()) {
				for (const [across, down] of [[4, 4], [24, 4], [4, 48], [24, 48]]) {
					const dx = (across * UNIT - 0.5) * scale;
					const dy = down * UNIT * scale - h / w * scale / 2;
					const at = { x: x + w / 2 + dx * Math.cos(angle) - dy * Math.sin(angle), y: y + h / 2 + dx * Math.sin(angle) + dy * Math.cos(angle) };
					expect(inside(whole, { ...at, w: 0, h: 0 })).toBe(true);
					expect(spots.slice(index + 1).some(above => layout.onHeld(above, { x: at.x, y: at.y }))).toBe(false);
				}
			}
			expect(spots.every(({ y }, index) => index === 0 || Math.abs(y - spots[count - 1 - index].y) < 1e-6)).toBe(true);
		}
	});

	test.runIf(viewer != null)('draws the cards larger than one fixed arrangement did', () => {
		expect(w).toBeGreaterThanOrEqual(BEFORE[canvas]);
	});

	test('carries a hand between its own seat and the field', () => {
		const { x, y, w: across, h: down } = layout.fieldArea(0);
		for (const player of players(size)) {
			const middle = layout.fromApproach(player, { x: 0, y: 1 });
			expect(middle.x).toBeCloseTo(x + across / 2);
			expect(middle.y).toBeCloseTo(y + down / 2);
			const back = layout.toApproach(player, layout.fromApproach(player, { x: 0.5, y: 0.25 }));
			expect(back.x).toBeCloseTo(0.5);
			expect(back.y).toBeCloseTo(0.25);
		}
	});
});

test('is not sized without a canvas', () => {
	expect(new Layout(3, 0, null)).toMatchObject({ sized: false, w: 1 });
	expect(new Layout(3, 0, WIDE).sized).toBe(true);
});

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { drawCards } from './cards.js';
import { CLOCK_SIZE } from './clock.js';
import { COUNT } from './layout.js';
import type { Board } from './board.js';
import type { Clock } from './clock.js';
import type { Display } from './display.js';
import type { Gavel } from './gavel.js';
import type { Hands } from './hands.js';
import type { Match } from './match.js';
import type { Signs } from './signs.js';
import type { Standings } from './standings.js';
import type { Color, Frame, Measure, Panel, Rectangle } from '@/utility/tabletop/shapes.js';
import { CORNER, UNIT } from '@/utility/tabletop/card-design.js';
import { drawHand } from '@/utility/tabletop/hand.js';
import { FACE, FELT, INK, blend, fade, glow, mix, shade, tint, white } from '@/utility/tabletop/shapes.js';
import { avatarToken } from '@/utility/tabletop/token.js';

const { max, min } = Math;

const FAINT = 1e-3;
const INNER = 3;
const OUTER = 5;
const SOCKET = 2 * UNIT;
const SOCKET_SHADE = 0.140625;
const SOCKET_FLOOR = blend(FELT, shade(1), SOCKET_SHADE);
const BUTTON_HEIGHT = 4 * UNIT;
const EDGE = 4 * UNIT;
const VIEW_LEAN = 0.75;
const DIGIT = { height: COUNT * UNIT, size: 34 * UNIT, pitch: 19 * UNIT };
const BELT_MARGIN = DIGIT.height * 4;
const PLACE_SIZE = 24 * UNIT;
const TOTAL_SIZE = 26 * UNIT;

const counterWidth = (digits: number): number => digits * 19 + BELT_MARGIN;

type TableState = { board: Board; match: Match; hands: Hands; clock: Clock; gavel: Gavel; signs: Signs; standings: Standings; display: Display };

function drawZones({ layout, size, viewer }: Board): Panel[] {
	const deep = UNIT * layout.w;
	const box = (area: Rectangle & { round: number }, fill: Color, depth: number): Panel => ({ kind: 'box', ...area, fill, depth });
	return [
		box(layout.fieldArea(OUTER), shade(0.25), 4 * deep),
		box(layout.pileArea(OUTER), shade(0.125), 2 * deep),
		box(layout.gavelArea(OUTER), shade(0.125), 2 * deep),
		...Array.from({ length: size }, (_, player) => player).filter(player => player !== viewer).flatMap(player => [
			box(layout.seatArea(player, OUTER), glow(0.125), 0),
			box(layout.handArea(player, INNER), shade(0.125), 2 * deep),
		]),
	];
}

function drawSeats(frame: Frame, { board: { layout, viewer, size }, match: { seats }, display, standings }: TableState, measure: Measure): void {
	const { w } = layout;
	for (let player = 0; player < size; player++) {
		const { total, count, place, former, formerPlace, present, marked } = display.seats[player];
		const chair = layout.avatar(player);
		frame.panels.push({ kind: 'token', ...chair, size: w, fill: shade(SOCKET_SHADE), depth: SOCKET * w });
		if (former.value >= FAINT) {
			const { x, y } = layout.formerPlace(player);
			const text = String(formerPlace);
			frame.labels.push({ kind: 'text', text, size: PLACE_SIZE * w, bold: true, ground: 'felt', color: fade(FACE, former.value), x: x - measure(text, PLACE_SIZE * w, true) / 2, y });
		}
		total.draw(frame, w, layout.total(player, counterWidth(2)), DIGIT, measure);
		const opened = player === viewer ? 1 - standings.height(size - 1) : 1;
		const finish = layout.finish(player, counterWidth(1));
		if (opened >= FAINT) place.draw(frame, w, { x: finish.x, y: finish.y + DIGIT.height * w * (1 - opened) / 2 }, { ...DIGIT, height: DIGIT.height * opened }, measure);
		if (player !== viewer) count.draw(frame, w, layout.count(player, counterWidth(2)), DIGIT, measure);
		const seat = seats[player];
		if (seat != null) frame.avatars.push(avatarToken(w, seat.user, display.avatar(player, standings), present.value, marked.value));
	}
}

function drawAwaited(frame: Frame, { board: { layout }, display }: TableState): void {
	const { w, h } = layout;
	for (const { awaited: { value: opacity }, trade } of display.seats) {
		if (trade == null || opacity < FAINT) continue;
		for (let card = 0; card < trade.counts[trade.index]; card++) {
			const { x, y } = layout.given(trade.counts, trade.index, card);
			frame.panels.push({ kind: 'box', x, y, w, h, round: CORNER * w, fill: shade(0.25 * opacity), depth: SOCKET * w * opacity });
		}
	}
}

function drawStandings(frame: Frame, { board: { layout, viewer }, standings }: TableState, measure: Measure): void {
	const { w } = layout;
	for (const [index, { player, place, total }] of standings.shown?.standings.entries() ?? []) {
		const shown = standings.height(index);
		if (shown < FAINT) continue;
		const cell = layout.standing(index);
		const won = standings.shown?.winners?.includes(player) === true;
		frame.panels.push({ kind: 'box', ...cell, fill: glow((won ? 0.75 : player === viewer ? 0.3125 : 0.125) * shown), depth: 0 });
		for (const { text, size, at } of [{ text: String(place), size: PLACE_SIZE * w, at: 11 }, { text: String(total), size: TOTAL_SIZE * w, at: 102 }]) {
			frame.labels.push({ kind: 'text', text, size, bold: true, ground: 'felt', color: fade(FACE, shown), x: cell.x + (cell.w - measure(text, size, true)) / 2, y: cell.y + at * UNIT * w });
		}
	}
}

function drawButton(frame: Frame, { board: { layout }, display: { button } }: TableState, text: string, measure: Measure): void {
	const on = button.on.value;
	if (on < FAINT) return;
	const { w } = layout;
	const box = layout.button;
	const thick = BUTTON_HEIGHT * w;
	const height = max(on - button.sunk.value / 2, 0) * thick;
	const top = box.y + thick - height;
	const shape = { kind: 'box' as const, ...box, h: box.h - thick, round: CORNER * w };
	frame.panels.push({ ...shape, h: box.h, fill: shade(SOCKET_SHADE * on), depth: SOCKET * w * on });
	frame.panels.push({ ...shape, y: top, fill: fade(blend(SOCKET_FLOOR, FACE, on), min(8 * on, 1)), depth: -height / VIEW_LEAN, bevel: EDGE * on * w });
	const size = min(24 * UNIT * w, 24 * UNIT * w * (box.w - 2 * thick) / measure(text, 24 * UNIT * w, true));
	const inked = min(2 * on, 1);
	frame.labels.push({ kind: 'text', text, size, bold: true, ground: inked < 0.5 ? 'felt' : 'paper', color: blend(white(0), INK, inked), x: box.x + (box.w - measure(text, size, true)) / 2, y: mix(box.y + box.h / 2, top + shape.h / 2, on) });
}

function drawHands(frame: Frame, { board: { layout, viewer }, match: { seats }, display, hands }: TableState): void {
	for (const [player, { seen: { value: seen } }] of display.seats.entries()) {
		const tip = hands.tip(player);
		if (player !== viewer && tip != null && seen >= FAINT) drawHand(frame, layout.w, tip, tint(seats, player), seen, 0);
	}
}

export function drawFrame(state: TableState, measure: Measure, closeLabel: string): Frame {
	const { board, clock, gavel, signs } = state;
	const { layout } = board;
	const { cards, raised } = drawCards(board);
	const frame: Frame = {
		cards, raised, panels: drawZones(board), hands: [], labels: [], avatars: [], cardWidth: layout.w,
		figures: { flat: signs.figures(layout), standing: gavel.figures(layout.block, layout.w * UNIT) },
	};
	drawAwaited(frame, state);
	drawStandings(frame, state, measure);
	drawSeats(frame, state, measure);
	drawButton(frame, state, closeLabel, measure);
	clock.draw(frame, layout.w, layout.clock(CLOCK_SIZE.pitch / UNIT), CLOCK_SIZE, measure);
	drawHands(frame, state);
	return frame;
}

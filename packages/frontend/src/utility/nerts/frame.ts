/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { ranking } from 'misskey-games';
import { CARD_COLORS } from 'misskey-games/nerts/index.js';
import { drawCards } from './cards.js';
import { FAINT } from './display.js';
import { SEAT_PARTS } from './layout.js';
import { GAUGE_KEYS } from './status.js';
import type { Seat } from 'misskey-games';
import type { Board } from './board.js';
import type { Display, HandDisplay, SeatDisplay } from './display.js';
import type { Layout } from './layout.js';
import type { Match } from './match.js';
import type { ButtonLabels, SeatStatus, Status } from './status.js';
import type { Area, Frame, Measure, Panel } from '@/utility/tabletop/shapes.js';
import { ASPECT, CORNER, UNIT } from '@/utility/tabletop/card-design.js';
import { drawHand } from '@/utility/tabletop/hand.js';
import { FACE, FELT, INK, LOCK_DIM, MARK, TINTS, blend, fade, glow, mix, shade, tint, white } from '@/utility/tabletop/shapes.js';
import { avatarToken } from '@/utility/tabletop/token.js';

const { max, min } = Math;

const INNER = 3 * UNIT;
const OUTER = 5 * UNIT;
const LOCK_LINE = UNIT;
const EDGE = 4 * UNIT;
const SOCKET = 2 * UNIT;
const SOCKET_SHADE = 0.140625;
const SOCKET_FLOOR = blend(FELT, shade(1), SOCKET_SHADE);
const BUTTON_HEIGHT = 4 * UNIT;
const VIEW_LEAN = 0.75;
const TOTAL = { height: 36 * UNIT, size: 34 * UNIT, pitch: 19 * UNIT };
const ROUND = { height: 24 * UNIT, size: 26 * UNIT, pitch: 15 * UNIT };
const GAUGE = { height: 16 * UNIT, size: 18 * UNIT, pitch: 11 * UNIT };
const GAUGE_LABELS = { ping: 'ping', jitter: 'jitt', loss: 'loss' };
const SPENT = TINTS[CARD_COLORS.indexOf('orange')];

function drawZones({ layout, places }: Board, player: number | null): Panel[] {
	const { w } = layout;
	return [
		{ kind: 'box', ...layout.riverArea(OUTER), fill: shade(0.25), depth: 4 * UNIT * w },
		...places.map(({ player: owner }) => ({ kind: 'box' as const, ...layout.seatArea(owner, OUTER), fill: glow(owner === player ? 0.3125 : 0.125), depth: 0 })),
		...places.flatMap(({ player: owner }) => SEAT_PARTS.map(part => ({
			kind: 'box' as const,
			...layout.partArea(owner, part, INNER),
			fill: shade(owner === player ? 0.1875 : 0.125),
			depth: 2 * UNIT * w,
		}))),
	];
}

function drawSeat(frame: Frame, layout: Layout, display: SeatDisplay, status: SeatStatus, seated: boolean, measure: Measure): void {
	const { w, pitch } = layout;
	const { player } = status;
	const { x, y } = layout.chair(player);
	const low = display.low.value;
	if (low > FAINT) frame.panels.push({ kind: 'box', ...layout.nertsArea(player, INNER), fill: fade(MARK, low / 4), depth: 0, border: { color: fade(MARK, low), width: 2 * UNIT * w } });
	frame.panels.push({ kind: 'token', x, y, size: w, fill: shade(SOCKET_SHADE), depth: SOCKET * w });
	if (status.user != null && seated) frame.avatars.push(avatarToken(w, status.user, { x, y }, display.present.value, display.marked.value));
	const right = x + pitch + w;
	display.total.draw(frame, w, { x: right, y }, TOTAL, measure);
	display.round.draw(frame, w, { x: right, y: y + (1 - ROUND.height) * w }, ROUND, measure);
	const gaugeX = layout.stock(player).x;
	for (const [row, name] of GAUGE_KEYS.entries()) {
		const lineY = y + (0.5 + (row - 1) * 20 * UNIT) * w;
		frame.labels.push({ kind: 'text', text: GAUGE_LABELS[name], size: 13 * UNIT * w, bold: false, ground: 'felt', color: white(0.6), x: gaugeX, y: lineY });
		display[name].draw(frame, w, { x: gaugeX + w, y: lineY - GAUGE.height / 2 * w }, GAUGE, measure);
	}
}

function drawLocks(frame: Frame, { layout, locks }: Board, open: number): void {
	const shut = (held: number, area: Area) => {
		if (held > FAINT) frame.panels.push({ kind: 'box', ...area, fill: shade(LOCK_DIM * held), depth: 0, border: { color: fade(FACE, held / 2), width: LOCK_LINE * layout.w } });
	};
	shut(max(...locks.river.map(({ x }) => x)) * open, layout.riverArea(OUTER));
	for (const [player, { x }] of locks.stocks.entries()) shut(x, layout.stockArea(player, INNER));
}

function drawHands(frame: Frame, layout: Layout, displays: HandDisplay[], seats: (Seat | null)[]): void {
	const { w } = layout;
	for (const [player, { seen: { value: seen }, holding: { value: holding }, track }] of displays.entries()) {
		if (track?.trace == null || seen < FAINT) continue;
		drawHand(frame, w, layout.toPixels(track.trace.at), tint(seats, player), seen, holding);
	}
}

function drawStandings(frame: Frame, { layout, size }: Board, { ending, seats }: Match, displays: SeatDisplay[], status: Status, own: number | null, measure: Measure): void {
	const standings = ending?.standings;
	if (standings == null) return;
	const { winners, risen } = standings;
	const { w } = layout;
	const finals = status.seats.map(({ points }) => points?.total ?? 0);
	for (const [index, { player, place }] of ranking(finals, winners).entries()) {
		const cell = layout.standingArea(index);
		const chair = layout.chair(player);
		const shown = risen[size - 1 - index].x;
		const x = mix(chair.x, cell.x + 48 * UNIT * w, shown);
		const y = mix(chair.y, cell.y + (ASPECT - 1) / 2 * w, shown);
		const seat = seats[player];
		if (seat != null) frame.avatars.push(avatarToken(w, seat.user, { x, y }, displays[player].present.value, displays[player].marked.value));
		if (shown < FAINT) continue;
		frame.panels.push({ kind: 'box', ...cell, fill: glow((winners.includes(player) ? 0.75 : player === own ? 0.3125 : 0.125) * shown), depth: 0 });
		const small = 28 * UNIT * w;
		const large = 56 * UNIT * w;
		const printed = { kind: 'text', bold: true, ground: 'felt', color: fade(FACE, shown), y: cell.y + ASPECT / 2 * w } as const;
		frame.labels.push(
			{ ...printed, text: String(place), size: small, x: cell.x + 24 * UNIT * w - measure(String(place), small, true) / 2 },
			{ ...printed, text: String(finals[player]).replace('-', '−'), size: large, x: cell.x + 128 * UNIT * w },
		);
	}
}

function drawButtons(frame: Frame, layout: Layout, { beat, idle, buttons: displays }: Display, { buttons, pressed }: Status, measure: Measure, buttonLabels: ButtonLabels): void {
	const { w } = layout;
	const thick = BUTTON_HEIGHT * w;
	const size = 24 * UNIT * w;
	for (const { id, part, area: box } of buttons) {
		const display = displays[part];
		const { x, y } = box;
		const on = display.on.value;
		const calling = display.calling.value;
		const glow = max(display.glow.value, calling * beat);
		const sunk = (display.sunk.value - calling * (pressed === id ? 0 : 1)) * thick / 2;
		const height = max(on * thick - sunk, 0);
		const top = y + thick - height;
		const inked = min(2 * on, 1);
		const shape = { kind: 'box' as const, ...box, h: box.h - thick, round: CORNER * w };
		if (on < 0.998) frame.panels.push({ ...shape, h: box.h, fill: shade(SOCKET_SHADE), depth: SOCKET * w });
		if (on > 0.002) frame.panels.push({ ...shape, y: top, fill: fade(blend(SOCKET_FLOOR, blend(FACE, MARK, glow), on), min(8 * on, 1)), depth: -height / VIEW_LEAN, bevel: EDGE * on * w });
		const text = buttonLabels[id];
		const fitted = min(size, size * (box.w - thick * 2) / measure(text, size, true));
		frame.labels.push({ kind: 'text', text, size: fitted, bold: true, ground: inked < 0.5 ? 'felt' : 'paper', color: blend(white(0.5), INK, inked), x: x + (box.w - measure(text, fitted, true)) / 2, y: mix(y + box.h / 2, top + shape.h / 2, on) });
		if (id !== 'stuck') continue;
		for (const [index, { value: spent }] of idle.entries()) {
			const dot = 6 * UNIT * w;
			frame.panels.push({ kind: 'box', x: x + (box.w - dot) / 2 + (index - (idle.length - 1) / 2) * 2 * dot, y: top + shape.h - 2 * dot, w: dot, h: dot, round: dot / 2, depth: UNIT * w, fill: blend(blend(white(0.2), fade(INK, 0.2), on), blend(MARK, SPENT, on), spent) });
		}
	}
}

export function drawFrame(board: Board, match: Match, display: Display, status: Status, player: number | null, measure: Measure, buttonLabels: ButtonLabels): Frame {
	const { layout } = board;
	const frame: Frame = { cards: drawCards(board, match.seats, 1 - display.standings.value), panels: drawZones(board, player), hands: [], labels: [], avatars: [], cardWidth: layout.w };
	for (const seat of status.seats) drawSeat(frame, layout, display.seats[seat.player], seat, !status.ranking, measure);
	drawLocks(frame, board, 1 - display.standings.value);
	drawStandings(frame, board, match, display.seats, status, player, measure);
	drawButtons(frame, layout, display, status, measure, buttonLabels);
	drawHands(frame, layout, display.hands, match.seats);
	return frame;
}

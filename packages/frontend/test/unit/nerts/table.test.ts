/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { Game } from 'misskey-games/nerts/index.js';
import { MARK } from '@/utility/tabletop/shapes.js';
import { CANVAS, arranging, cardId, drag, draw, emptySlots, facesIn, finished, gathering, openTable, ownStock, pilePoints, playing, pointAt, push, run, seat, snapshot, tallied } from './helper.js';
import type { Point } from 'misskey-games';
import type { Card, Event, StateMessage, View } from 'misskey-games/nerts/index.js';
import type { Table } from '@/utility/nerts/table.js';

const OWN = 'c0';

function endedView(): View {
	const river = [0, 1].map(owner => Array.from({ length: 4 }, (_, index) => cardId(owner, 0, index + 1)));
	return {
		center: Array.from({ length: 8 }, (_, pile) => river[pile] ?? []),
		idle: 0,
		ended: true,
		players: [0, 1].map(owner => ({
			nerts: owner,
			top: owner === 0 ? null : cardId(owner, 0, 9),
			columns: [[cardId(owner, 1, 12)], [cardId(owner, 2, 8)], [cardId(owner, 3, 10)], [cardId(owner, 1, 7)]],
			waste: [],
			stock: 52 - owner - 4 - 4,
			stuck: false,
			connected: true,
			total: 4 - 2 * owner,
		})),
	};
}

const SPADE_ACE = cardId(0, 0, 1);
const CLUB_ACE = cardId(0, 3, 1);
const SPADE_TWO = cardId(0, 0, 2);
const SPADE_THREE = cardId(0, 0, 3);
const SPADE_SEVEN = cardId(0, 0, 7);
const HEART_EIGHT = cardId(0, 1, 8);
const OTHER_ACE = cardId(1, 2, 1);

function playingView(size = 2): View {
	return {
		center: Array.from({ length: size * 4 }, () => []),
		idle: 0,
		ended: false,
		players: Array.from({ length: size }, (_, owner) => ({
			nerts: 2,
			top: owner === 0 ? SPADE_ACE : cardId(owner, 2, 1),
			columns: (owner === 0 ? [[1, 8], [0, 7], [3, 10], [2, 12]] : [[1, 9], [0, 6], [3, 11], [2, 13]]).map(([suit, rank]) => [cardId(owner, suit, rank)]),
			waste: owner === 0 ? [cardId(owner, 2, 5), CLUB_ACE] : [cardId(owner, 2, 4), cardId(owner, 3, 2)],
			stock: 44,
			stuck: false,
			connected: true,
			total: 0,
		})),
	};
}

function dealtView(): View {
	const view = playingView();
	return { ...view, players: view.players.map(player => ({ ...player, nerts: 10, waste: [], stock: 38 })) };
}

const toCenter = (player: number, card: Card, pile: number, from: 'nerts' | 'waste', revealed: Card | null): Event => ({ type: 'moved', player, from: { type: from }, to: { type: 'center', pile }, cards: [card], revealed });

function openRound(calm: boolean, view = playingView()) {
	const { table, sent } = openTable({ calm });
	table.receive(snapshot(playing(view)), OWN);
	run(table, 2);
	const piles = pilePoints(table);
	const answer = (input: number, events: Event[], player = 0) => table.receive({ type: 'answer', connection: `c${player}`, input, player, events }, OWN);
	const refuse = (input: number) => table.receive({ type: 'refusal', connection: OWN, input, player: 0, reason: 'stale' }, OWN);
	return { table, sent, piles, answer, refuse };
}

function openDeal(seconds = 0.3) {
	const opened = openTable();
	opened.table.receive(snapshot(playing(dealtView())), OWN);
	run(opened.table, seconds);
	return opened;
}

function expectAt(table: Table, card: Card, { x, y }: Point) {
	const at = pointAt(table, card);
	expect(at.x).toBeCloseTo(x, 0);
	expect(at.y).toBeCloseTo(y, 0);
}

describe('Table after a round', () => {
	test.each([false, true])('waits for the tally signal and then asks for the next round once (calm: %s)', calm => {
		const { table, sent } = openTable({ calm });
		table.receive(snapshot(arranging(endedView())), OWN);
		run(table, 20);
		expect(table.moving).toBe(false);
		expect(sent).toEqual([]);
		table.receive(snapshot(tallied(endedView())), OWN);
		run(table, 20);
		expect(sent).toEqual([{ type: 'ready', ready: true }]);
	});

	test('announces the winner only after the tally signal', () => {
		const { table, sent } = openTable();
		table.receive(snapshot(arranging(endedView(), [0])), OWN);
		run(table, 20);
		expect(table.takeSounds().map(({ kind }) => kind)).not.toContain('win');
		table.receive(snapshot(finished(endedView(), [0])), OWN);
		run(table, 20);
		expect(table.takeSounds().map(({ kind }) => kind)).toContain('win');
		expect(sent).toEqual([]);
	});

	test('spreads the call at the same pace when the canvas changes meanwhile', () => {
		const call: Event = { type: 'ended', by: 1, points: [0, 0] };
		const locks = (table: Table) => draw(table, 1 / 60).panels.flatMap(({ fill, border }) => border != null && fill[1] === 0 ? [border.color[3].toFixed(6)] : []);
		const [changed, unchanged] = [openRound(false).table, openRound(false).table];
		unchanged.resize(CANVAS.width / 2, CANVAS.height / 2);
		for (const table of [changed, unchanged]) {
			table.receive({ type: 'events', events: [call] }, OWN);
			run(table, 0.05);
		}
		changed.resize(CANVAS.width / 2, CANVAS.height / 2);
		for (let count = 0; count < 60; count++) expect(locks(changed)).toEqual(locks(unchanged));
		expect(locks(changed)).not.toEqual([]);
	});
});

describe('Table after a match', () => {
	test.each([[false, 0], [true, 0], [false, null]])('closes from the result once everyone is ranked (calm: %s, player: %s)', (calm, player) => {
		const { table, sent, closes } = openTable({ calm, player });
		table.receive(snapshot(finished(endedView(), [0])), OWN);
		run(table, 20);
		push(table, 'close');
		expect(closes).toHaveLength(1);
		expect(sent).toEqual([]);
	});

	test.each([[false, 'ranked'], [true, 'ranked'], [false, 'tallied'], [true, 'tallied']])('shows the final totals at once when it opens on a result (calm: %s, %s)', (calm, type) => {
		const { table } = openTable({ calm });
		table.receive(snapshot(type === 'ranked' ? finished(endedView(), [0]) : tallied(endedView())), OWN);
		const totals = () => draw(table).labels.flatMap(label => label.kind === 'numeral' && label.shift === 0 && label.size === table.layout.w * 34 / 64 ? [label.text] : []).sort();
		expect(totals()).toEqual(['2', '4']);
		run(table, 0.5);
		expect(totals()).toEqual(['2', '4']);
	});

	test.each([false, true])('clears the centre when a surrender follows the tally (calm: %s)', calm => {
		const { table } = openTable({ calm });
		table.receive(snapshot(arranging(endedView())), OWN);
		run(table, 1);
		table.receive(snapshot(tallied(endedView())), OWN);
		run(table, 20);
		table.receive(snapshot(finished(endedView(), [0])), OWN);
		run(table, 20);
		expect(facesIn(table).filter(({ y }) => Math.abs(y - CANVAS.height / 2) < 1)).toEqual([]);
	});

	test.each([0.1, 0.3, 0.5, 1, 3])('ends the deal with the result of a surrender after %f seconds without a jump', seconds => {
		const { table, closes } = openDeal(seconds);
		const positions = () => draw(table).cards.flatMap(shape => shape.kind === 'face' || shape.kind === 'back' ? [[shape.x, shape.y].map(Math.round).join()] : []).sort();
		const before = new Set(positions());
		table.receive(snapshot(finished(dealtView(), [0])), OWN);
		expect(positions().filter(at => !before.has(at))).toEqual([]);
		run(table, 1.5);
		expect(facesIn(table)).toHaveLength(10);
		table.takeSounds();
		run(table, 20);
		expect(table.takeSounds().filter(({ kind }) => kind === 'touch')).toEqual([]);
		expect(table.moving).toBe(false);
		expect(facesIn(table)).toHaveLength(10);
		push(table, 'close');
		expect(closes).toHaveLength(1);
	});

	test('deals the first round card by card', () => {
		const { table } = openTable();
		table.receive(snapshot(playing(dealtView())), OWN);
		expect(table.moving).toBe(true);
		run(table, 20);
		expect(table.moving).toBe(false);
		expect(table.takeSounds().filter(({ kind }) => kind === 'touch').length).toBeGreaterThan(5);
	});
});

test('Table takes back being ready when the button is pushed again', () => {
	const { table, sent } = openTable({ calm: true });
	table.receive(snapshot(gathering), OWN);
	run(table, 1);
	push(table, 'ready');
	table.receive({ type: 'seats', seats: [seat(0, { ready: true }), seat(1)] }, OWN);
	run(table, 1);
	push(table, 'ready');
	expect(sent).toEqual([{ type: 'ready', ready: true }, { type: 'ready', ready: false }]);
});

test('Table answers a push where the button was last drawn', () => {
	const { table } = openTable({ calm: true });
	table.receive(snapshot(gathering), OWN);
	draw(table);
	const { x, y } = table.layout.button('nerts');
	table.resize(CANVAS.width / 2, CANVAS.height / 2);
	expect(table.press(x + 1, y + 1)).toBe(true);
	draw(table);
	expect(table.press(x + 1, y + 1)).toBe(false);
});

describe('Table awaiting', () => {
	test.each([
		[true, {}, {}],
		[true, {}, { connected: false }],
		[false, {}, { away: true }],
		[false, {}, { ready: true }],
	])('is %s once ready after a round when the other seat is %o %o', (awaiting, own, other) => {
		const { table } = openTable();
		table.receive(snapshot(arranging(endedView()), { seats: [seat(0, own), seat(1, other)] }), OWN);
		expect(table.awaiting).toBe(false);
		table.receive(snapshot(arranging(endedView()), { seats: [seat(0, { ...own, ready: true }), seat(1, other)] }), OWN);
		expect(table.awaiting).toBe(awaiting);
	});
});

describe('Table drawing loop', () => {
	test.each([false, true])('draws the same frame however often it is asked (calm: %s)', calm => {
		const { table } = openTable({ calm });
		table.receive(snapshot(arranging(endedView())), OWN);
		run(table, 0.2);
		table.receive({ type: 'seats', seats: [seat(0, { ready: true }), seat(1)] }, OWN);
		const first = draw(table, 1 / 60);
		for (let count = 0; count < 3; count++) expect(draw(table)).toEqual(first);
	});

	test.each([false, true])('keeps moving until a change that begins while drawing is shown (calm: %s)', calm => {
		const { table } = openTable({ calm });
		table.receive(snapshot(gathering), OWN);
		run(table, 1);
		expect(table.moving).toBe(false);
		table.receive({ type: 'seats', seats: [seat(0, { ready: true }), seat(1, { ready: true })] }, OWN);
		draw(table);
		expect(table.moving).toBe(true);
		run(table, 1);
		expect(table.moving).toBe(false);
	});

	test('rests while a calm turn waits for its answer', () => {
		const { table, sent } = openRound(true);
		const { x, y } = ownStock(table);
		table.press(x, y);
		expect(sent).toEqual([{ type: 'turn' }]);
		run(table, 1);
		expect(table.moving).toBe(false);
	});

	test('draws a card picked up by a resting hand', () => {
		const { table } = openRound(true);
		const hand = { inputs: 0, at: { x: 3, y: 2 }, reach: { x: 0, y: 0 }, ping: 1, jitter: 1, loss: 0 };
		table.receiveHand('c1', { ...hand, time: 0, card: null });
		run(table, 1);
		expect(table.receiveHand('c1', { ...hand, time: 1, card: null })).toBe(false);
		expect(table.receiveHand('c1', { ...hand, time: 2, card: OTHER_ACE })).toBe(true);
	});

	test('ignores the own hand, an older one and one without a seat', () => {
		const { table } = openRound(true);
		const hand = { inputs: 0, at: { x: 3, y: 2 }, card: null, reach: { x: 0, y: 0 }, ping: 1, jitter: 1, loss: 0 };
		expect(table.receiveHand(OWN, { ...hand, time: 5 })).toBe(false);
		expect(table.receiveHand('stranger', { ...hand, time: 5 })).toBe(false);
		expect(table.receiveHand('c1', { ...hand, time: 5 })).toBe(true);
		expect(table.receiveHand('c1', { ...hand, time: 4, at: { x: 1, y: 1 } })).toBe(false);
	});
});

describe('Table while dealing', () => {
	const answer = (events: Event[]): StateMessage => ({ type: 'answer', connection: 'c1', input: 0, player: 1, events });

	test.each<StateMessage>([
		answer([]),
		answer([{ type: 'stuck', player: 1, declared: true }]),
		{ type: 'events', events: [{ type: 'connected', player: 1, connected: false }] },
		{ type: 'audience', audience: [] },
	])('goes on when no pile changes: %o', message => {
		const [table, undisturbed] = [openDeal().table, openDeal().table];
		table.receive(message, OWN);
		for (let count = 0; count < 300; count++) expect(draw(table, 1 / 60).cards).toEqual(draw(undisturbed, 1 / 60).cards);
	});

	test.each([0.1, 0.3, 0.6, 1])('lets every card fly to its place when another player moves after %f seconds', seconds => {
		const { table } = openDeal(seconds);
		const places = () => draw(table).cards.flatMap(shape => shape.kind === 'face' || shape.kind === 'back' ? [[shape.x, shape.y].map(Math.round).join()] : []);
		const before = new Set(places());
		const cards = [cardId(1, 1, 3), cardId(1, 1, 4), cardId(1, 1, 5)];
		table.receive(answer([{ type: 'turned', player: 1, cards }]), OWN);
		expect(places().filter(at => !before.has(at))).toEqual([]);
		run(table, 3);
		const { table: fresh } = openTable();
		const view = dealtView();
		fresh.receive(snapshot(playing({ ...view, players: view.players.map((player, index) => index === 1 ? { ...player, waste: cards, stock: player.stock - 3 } : player) })), OWN);
		run(fresh, 3);
		expect(table.moving).toBe(false);
		expect(draw(table).cards).toEqual(draw(fresh).cards);
	});

	test('keeps a declaration that follows another snapshot', () => {
		const { table } = openDeal();
		table.receive(snapshot(playing(dealtView())), OWN);
		table.receive(answer([{ type: 'stuck', player: 1, declared: true }]), OWN);
		const marks = () => draw(table).avatars.filter(({ rim }) => rim.every((value, index) => Math.abs(value - MARK[index]) < 0.1)).length;
		run(table, 0.5);
		expect(marks()).toBe(1);
		table.receive(answer([{ type: 'turned', player: 1, cards: [cardId(1, 1, 3), cardId(1, 1, 4), cardId(1, 1, 5)] }]), OWN);
		run(table, 2);
		expect(facesIn(table)).toHaveLength(13);
		expect(marks()).toBe(1);
	});
});

test('Table lays out the nerts pile of a result that cuts off the deal', () => {
	const ended = endedView();
	const result = snapshot(tallied({ ...ended, players: ended.players.map(player => ({ ...player, nerts: 3, top: player.top ?? SPADE_SEVEN })) }));
	const [dealing, fresh] = [openDeal().table, openTable().table];
	for (const table of [dealing, fresh]) {
		table.receive(result, OWN);
		run(table, 0.5);
	}
	expect(pointAt(dealing, cardId(1, 0, 9))).toEqual(pointAt(fresh, cardId(1, 0, 9)));
});

describe('Table layout', () => {
	const lay = (size: number, player: number | null, view = playingView(size)) => {
		const { table } = openTable({ size, player, calm: true });
		table.receive(snapshot(playing(view)), OWN);
		run(table, 1);
		return table;
	};
	const sorted = (faces: ReturnType<typeof facesIn>) => faces
		.map(({ x, y, suit, rank, angle }) => [suit, rank, Math.round(x), Math.round(y), Math.round(Math.cos(angle))])
		.sort((a, b) => a.map((value, index) => value - b[index]).find(difference => difference !== 0) ?? 0);

	test.each([2, 4, 6])('is turned around for the players of the other side of %i seats', size => {
		const near = facesIn(lay(size, 0));
		const far = facesIn(lay(size, size / 2));
		expect(near).toHaveLength(size * 7);
		const centre = ({ y }: Point) => Math.abs(y - CANVAS.height / 2) < 1;
		expect(near.some(centre)).toBe(false);
		expect(sorted(far)).toEqual(sorted(near.map(face => ({ ...face, x: CANVAS.width - face.x, y: CANVAS.height - face.y, angle: face.angle + Math.PI }))));
	});

	test.each([2, 4, 6])('shows the river from the other end to the players of the other side of %i seats', size => {
		const card = cardId(0, 1, 1);
		const [near, far] = [0, size / 2].map(player => {
			const view = playingView(size);
			view.center[1] = [card];
			return pointAt(lay(size, player, view), card);
		});
		expect(near.x).toBeLessThan(CANVAS.width / 2);
		expect(near.x + far.x).toBeCloseTo(CANVAS.width);
		expect(near.y).toBeCloseTo(far.y);
	});

	test.each([[2, 0], [2, 1], [4, 1], [4, 2], [6, 5]])('puts the own cards upright on the near side (seats: %i, player: %i)', (size, player) => {
		const view = playingView(size);
		view.players[player].top = cardId(player, 3, 13);
		const own = facesIn(lay(size, player, view)).filter(({ suit, rank }) => suit === 3 && rank === 13);
		expect(own).toHaveLength(1);
		expect(own[0].y).toBeGreaterThan(CANVAS.height / 2);
		expect(own[0].angle).toBeCloseTo(0);
	});

	test.each([[2, 0], [2, 1], [4, 2]])('draws the empty piles where cards are put down (seats: %i, player: %i)', (size, player) => {
		const table = lay(size, player);
		const slots = emptySlots(table);
		for (const { x, y } of pilePoints(table, size)) expect(slots.filter(slot => Math.hypot(slot.x - x, slot.y - y) < 1)).toHaveLength(1);
	});

	test('is the same for a spectator and the first player', () => {
		expect(sorted(facesIn(lay(4, null)))).toEqual(sorted(facesIn(lay(4, 0))));
	});

	test('keeps its proportions when the canvas changes', () => {
		const table = lay(2, 0);
		const before = facesIn(table);
		const width = table.layout.w;
		table.resize(CANVAS.width / 2, CANVAS.height / 2);
		expect(table.layout.w).toBeCloseTo(width / 2);
		expect(sorted(facesIn(table))).toEqual(sorted(before.map(face => ({ ...face, x: face.x / 2, y: face.y / 2 }))));
	});

	test.each([0, 1])('shows the hand of the other player over the same card from either side (player: %i)', player => {
		const { table } = openTable({ player, calm: true });
		table.receive(snapshot(playing(playingView())), `c${player}`);
		run(table, 1);
		const other = 1 - player;
		const viewed = openTable({ player: other, calm: true }).table;
		viewed.receive(snapshot(playing(playingView())), `c${other}`);
		run(viewed, 1);
		viewed.aim(pointAt(viewed, playingView().players[other].top!));
		table.receiveHand(`c${other}`, { ...viewed.hand(), time: 0, inputs: 0, ping: 1, jitter: 1, loss: 0 });
		run(table, 1);
		const { hands: [hand] } = draw(table);
		if (hand.kind !== 'disc') throw new Error();
		expectAt(table, playingView().players[other].top!, { x: hand.x + hand.size / 2, y: hand.y + hand.size / 2 });
	});
});

describe('Table drop', () => {
	test.each([false, true])('shows a card on the centre before and after it is accepted (calm: %s)', calm => {
		const { table, sent, piles, answer } = openRound(calm);
		drag(table, pointAt(table, SPADE_ACE), piles[3]);
		expect(sent).toEqual([{ type: 'center', card: SPADE_ACE, pile: 3, onto: null }]);
		run(table, 2);
		expectAt(table, SPADE_ACE, piles[3]);
		answer(0, [toCenter(0, SPADE_ACE, 3, 'nerts', cardId(0, 1, 2))]);
		run(table, 2);
		expectAt(table, SPADE_ACE, piles[3]);
		expect(facesIn(table).filter(({ suit, rank }) => suit === 1 && rank === 2)).toHaveLength(1);
		expect(table.moving).toBe(false);
	});

	test.each([false, true])('returns a card whose move is refused (calm: %s)', calm => {
		const { table, piles, refuse } = openRound(calm);
		const home = pointAt(table, SPADE_ACE);
		drag(table, home, piles[3]);
		run(table, 2);
		refuse(0);
		run(table, 2);
		expectAt(table, SPADE_ACE, home);
		expect(table.moving).toBe(false);
	});

	test.each([false, true])('returns a card when another player took the pile first (calm: %s)', calm => {
		const { table, piles, answer, refuse } = openRound(calm);
		const home = pointAt(table, SPADE_ACE);
		drag(table, home, piles[3]);
		run(table, 0.1);
		answer(0, [toCenter(1, OTHER_ACE, 3, 'nerts', cardId(1, 1, 2))], 1);
		run(table, 0.1);
		refuse(0);
		run(table, 3);
		expectAt(table, OTHER_ACE, piles[3]);
		expectAt(table, SPADE_ACE, home);
		expect(table.moving).toBe(false);
	});

	test.each([false, true])('settles each of two moves by its own late answer (calm: %s)', calm => {
		const { table, sent, piles, answer, refuse } = openRound(calm);
		const home = pointAt(table, CLUB_ACE);
		drag(table, pointAt(table, SPADE_ACE), piles[2]);
		drag(table, home, piles[5]);
		expect(sent).toHaveLength(2);
		run(table, 3);
		answer(0, [toCenter(0, SPADE_ACE, 2, 'nerts', cardId(0, 1, 2))]);
		run(table, 3);
		expectAt(table, SPADE_ACE, piles[2]);
		expectAt(table, CLUB_ACE, piles[5]);
		refuse(1);
		run(table, 3);
		expectAt(table, SPADE_ACE, piles[2]);
		expectAt(table, CLUB_ACE, home);
	});

	test.each([false, true])('keeps only the move that a new snapshot leaves unanswered (calm: %s)', calm => {
		const { table, piles, answer } = openRound(calm);
		const home = pointAt(table, SPADE_ACE);
		drag(table, home, piles[2]);
		drag(table, pointAt(table, CLUB_ACE), piles[5]);
		run(table, 2);
		table.receive(snapshot(playing(playingView()), { answered: { [OWN]: 0 } }), OWN);
		run(table, 2);
		expectAt(table, SPADE_ACE, home);
		expectAt(table, CLUB_ACE, piles[5]);
		answer(1, [toCenter(0, CLUB_ACE, 5, 'waste', null)]);
		run(table, 2);
		expectAt(table, CLUB_ACE, piles[5]);
	});

	test.each([[false, true], [true, true], [false, false], [true, false]])('moves a card between columns at once and follows the answer (calm: %s, accepted: %s)', (calm, accepted) => {
		const { table, sent, answer, refuse } = openRound(calm);
		const home = pointAt(table, SPADE_SEVEN);
		const target = pointAt(table, HEART_EIGHT);
		drag(table, home, target);
		expect(sent).toEqual([{ type: 'column', card: SPADE_SEVEN, column: 0, onto: HEART_EIGHT }]);
		run(table, 2);
		const placed = pointAt(table, SPADE_SEVEN);
		expect(placed.x).toBeCloseTo(target.x, 0);
		expect(placed.y).toBeGreaterThan(target.y);
		if (accepted) answer(0, [{ type: 'moved', player: 0, from: { type: 'column', column: 1 }, to: { type: 'column', column: 0 }, cards: [SPADE_SEVEN], revealed: null }]);
		else refuse(0);
		run(table, 2);
		expectAt(table, SPADE_SEVEN, accepted ? placed : home);
	});

	test.each([false, true])('asks for nothing when a card is let go where it does not fit (calm: %s)', calm => {
		const { table, sent, piles } = openRound(calm);
		const home = pointAt(table, SPADE_SEVEN);
		drag(table, home, piles[3]);
		run(table, 2);
		expect(sent).toEqual([]);
		expectAt(table, SPADE_SEVEN, home);
	});

	test('puts only single cards on the centre', () => {
		const two = cardId(0, 0, 2);
		const view = playingView();
		view.center[1] = [cardId(1, 0, 1)];
		view.players[0].columns[0] = [two, cardId(0, 1, 1)];
		const { table, sent, piles } = openRound(true, view);
		const home = pointAt(table, two);
		const from = { x: home.x, y: home.y - table.layout.w / 2 };
		drag(table, from, { x: piles[1].x, y: piles[1].y - table.layout.w / 2 });
		run(table, 2);
		expect(sent).toEqual([]);
		expectAt(table, two, home);
	});

	test('returns a card when the hand is interrupted', () => {
		const { table, sent, piles } = openRound(true);
		const home = pointAt(table, SPADE_ACE);
		table.press(home.x, home.y);
		table.drag(piles[3].x, piles[3].y);
		run(table, 1);
		expectAt(table, SPADE_ACE, piles[3]);
		table.abort();
		run(table, 1);
		expectAt(table, SPADE_ACE, home);
		table.lift(piles[3].x, piles[3].y);
		expect(sent).toEqual([]);
	});

	test('offers to declare stuck again after a refusal and to take it back after an acceptance', () => {
		const { table, sent, answer, refuse } = openRound(true);
		push(table, 'stuck');
		refuse(0);
		push(table, 'stuck');
		answer(1, [{ type: 'stuck', player: 0, declared: true }]);
		push(table, 'stuck');
		expect(sent).toEqual([true, true, false].map(declared => ({ type: 'stuck', declared })));
	});

	test.each([false, true])('places a card on one that still waits for its answer (calm: %s)', calm => {
		const view = playingView();
		view.players[0].waste = [cardId(0, 2, 5), SPADE_TWO];
		const { table, sent, piles } = openRound(calm, view);
		drag(table, pointAt(table, SPADE_ACE), piles[3]);
		run(table, 2);
		drag(table, pointAt(table, SPADE_TWO), piles[3]);
		run(table, 2);
		expect(sent).toEqual([{ type: 'center', card: SPADE_ACE, pile: 3, onto: null }, { type: 'center', card: SPADE_TWO, pile: 3, onto: SPADE_ACE }]);
		expectAt(table, SPADE_TWO, piles[3]);
	});

	test.each([false, true])('places a third card on two that still wait for their answers (calm: %s)', calm => {
		const view = playingView();
		view.players[0].waste = [cardId(0, 2, 5), SPADE_TWO];
		view.players[0].columns[2] = [SPADE_THREE];
		const { table, sent, piles } = openRound(calm, view);
		for (const card of [SPADE_ACE, SPADE_TWO, SPADE_THREE]) {
			drag(table, pointAt(table, card), piles[3]);
			run(table, 1);
		}
		expect(sent).toEqual([[SPADE_ACE, null], [SPADE_TWO, SPADE_ACE], [SPADE_THREE, SPADE_TWO]].map(([card, onto]) => ({ type: 'center', card, pile: 3, onto })));
	});

	test.each([false, true])('places a card on one whose earlier move to a column is answered first (calm: %s)', calm => {
		const view = playingView();
		view.players[0].waste = [cardId(0, 2, 5), SPADE_TWO];
		view.players[0].columns[0] = [cardId(0, 1, 2)];
		const { table, sent, piles, answer } = openRound(calm, view);
		drag(table, pointAt(table, SPADE_ACE), pointAt(table, cardId(0, 1, 2)));
		run(table, 1);
		drag(table, pointAt(table, SPADE_ACE), piles[3]);
		run(table, 1);
		answer(0, [{ type: 'moved', player: 0, from: { type: 'nerts' }, to: { type: 'column', column: 0 }, cards: [SPADE_ACE], revealed: cardId(0, 2, 9) }]);
		run(table, 1);
		drag(table, pointAt(table, SPADE_TWO), piles[3]);
		expect(sent.slice(1)).toEqual([{ type: 'center', card: SPADE_ACE, pile: 3, onto: null }, { type: 'center', card: SPADE_TWO, pile: 3, onto: SPADE_ACE }]);
	});

	test('frees the pile when the cards in the hand are shuffled before a refusal', () => {
		const { table, sent, piles, refuse } = openRound(true);
		drag(table, pointAt(table, CLUB_ACE), piles[3]);
		table.receive({ type: 'events', events: [{ type: 'shuffled', idle: 1 }] }, OWN);
		refuse(0);
		run(table, 1);
		drag(table, pointAt(table, SPADE_ACE), piles[3]);
		expect(sent.at(-1)).toEqual({ type: 'center', card: SPADE_ACE, pile: 3, onto: null });
	});

	test('names each turn by its own answer when a snapshot has answered an earlier one', () => {
		const { table, answer } = openRound(true);
		const { x, y } = ownStock(table);
		table.press(x, y);
		run(table, 1);
		table.press(x, y);
		run(table, 1);
		const view = playingView();
		const first = [cardId(0, 1, 3), cardId(0, 1, 4), cardId(0, 1, 5)];
		const second = [cardId(0, 2, 7), cardId(0, 2, 8), cardId(0, 2, 9)];
		view.players[0].waste.push(...first);
		view.players[0].stock -= 3;
		table.receive(snapshot(playing(view), { answered: { [OWN]: 0 } }), OWN);
		push(table, 'stuck');
		answer(1, [{ type: 'turned', player: 0, cards: second }]);
		run(table, 1);
		const points = second.map(card => pointAt(table, card));
		answer(2, [{ type: 'stuck', player: 0, declared: true }]);
		run(table, 1);
		for (const [index, card] of second.entries()) expectAt(table, card, points[index]);
	});

	test('names the turned cards only when the answer arrives', () => {
		const { table, answer } = openRound(false);
		const { x, y } = ownStock(table);
		const turned = () => facesIn(table).filter(({ suit, rank }) => suit === 1 && rank >= 3 && rank <= 5);
		table.press(x, y);
		run(table, 2);
		expect(turned()).toEqual([]);
		answer(0, [{ type: 'turned', player: 0, cards: [cardId(0, 1, 3), cardId(0, 1, 4), cardId(0, 1, 5)] }]);
		run(table, 2);
		expect(turned()).toHaveLength(3);
		expect(pointAt(table, cardId(0, 1, 3)).y).toBeLessThan(pointAt(table, cardId(0, 1, 4)).y);
		expect(pointAt(table, cardId(0, 1, 4)).y).toBeLessThan(pointAt(table, cardId(0, 1, 5)).y);
	});

	const HEARTS = [cardId(0, 1, 3), cardId(0, 1, 4), cardId(0, 1, 5)];
	const DIAMONDS = [cardId(0, 2, 7), cardId(0, 2, 8), cardId(0, 2, 9)];

	function openPiles(stock: number, calm: boolean) {
		const view = playingView();
		view.players[0].stock = stock;
		const { table, answer } = openRound(calm, view);
		const own = ownStock(table);
		const atStock = () => facesIn(table).filter(({ x, y }) => Math.hypot(x - own.x, y - own.y) < 1);
		return {
			table, answer, atStock,
			turn: () => { table.press(own.x, own.y); },
			reshuffle: () => { table.receive({ type: 'events', events: [{ type: 'shuffled', idle: 1 }] }, OWN); },
		};
	}

	const turned = (cards: Card[]): Event[] => [{ type: 'turned', player: 0, cards }];

	test.each([[false, 44], [true, 44], [false, 0], [true, 0]])('turns the cards again when a reshuffle overtakes the turn (calm: %s, stock: %i)', (calm, stock) => {
		const [overtaken, ordered] = [openPiles(stock, calm), openPiles(stock, calm)];
		const cards = stock > 0 ? HEARTS : HEARTS.slice(0, 2);
		overtaken.turn();
		run(overtaken.table, 0.1);
		overtaken.reshuffle();
		run(overtaken.table, 0.1);
		ordered.reshuffle();
		run(ordered.table, 0.1);
		ordered.turn();
		for (const { table, answer } of [overtaken, ordered]) {
			answer(0, turned(cards));
			run(table, 3);
		}
		for (const card of cards) expectAt(overtaken.table, card, pointAt(ordered.table, card));
	});

	test.each([false, true])('names each of two turns that a reshuffle overtakes (calm: %s)', calm => {
		const { table, atStock, turn, reshuffle, answer } = openPiles(44, calm);
		turn();
		run(table, 0.1);
		turn();
		run(table, 0.1);
		reshuffle();
		answer(0, turned(HEARTS));
		run(table, 2);
		expect(atStock()).toEqual([]);
		answer(1, turned(DIAMONDS));
		run(table, 2);
		expect(atStock()).toEqual([]);
		const across = DIAMONDS.map(card => pointAt(table, card).y);
		expect(across[0]).toBeLessThan(across[1]);
		expect(across[1]).toBeLessThan(across[2]);
	});

	const REMAINING = [[5, 1], [5, 2], [2, 1], [2, 2], [2, 3]].flatMap(([stock, turns]) => [{ calm: false, stock, turns }, { calm: true, stock, turns }]);

	test.each(REMAINING)('shows no wrong card before the turns are answered that a reshuffle overtakes: %o', ({ calm, stock, turns }) => {
		const game = new Game([0, 1].map(owner => ({ deck: Array.from({ length: 52 }, (_, card) => owner * 52 + card), nerts: 13 - (35 - stock) % 3, total: 0 })));
		while (game.view().players[0].stock > stock) game.input(0, { type: 'turn' });
		expect(game.view().players[0].stock).toBe(stock);
		const { table, answer } = openRound(calm, game.view());
		const { x, y } = ownStock(table);
		for (let turn = 0; turn < turns; turn++) {
			table.press(x, y);
			run(table, 0.1);
		}
		const events = [0, 1].flatMap(player => {
			const result = game.input(player, { type: 'stuck', declared: true });
			return result.accepted ? result.events : [];
		});
		expect(events.at(-1)?.type).toBe('shuffled');
		table.receive({ type: 'events', events }, OWN);
		const names = () => facesIn(table).map(({ suit, rank }) => `${suit}/${rank}`);
		run(table, 2);
		const before = names();
		for (let input = 0; input < turns; input++) {
			const result = game.input(0, { type: 'turn' });
			if (!result.accepted) throw new Error(result.reason);
			answer(input, result.events);
		}
		run(table, 2);
		expect(before.filter(name => !names().includes(name))).toEqual([]);
	});

	test.each([false, true])('leaves cards covered that went back to the stock before their turn was answered (calm: %s)', calm => {
		const { table, atStock, turn, answer } = openPiles(3, calm);
		turn();
		run(table, 0.1);
		turn();
		run(table, 0.1);
		answer(0, turned(HEARTS));
		run(table, 2);
		expect(atStock()).toEqual([]);
		answer(1, [{ type: 'recycled', player: 0 }]);
		run(table, 2);
		expect(atStock()).toEqual([]);
	});
});

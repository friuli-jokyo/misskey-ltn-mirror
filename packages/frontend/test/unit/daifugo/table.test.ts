/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { cardId } from 'misskey-games/daifugo/index.js';
import { WIDE, backs, exchanging, finished, heldCard, heldFaces, indexPoint, lyingFaces, middle, numerals, openTable, playing, pressField, pull, ranked, readCounter, seat, tap, view } from './helper.js';
import type { Card, Field, Play } from 'misskey-games/daifugo/index.js';
import type { Point } from 'misskey-games';
import type { Bench } from './helper.js';

const c = cardId;
const JOKER = 52;
const HAND = [c(3, 9), c(1, 4), c(0, 12)];
const SORTED = [c(1, 4), c(3, 9), c(0, 12)];

const contested = (cards: number[], state: Partial<Extract<Field, { type: 'contested' }>> = {}): Field => ({ type: 'contested', by: 1, cards, low: null, common: null, bound: null, turned: false, final: false, ...state });
const played = (player: number, cards: number[], low: Play['low'] = null) => ({ type: 'played' as const, player, cards, low });
const answer = (player: number, input: number, events: object[] = []) => ({ type: 'answer' as const, connection: `c${player}`, input, player, events: events as never[] });
const marked = ({ draw }: Bench) => draw().avatars.filter(({ rim }) => rim[2] < 0.5).map(({ user }) => user);
const countText = (bench: Bench, player: number) => readCounter(bench.draw(), bench.table.layout.count(player, 40));
const totalText = (bench: Bench, player: number) => readCounter(bench.draw(), bench.table.layout.total(player, 40));
const clockText = (bench: Bench) => readCounter(bench.draw(), bench.table.layout.clock(28));
const signShapes = ({ draw }: Bench) => draw().figures!.flat.filter(({ form }) => form === 0).map(({ shape }) => shape[3]);
const inField = ({ table }: Bench, { x, y }: Point) => {
	const field = table.layout.fieldArea(0);
	return x > field.x && x < field.x + field.w && y > field.y && y < field.y + field.h;
};

describe('following the state', () => {
	test('opens the own hand, sorts it and hides every other card', async () => {
		const bench = await openTable();
		await bench.show(playing(view()), HAND);
		expect(heldFaces(bench.draw())).toEqual(SORTED);
		expect(lyingFaces(bench.draw())).toEqual([]);
		expect([1, 2].map(player => countText(bench, player))).toEqual(['3', '3']);
		expect(bench.table.moving).toBe(false);
	});

	test('takes the own public plays from the dealt hand, also while it is being opened', async () => {
		const bench = await openTable();
		const opened = bench.receive(bench.snapshot(playing(view()), HAND));
		bench.table.receive(answer(0, 0, [played(0, [c(3, 9)])]), 'c0');
		await opened;
		bench.run(3);
		expect(heldFaces(bench.draw())).toEqual([c(1, 4), c(0, 12)]);
		expect(lyingFaces(bench.draw())).toEqual([c(3, 9)]);
	});

	test('keeps an unreadable or missing hand face down', async () => {
		for (const [key, own] of [[btoa('x'.repeat(32)), HAND], [undefined, null]] as const) {
			const bench = await openTable({ key });
			bench.table.receive(bench.snapshot(playing(view()), own), 'c0');
			await new Promise(resolve => setTimeout(resolve, 20));
			bench.run(3);
			expect(heldFaces(bench.draw())).toEqual([]);
			expect(bench.draw().raised?.filter(({ kind }) => kind === 'back')).toHaveLength(3);
		}
	});

	test('shows a spectator everything but a hand', async () => {
		const bench = await openTable({ player: null });
		await bench.show(playing(view({ field: contested([c(0, 5)]) })));
		expect(bench.draw().raised).toEqual([]);
		expect(lyingFaces(bench.draw())).toEqual([c(0, 5)]);
		expect([0, 1, 2].map(player => countText(bench, player))).toEqual(['3', '3', '3']);
		expect(bench.table.hand()).toEqual({ at: null, card: null, reach: { x: 0, y: 0 } });
	});

	test('lays the plays of others on the field, the newest lowest, and marks the last player', async () => {
		const bench = await openTable();
		await bench.show(playing(view()), HAND);
		await bench.receive(answer(1, 0, [played(1, [c(0, 5)])]));
		bench.run(1);
		await bench.receive(answer(2, 0, [played(2, [c(0, 6)])]));
		bench.run(1);
		const frame = bench.draw();
		expect(lyingFaces(frame)).toEqual([c(0, 5), c(0, 6)]);
		const [older, newer] = frame.cards.filter(({ kind }) => kind === 'face');
		expect(newer.y).toBeGreaterThan(older.y);
		expect(marked(bench)).toEqual(['u2']);
		expect(signShapes(bench)).toEqual([14, 0, 0, 0, 3, 2]);
		expect([1, 2].map(player => countText(bench, player))).toEqual(['2', '2']);
	});

	test('turns the hand and the signs with the strength', async () => {
		const bench = await openTable();
		await bench.show(playing(view()), HAND);
		await bench.receive(answer(1, 0, [played(1, [c(0, 11)])]));
		bench.run(1);
		expect(heldFaces(bench.draw())).toEqual(SORTED.toReversed());
		expect(signShapes(bench).slice(4)).toEqual([11, 3]);
		await bench.receive({ type: 'events', events: [{ type: 'cleared' }] });
		bench.run(2);
		expect(heldFaces(bench.draw())).toEqual(SORTED);
		await bench.receive(bench.snapshot(playing(view({ revolution: true })), HAND));
		bench.run(1);
		expect(signShapes(bench).slice(4)).toEqual([2, 3]);
	});

	test('continues over a snapshot after a reconnection', async () => {
		const bench = await openTable();
		await bench.show(playing(view()), HAND);
		await bench.receive(answer(1, 0, [played(1, [c(0, 5)])]));
		await bench.receive(answer(2, 0, [played(2, [c(0, 6)])]));
		bench.run(1);
		await bench.receive(bench.snapshot(playing(view({ hands: [3, 2, 2], field: contested([c(0, 6)], { by: 2 }), turn: 3 })), HAND));
		expect(lyingFaces(bench.draw())).toEqual([c(0, 5), c(0, 6)]);
		await bench.show(playing(view({ hands: [2, 1, 2], field: contested([c(0, 9)]), turn: 5 })), [c(1, 4), c(0, 12)]);
		expect(lyingFaces(bench.draw())).toEqual([c(0, 9)]);
		expect(heldFaces(bench.draw())).toEqual([c(1, 4), c(0, 12)]);
	});

	test('has every card of the deck at all times', async () => {
		const bench = await openTable({ size: 5 });
		const pieces = () => (bench.table as unknown as { board: { pieces: unknown[] } }).board.pieces.length;
		await bench.show(playing(view({ hands: [3, 10, 10, 10, 10] })), HAND);
		expect(pieces()).toBe(54);
		await bench.receive(answer(1, 0, [played(1, [c(0, 5), c(1, 5)])]));
		await bench.receive({ type: 'events', events: [{ type: 'cleared' }] });
		bench.run(2);
		expect(pieces()).toBe(54);
	});
});

describe('the gavel and the clock', () => {
	test('strikes when the limit clears the field, and only then the cards go', async () => {
		const bench = await openTable();
		await bench.show(playing(view({ field: contested([c(0, 5)]) })), HAND, { remaining: 1000 });
		bench.table.takeSounds();
		await bench.receive({ type: 'events', events: [{ type: 'cleared' }] });
		let knocked = false;
		bench.run(2, () => {
			knocked ||= bench.table.takeSounds().some(({ kind }) => kind === 'knock');
			if (!knocked) expect(lyingFaces(bench.draw())).toEqual([c(0, 5)]);
		});
		expect(knocked).toBe(true);
		expect(lyingFaces(bench.draw())).toEqual([]);
		expect(marked(bench)).toEqual(['u1']);
		expect(bench.draw().figures?.standing).toHaveLength(2);
		await bench.receive({ type: 'events', events: [{ type: 'opened' }] });
		bench.table.takeSounds();
		bench.run(2);
		expect(bench.table.takeSounds().map(({ kind }) => kind)).not.toContain('knock');
		expect(marked(bench)).toEqual([]);
		expect(bench.draw().figures?.standing).toHaveLength(1);
		expect(bench.table.moving).toBe(false);
	});

	test('knocks twice, and the cards go with the first knock', async () => {
		const bench = await openTable();
		await bench.show(playing(view({ field: contested([c(0, 5)]) })), HAND);
		bench.table.takeSounds();
		await bench.receive({ type: 'events', events: [{ type: 'cleared' }] });
		const knocks: number[] = [];
		let gone: number | null = null;
		bench.run(3, () => {
			if (bench.table.takeSounds().some(({ kind }) => kind === 'knock')) knocks.push(bench.time.now);
			if (lyingFaces(bench.draw()).length === 0) gone ??= bench.time.now;
		});
		expect(knocks[1] - knocks[0]).toBeGreaterThan(300);
		expect(knocks).toHaveLength(2);
		expect(gone).toBeLessThan(knocks[1]);
	});

	test('strikes for a play that cuts the field, after its cards have landed', async () => {
		const bench = await openTable();
		await bench.show(playing(view()), HAND);
		await bench.receive(answer(1, 0, [played(1, [c(0, 8)]), { type: 'opened' }]));
		let landed = false;
		bench.run(2, () => {
			const [eight] = bench.draw().cards.filter(({ kind }) => kind === 'face');
			landed ||= eight != null && inField(bench, middle(eight)) && !bench.table.takeSounds().some(({ kind }) => kind === 'knock');
		});
		expect(landed).toBe(true);
		expect(lyingFaces(bench.draw())).toEqual([]);
	});

	test('gives way to a play that comes before the strike', async () => {
		const bench = await openTable();
		await bench.show(playing(view({ field: contested([c(0, 5)]) })), HAND);
		await bench.receive({ type: 'events', events: [{ type: 'cleared' }] });
		await bench.receive(answer(1, 0, [played(1, [c(0, 4)])]));
		bench.run(2);
		expect(lyingFaces(bench.draw())).toEqual([c(0, 4)]);
	});

	test('shows the seconds left and restarts with every accepted play', async () => {
		const bench = await openTable();
		await bench.receive(bench.snapshot(playing(view({ field: contested([c(0, 5)]) })), HAND, { remaining: 3500 }));
		bench.run(1.5);
		expect(clockText(bench)).toBe('2');
		await bench.receive(answer(2, 0));
		bench.run(0.5);
		expect(clockText(bench)).not.toBe('5');
		await bench.receive(answer(2, 1, [played(2, [c(0, 6)])]));
		bench.run(1);
		expect(clockText(bench)).toBe('4');
		expect(bench.table.moving).toBe(true);
		await bench.receive({ type: 'events', events: [{ type: 'opened' }] });
		bench.run(2);
		expect(clockText(bench)).toBe('');
	});

	test('moves without a jump in place or speed', async () => {
		const bench = await openTable();
		await bench.show(playing(view({ field: contested([c(0, 5)]) })), HAND, { remaining: 5000 });
		const places: number[] = [];
		const record = () => { places.push(bench.draw().figures!.standing.at(-1)!.fill[2]); };
		bench.run(1.9, record);
		await bench.receive({ type: 'events', events: [{ type: 'cleared' }] });
		for (let frame = 0; frame < 480; frame++) {
			bench.time.now += 1000 / 240;
			bench.table.draw(1 / 240, () => 1, '');
			record();
		}
		const recent = places.slice(-480);
		const speeds = recent.slice(1).map((place, index) => (place - recent[index]) * 240);
		const changes = speeds.slice(1).map((speed, index) => Math.abs(speed - speeds[index]));
		const fastest = Math.max(...speeds.map(Math.abs));
		expect(Math.max(...changes)).toBeLessThan(fastest / 4);
	});
});

describe('gestures', () => {
	const height = (bench: Bench, card: Card) => heldCard(bench.draw(), card).y;

	test('the first tap pulls a card out and the second plays it', async () => {
		const bench = await openTable();
		await bench.show(playing(view()), HAND);
		const rest = height(bench, c(1, 4));
		pull(bench, [c(1, 4)]);
		expect(height(bench, c(1, 4))).toBeLessThan(rest - bench.table.layout.w / 4);
		expect(bench.sent).toEqual([]);
		pull(bench, [c(1, 4)]);
		expect(bench.sent).toEqual([{ type: 'play', cards: [c(1, 4)], low: null, onto: 1 }]);
	});

	test('sliding changes the touched card and pressing the felt puts every card back', async () => {
		const bench = await openTable();
		await bench.show(playing(view()), HAND);
		const rest = height(bench, c(3, 9));
		const [from, to] = [c(1, 4), c(3, 9)].map(card => indexPoint(bench.draw(), card));
		expect(bench.table.press(from.x, from.y)).toBe(true);
		bench.table.drag(to.x, to.y);
		bench.table.lift(to.x, to.y);
		bench.run(1);
		expect(height(bench, c(3, 9))).toBeLessThan(rest - bench.table.layout.w / 4);
		tap(bench, { x: 4, y: WIDE.height - 4 });
		bench.run(1);
		expect(height(bench, c(3, 9))).toBeCloseTo(rest, 0);
		pressField(bench);
		expect(bench.sent).toEqual([]);
	});

	test('one tap pulls out the whole set the field asks for, and only playable cards answer', async () => {
		const bench = await openTable();
		const pair = [c(0, 9), c(1, 9)];
		await bench.show(playing(view({ field: contested([c(0, 5), c(1, 5)]) })), [c(0, 4), c(2, 4), ...pair, c(0, 13)]);
		pull(bench, [c(0, 13), c(0, 4)]);
		pull(bench, [c(1, 9), c(0, 9)]);
		expect(bench.sent).toEqual([{ type: 'play', cards: pair, low: null, onto: 1 }]);
	});

	test('puts back what a newer play has made unplayable', async () => {
		const bench = await openTable();
		await bench.show(playing(view({ field: contested([c(0, 5)]) })), [c(0, 6), c(2, 12)]);
		pull(bench, [c(0, 6)]);
		await bench.receive(answer(1, 0, [played(1, [c(3, 10)])]));
		bench.run(1);
		pressField(bench);
		expect(bench.sent).toEqual([]);
		pull(bench, [c(2, 12), c(2, 12)]);
		expect(bench.sent).toEqual([{ type: 'play', cards: [c(2, 12)], low: null, onto: 2 }]);
	});

	test('waits with the cards of the last player until the field is theirs', async () => {
		const bench = await openTable();
		await bench.show(playing(view({ field: contested([c(0, 5)], { by: 0 }) })), [c(0, 6), c(1, 6)]);
		pull(bench, [c(0, 6), c(1, 6)]);
		pressField(bench);
		expect(bench.sent).toEqual([]);
		await bench.show(playing(view({ field: { type: 'reserved', by: 0 }, turn: 2 })), [c(0, 6), c(1, 6)]);
		pull(bench, [c(0, 6)]);
		expect(bench.sent).toEqual([{ type: 'play', cards: [c(0, 6), c(1, 6)], low: null, onto: 2 }]);
	});

	test('a card dragged straight from the fan onto the field plays its set', async () => {
		const bench = await openTable();
		await bench.show(playing(view({ field: contested([c(0, 5), c(1, 5)]) })), [c(0, 9), c(1, 9), c(0, 13)]);
		const from = indexPoint(bench.draw(), c(1, 9));
		const to = middle(bench.table.layout.fieldArea(0));
		bench.table.press(from.x, from.y);
		for (const share of [0.25, 0.5, 0.75, 1]) {
			bench.table.drag(from.x + (to.x - from.x) * share, from.y + (to.y - from.y) * share);
			bench.run(0.05);
		}
		bench.table.lift(to.x, to.y);
		expect(bench.sent).toEqual([{ type: 'play', cards: [c(0, 9), c(1, 9)], low: null, onto: 1 }]);
	});

	test('pressing the field plays the cards pulled out, which wait above it for the answer', async () => {
		const bench = await openTable();
		await bench.show(playing(view({ field: contested([c(0, 3), c(1, 3)]), turn: 7 })), [c(0, 5), c(3, 5), c(2, 6)]);
		pressField(bench);
		expect(bench.sent).toEqual([]);
		pull(bench, [c(3, 5)]);
		pressField(bench);
		expect(bench.sent).toEqual([{ type: 'play', cards: [c(0, 5), c(3, 5)], low: null, onto: 7 }]);
		bench.run(1);
		for (const card of [c(0, 5), c(3, 5)]) {
			expect(inField(bench, middle(heldCard(bench.draw(), card)))).toBe(true);
			expect(heldCard(bench.draw(), card).lift).toBeGreaterThan(0);
		}
		pressField(bench);
		expect(bench.sent).toHaveLength(1);
		await bench.receive(answer(0, 0, [played(0, [c(0, 5), c(3, 5)])]));
		bench.run(1);
		expect(lyingFaces(bench.draw())).toEqual([c(0, 3), c(1, 3), c(0, 5), c(3, 5)]);
		expect(heldFaces(bench.draw())).toEqual([c(2, 6)]);
		expect(marked(bench)).toEqual(['u0']);
	});

	test('a refusal gives the cards back, still pulled out', async () => {
		const bench = await openTable();
		await bench.show(playing(view()), HAND);
		pull(bench, [c(3, 9)]);
		const before = heldCard(bench.draw(), c(3, 9));
		pressField(bench);
		await bench.receive(answer(1, 0, [played(1, [c(0, 5)])]));
		await bench.receive({ type: 'refusal', connection: 'c0', input: 0, player: 0, reason: 'stale' });
		bench.run(2);
		expect(heldFaces(bench.draw())).toEqual(SORTED);
		expect(heldCard(bench.draw(), c(3, 9)).y).toBeCloseTo(before.y, 0);
		pressField(bench);
		expect(bench.sent.at(-1)).toEqual({ type: 'play', cards: [c(3, 9)], low: null, onto: 2 });
	});

	test('does not send what the field refuses or what another player has reserved', async () => {
		const bench = await openTable();
		await bench.show(playing(view({ field: contested([c(0, 13)]) })), HAND);
		pull(bench, [c(3, 9)]);
		pressField(bench);
		await bench.show(playing(view({ field: { type: 'reserved', by: 1 }, turn: 2 })), HAND);
		pull(bench, [c(3, 9)]);
		pressField(bench);
		expect(bench.sent).toEqual([]);
		await bench.show(playing(view({ field: { type: 'reserved', by: 0 }, turn: 3 })), HAND);
		pressField(bench);
		expect(bench.sent).toHaveLength(1);
	});

	test('dragging a card pulled out onto the field plays all of them, exactly under the hand', async () => {
		const bench = await openTable();
		await bench.show(playing(view()), [c(0, 5), c(3, 5), c(2, 6)]);
		pull(bench, [c(0, 5), c(3, 5)]);
		const from = indexPoint(bench.draw(), c(0, 5));
		const to = middle(bench.table.layout.fieldArea(0));
		const start = heldCard(bench.draw(), c(0, 5));
		bench.table.aim(from);
		expect(bench.table.press(from.x, from.y)).toBe(true);
		const above = { x: from.x, y: start.y - bench.table.layout.w };
		bench.table.drag(above.x, above.y);
		const held = heldCard(bench.draw(1 / 60), c(0, 5));
		for (const at of [{ x: 500, y: 420 }, { x: 700, y: 380 }, to]) {
			bench.table.drag(at.x, at.y);
			const { x, y, start: { x: startX, y: startY } } = heldCard(bench.draw(1 / 60), c(0, 5));
			expect([x - at.x, y - at.y]).toEqual([expect.closeTo(held.x - above.x, 3), expect.closeTo(held.y - above.y, 3)]);
			expect(Math.hypot(x + bench.table.layout.w / 2 - at.x, y + bench.table.layout.h / 2 - at.y)).toBeLessThan(bench.table.layout.w);
			expect([startX, startY]).toEqual([x, y]);
			expect(bench.table.hand().card).toBeNull();
		}
		bench.table.lift(to.x, to.y);
		expect(bench.sent).toEqual([{ type: 'play', cards: [c(0, 5), c(3, 5)], low: null, onto: 1 }]);
	});

	test('dropping the cards elsewhere or losing the pointer puts them back', async () => {
		const bench = await openTable();
		await bench.show(playing(view()), HAND);
		pull(bench, [c(3, 9)]);
		const before = heldCard(bench.draw(), c(3, 9));
		for (const end of [() => bench.table.lift(100, 300), () => bench.table.abort()]) {
			const from = indexPoint(bench.draw(), c(3, 9));
			bench.table.press(from.x, from.y);
			bench.table.drag(100, 300);
			bench.run(0.2);
			expect(heldCard(bench.draw(), c(3, 9)).x).toBeLessThan(300);
			end();
			bench.run(2);
			expect(heldCard(bench.draw(), c(3, 9)).x).toBeCloseTo(before.x, 0);
			expect(heldCard(bench.draw(), c(3, 9)).y).toBeCloseTo(before.y, 0);
		}
		expect(bench.sent).toEqual([]);
	});

	test('plays nothing without a connection', async () => {
		const bench = await openTable();
		await bench.show(playing(view()), HAND);
		pull(bench, [c(3, 9)]);
		bench.time.connected = false;
		pressField(bench);
		bench.run(1);
		expect(heldFaces(bench.draw())).toEqual(SORTED);
		bench.time.connected = true;
		pressField(bench);
		expect(bench.sent).toHaveLength(1);
	});

	test('never tells the held card to the others', async () => {
		const bench = await openTable();
		await bench.show(playing(view()), HAND);
		pull(bench, [c(3, 9)]);
		const from = indexPoint(bench.draw(), c(3, 9));
		bench.table.aim(from);
		bench.table.press(from.x, from.y);
		expect(bench.table.hand()).toMatchObject({ card: null, reach: { x: 0, y: 0 }, at: expect.anything() });
		bench.table.drag(from.x, from.y - 200);
		expect(bench.table.hand()).toMatchObject({ card: null, reach: { x: 0, y: 0 } });
		bench.table.abort();
		bench.table.aim(null);
		expect(bench.table.hand().at).toBeNull();
	});
});

test('takes the cards of a dethroned player away and leaves the others in play', async () => {
	const bench = await openTable();
	await bench.show(playing(view({ hands: [3, 1, 3] })), HAND);
	await bench.receive(answer(1, 0, [played(1, [c(0, 5)]), { type: 'dethroned', player: 0 }]));
	bench.run(3);
	expect(heldFaces(bench.draw())).toEqual([]);
	expect(countText(bench, 2)).toBe('3');
	expect(lyingFaces(bench.draw())).toEqual([c(0, 5)]);
	expect(clockText(bench)).not.toBe('');
});

describe('hands of others', () => {
	const hand = (time: number, at: Point | null) => ({ time, at, card: null, inputs: 0, reach: { x: 0, y: 0 }, ping: 1, jitter: 1, loss: 0 });

	test('stand at the latest point and vanish with their player', async () => {
		const bench = await openTable();
		await bench.show(playing(view()), HAND);
		expect(bench.table.receiveHand('c1', hand(1, { x: 0, y: 1 }))).toBe(true);
		bench.run(1);
		const [mark] = bench.draw().hands;
		if (mark.kind !== 'disc') throw new Error();
		const at = { x: mark.x + mark.size / 2, y: mark.y + mark.size / 2 };
		const field = middle(bench.table.layout.fieldArea(0));
		expect(at.x).toBeCloseTo(field.x);
		expect(at.y).toBeCloseTo(field.y);
		expect(bench.table.receiveHand('c1', hand(0, { x: 0, y: 0 }))).toBe(false);
		expect(bench.table.receiveHand('c0', hand(1, { x: 0, y: 0 }))).toBe(false);
		await bench.receive({ type: 'seats', seats: [seat(0), seat(1, { connected: false }), seat(2)] });
		bench.run(1);
		expect(bench.draw().hands).toEqual([]);
	});
});

describe('the exchange', () => {
	const PENDING = [{ winner: 0, loser: 2, count: 2 }];
	const OWN = [...HAND, JOKER, c(2, 2)];

	test('asks the winner for the cards and gives them with the same gestures', async () => {
		const bench = await openTable();
		await bench.show(exchanging({ hands: [5, 3, 1], pending: PENDING }), OWN);
		expect(marked(bench)).toEqual(['u0']);
		expect(inField(bench, { x: bench.draw().avatars[0].x, y: bench.draw().avatars[0].y })).toBe(true);
		expect(bench.table.awaiting).toBe(false);
		pull(bench, [c(1, 4)]);
		pressField(bench);
		expect(bench.sent).toEqual([]);
		pull(bench, [c(3, 9)]);
		pressField(bench);
		expect(bench.sent).toEqual([{ type: 'give', cards: [c(1, 4), c(3, 9)] }]);
		await bench.receive(answer(0, 0));
		bench.run(1);
		expect(inField(bench, middle(heldCard(bench.draw(), c(3, 9))))).toBe(true);
		await bench.show({ ...playing(view({ turn: 0 })), round: 2 } as never, [c(0, 12), JOKER, c(2, 2)], { answered: { c0: 0 } });
		expect(heldFaces(bench.draw())).toEqual([c(0, 12), c(2, 2), JOKER]);
		expect([1, 2].map(player => countText(bench, player))).toEqual(['3', '3']);
		expect(marked(bench)).toEqual([]);
		expect(inField(bench, { x: bench.draw().avatars[0].x, y: bench.draw().avatars[0].y })).toBe(false);
	});

	test('shows the others whose cards are awaited', async () => {
		const bench = await openTable({ player: 2 });
		await bench.show(exchanging({ hands: [5, 3, 1], pending: PENDING }), [c(0, 12)]);
		expect(marked(bench)).toEqual(['u0']);
		expect(bench.table.awaiting).toBe(true);
		pull(bench, [c(0, 12)]);
		pressField(bench);
		expect(bench.sent).toEqual([]);
		await bench.show({ ...playing(view({ turn: 0 })), round: 2 } as never, HAND);
		expect(heldFaces(bench.draw())).toEqual(SORTED);
	});

	test('deals a new round card by card and lets a play cut it short', async () => {
		const bench = await openTable();
		const start = bench.snapshot(playing(view({ turn: 0 })), HAND);
		await bench.receive(start);
		bench.run(0.1);
		expect(heldFaces(bench.draw()).length).toBeLessThan(3);
		bench.run(3);
		expect(heldFaces(bench.draw())).toEqual(SORTED);
		const other = await openTable();
		await other.receive(other.snapshot(playing(view({ turn: 0 })), HAND));
		other.run(0.05);
		await other.receive(answer(1, 0, [played(1, [c(0, 5)])]));
		other.run(1);
		expect(heldFaces(other.draw())).toEqual(SORTED);
		expect(lyingFaces(other.draw())).toEqual([c(0, 5)]);
	});
});

describe('the results', () => {
	const OVER = view({ hands: [0, 0, 1], finished: [1, 0], field: contested([c(0, 5)], { by: 0 }) });
	const places = (bench: Bench) => bench.draw().labels.flatMap(label => label.kind === 'text' ? [label.text] : []);

	test('ranks the round from the last place up, then says ready once', async () => {
		const bench = await openTable();
		await bench.show(playing(OVER), []);
		await bench.receive(bench.snapshot(ranked(OVER, [1, 0, 2], [1, 2, 0]), []));
		bench.run(0.9);
		expect(bench.sent).toEqual([]);
		bench.run(4);
		expect(places(bench)).toEqual(['1', '2', '2', '1', '3', '0']);
		expect(bench.sent).toEqual([{ type: 'ready', ready: true }]);
		expect([0, 1, 2].map(player => totalText(bench, player))).toEqual(['1', '2', '0']);
		expect(lyingFaces(bench.draw())).toEqual([]);
		expect(bench.table.moving).toBe(false);
		await bench.receive({ type: 'seats', seats: [seat(0, { ready: true }), seat(1), seat(2)] });
		expect(bench.table.awaiting).toBe(true);
		await bench.show(exchanging({ hands: [3, 5, 1], pending: [{ winner: 1, loser: 2, count: 2 }] }), HAND);
		expect(places(bench)).toEqual([]);
	});

	test.each([0, null])('keeps the places of the round before at the seats until the next round ends (player: %s)', async player => {
		const bench = await openTable({ player });
		const own = player != null ? HAND : null;
		const at = () => bench.draw().labels.flatMap(label => label.kind === 'text' ? [[label.text, label.y]] : []);
		const expected = ['2', '1', '3'].map((text, seated) => [text, bench.table.layout.formerPlace(seated).y]);
		await bench.show(playing(view()), own);
		expect(at()).toEqual([]);
		await bench.show({ ...exchanging({ hands: [3, 5, 1], pending: [{ winner: 1, loser: 2, count: 2 }] }), order: [1, 0, 2] } as ReturnType<typeof exchanging>, own);
		expect(at()).toEqual(expected);
		await bench.show({ ...playing(view()), round: 2, order: [1, 0, 2] } as ReturnType<typeof playing>, own);
		expect(at()).toEqual(expected);
		await bench.receive(bench.snapshot({ ...ranked(OVER, [2, 1, 0], [1, 3, 2]), round: 2 } as ReturnType<typeof ranked>, own != null ? [] : null));
		bench.run(5);
		expect(places(bench)).toEqual(['1', '2', '2', '3', '3', '1']);
	});

	test('waits with ready until it can be sent', async () => {
		const bench = await openTable();
		bench.time.connected = false;
		await bench.show(ranked(OVER, [1, 0, 2], [1, 2, 0]), []);
		bench.run(4);
		expect(bench.table.moving).toBe(true);
		bench.time.connected = true;
		bench.run(1);
		expect(bench.sent).toEqual([{ type: 'ready', ready: true }]);
	});

	test('says ready once without being drawn when asked to', async () => {
		const bench = await openTable();
		await bench.show(playing(OVER), []);
		bench.table.acknowledge();
		expect(bench.sent).toEqual([]);
		await bench.receive(bench.snapshot(ranked(OVER, [1, 0, 2], [1, 2, 0]), []));
		bench.time.connected = false;
		bench.table.acknowledge();
		expect(bench.sent).toEqual([]);
		bench.time.connected = true;
		bench.table.acknowledge();
		bench.table.acknowledge();
		expect(bench.sent).toEqual([{ type: 'ready', ready: true }]);
		await bench.show(exchanging({ hands: [3, 5, 1], pending: [{ winner: 1, loser: 2, count: 2 }] }), HAND);
		expect(bench.sent).toHaveLength(1);
		expect(heldFaces(bench.draw())).toEqual(SORTED);
		expect(places(bench)).toEqual([]);
		await bench.receive(bench.snapshot({ ...ranked(OVER, [1, 0, 2], [2, 4, 0]), round: 2 } as ReturnType<typeof ranked>, []));
		bench.table.acknowledge();
		expect(bench.sent).toHaveLength(2);
	});

	test('says nothing for a spectator', async () => {
		const bench = await openTable({ player: null });
		await bench.show(ranked(OVER, [1, 0, 2], [1, 2, 0]));
		bench.table.acknowledge();
		bench.run(5);
		expect(bench.sent).toEqual([]);
		expect(bench.table.moving).toBe(false);
	});

	test('ends with the totals and returns to the room by the button', async () => {
		const bench = await openTable();
		await bench.show(ranked(OVER, [1, 0, 2], [10, 9, 2], [0]), []);
		bench.run(3);
		bench.table.takeSounds();
		await bench.receive(bench.snapshot(finished(OVER, [1, 0, 2], [10, 9, 2], [0]), []));
		const button = middle(bench.table.layout.button);
		expect(bench.table.press(button.x, button.y)).toBe(false);
		bench.run(5);
		expect(places(bench)).toEqual(['1', '10', '2', '9', '3', '2', 'close']);
		expect(marked(bench)).toEqual(['u0']);
		expect(bench.table.takeSounds().map(({ kind }) => kind)).toContain('win');
		expect(bench.table.press(button.x, button.y)).toBe(true);
		bench.table.lift(0, 0);
		expect(bench.closes).toEqual([]);
		tap(bench, button);
		expect(bench.closes).toEqual([true]);
	});
});

describe('without animation', () => {
	test('jumps to every state', async () => {
		const bench = await openTable({ calm: true });
		await bench.receive(bench.snapshot(playing(view({ field: contested([c(0, 5)]) })), HAND, { remaining: 5000 }));
		bench.draw(1 / 60);
		bench.draw(1 / 60);
		expect(heldFaces(bench.draw())).toEqual(SORTED);
		await bench.receive({ type: 'events', events: [{ type: 'cleared' }] });
		bench.run(0.1);
		expect(lyingFaces(bench.draw())).toEqual([]);
	});
});

test('keeps its state over a change of the size and draws nothing outside the numbers', async () => {
	const bench = await openTable();
	await bench.show(playing(view({ field: contested([c(0, 5)]) })), HAND);
	pull(bench, [c(3, 9)]);
	bench.table.resize(780, 1688);
	const frame = bench.draw(1 / 60);
	expect(heldFaces(frame)).toEqual(SORTED);
	expect(backs(frame).length).toBeGreaterThan(0);
	expect(numerals(frame).every(({ x, y }) => Number.isFinite(x + y))).toBe(true);
	pressField(bench);
	expect(bench.sent).toHaveLength(1);
});

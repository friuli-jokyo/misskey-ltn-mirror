/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { CANVAS, cardId } from './helper.js';
import type { InputMessage, View } from 'misskey-games/nerts/index.js';
import { agrees, correct, load } from '@/utility/nerts/arrangement.js';
import { Board, HOP_TIME, SUBSTEP } from '@/utility/nerts/board.js';
import { uppermost } from '@/utility/nerts/piece.js';
import { Predictions } from '@/utility/nerts/predictions.js';

const PILE = 3;

const makeView = (): View => ({
	center: Array.from({ length: 8 }, () => []),
	idle: 0,
	ended: false,
	players: [0, 1].map(owner => ({
		nerts: 2,
		top: cardId(owner, 0, 1),
		columns: [8, 9, 10, 11].map(rank => [cardId(owner, 1, rank)]),
		waste: [cardId(owner, 2, 4), cardId(owner, 2, 5)],
		stock: 44,
		stuck: false,
		connected: true,
		total: 0,
	})),
});

function openBoard(calm = false): Board {
	const board = new Board(2, 0, calm);
	board.resize(CANVAS.width, CANVAS.height);
	load(board, makeView(), true);
	board.restAll();
	return board;
}

describe('arrangement', () => {
	test('puts every card where the view has it', () => {
		const board = openBoard();
		expect(agrees(board, makeView())).toBe(true);
		expect(board.pieces()).toHaveLength(104);
	});

	test('keeps the piece of a card that changes its place', () => {
		const board = openBoard();
		const [column] = board.places[0].columns;
		const [piece] = column;
		const view = makeView();
		view.players[0].columns[1].push(...view.players[0].columns[0].splice(0));
		expect(agrees(board, view)).toBe(false);
		load(board, view, false);
		expect(agrees(board, view)).toBe(true);
		expect(board.places[0].columns[1][1]).toBe(piece);
	});

	test('corrects the cards of a player without touching the centre and the stock', () => {
		const board = openBoard();
		const [place] = board.places;
		board.transfer(place.waste.slice(-1), board.river[PILE]);
		const stock = [...place.stock];
		const view = makeView();
		view.players[0].waste = [];
		view.players[0].nerts = 3;
		correct(board, view);
		expect(place.waste).toEqual([]);
		expect(place.nerts).toHaveLength(3);
		expect(uppermost(place.nerts)?.id).toBe(cardId(0, 0, 1));
		expect(place.stock).toEqual(stock);
		expect(board.river[PILE]).toHaveLength(1);
	});
});

describe('Board', () => {
	test('returns pieces from any pile to the stock of their owner', () => {
		const board = openBoard();
		const own = uppermost(board.places[0].waste)!;
		const other = uppermost(board.places[1].nerts)!;
		board.transfer([own, other], board.river[PILE]);
		board.stow([other, own]);
		expect(board.river[PILE]).toEqual([]);
		expect(uppermost(board.places[0].stock)).toBe(own);
		expect(uppermost(board.places[1].stock)).toBe(other);
		expect(board.pieces()).toHaveLength(104);
	});

	test('measures how far a sent piece has gone in cards when the canvas changes', () => {
		const board = openBoard();
		const piece = uppermost(board.places[0].stock)!;
		const sent = board.launch(piece);
		board.resize(CANVAS.width / 2, CANVAS.height / 2);
		board.settle([piece]);
		expect(board.isLeaving(sent)).toBe(true);
		piece.pose = { ...piece.pose, x: piece.pose.x + 1.1 * board.layout.w };
		expect(board.isLeaving(sent)).toBe(false);
	});
});

describe('Predictions', () => {
	function claim(calm: boolean) {
		const board = openBoard(calm);
		const sent: InputMessage[] = [];
		const predictions = new Predictions(board, 0, message => sent.push(message) - 1);
		const piece = uppermost(board.places[0].nerts)!;
		piece.claim = PILE;
		piece.placement = { type: 'claimed', at: board.layout.pile(PILE) };
		predictions.ask({ type: 'center', card: piece.id!, pile: PILE, onto: null }, [piece]);
		return { board, predictions, piece };
	}

	test('sends a refused card home at once from an empty pile', () => {
		const { predictions, piece } = claim(false);
		predictions.withdrawUntil(0, false);
		expect(piece).toMatchObject({ claim: null, placement: { type: 'resting' } });
		expect(predictions.waiting).toBe(false);
	});

	test('keeps a card whose input is not answered yet', () => {
		const { predictions, piece } = claim(false);
		predictions.withdrawUntil(-1, false);
		expect(piece).toMatchObject({ claim: PILE, placement: { type: 'claimed' } });
		expect(predictions.waiting).toBe(true);
	});

	test.each([[false, 'knocked'], [true, 'resting']])('keeps a refused card until the card that came first has landed (calm: %s)', (calm, type) => {
		const { board, predictions, piece } = claim(calm);
		const winner = uppermost(board.places[1].nerts)!;
		board.transfer([winner], board.river[PILE]);
		board.settle([winner]);
		predictions.withdrawUntil(0, false);
		expect(piece).toMatchObject({ claim: PILE, placement: { type: 'claimed' } });
		board.advance(SUBSTEP);
		expect(piece.placement.type).toBe('claimed');
		board.restAll();
		board.advance(SUBSTEP);
		expect(piece).toMatchObject({ claim: null, placement: { type } });
		board.advance(HOP_TIME);
		expect(piece.placement.type).toBe('resting');
	});

	test('takes back a refused declaration only', () => {
		const { board, predictions } = claim(false);
		const [place] = board.places;
		predictions.toggleStuck(place);
		expect(place.stuck).toBe(true);
		predictions.withdraw(predictions.take(1)!, false);
		expect(place.stuck).toBe(false);
	});
});

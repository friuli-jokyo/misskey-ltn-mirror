/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { DECK, RANKS, TURN, cardOwner } from 'misskey-games/nerts/index.js';
import { createPiece, expose, hide, identify, uppermost } from './piece.js';
import type { Card, View } from 'misskey-games/nerts/index.js';
import type { Board } from './board.js';
import type { Piece } from './piece.js';
import { rest } from '@/utility/tabletop/piece.js';

const { min, max } = Math;

const joinedIds = (pieces: Piece[]) => pieces.map(piece => piece.id).join();

export function agrees({ river, places }: Board, view: View): boolean {
	return view.center.every((cards, pile) => cards.join() === joinedIds(river[pile])) && view.players.every((player, index) => {
		const place = places[index];
		return player.nerts === place.nerts.length
			&& player.top === (uppermost(place.nerts)?.id ?? null)
			&& player.stock === place.stock.length
			&& player.waste.join() === joinedIds(place.waste)
			&& player.columns.every((cards, column) => cards.join() === joinedIds(place.columns[column]));
	});
}

export function load(board: Board, view: View, fresh: boolean): void {
	const { river, places, complete } = board;
	const before = board.pieces();
	const wanted = new Set([...view.center.flat(), ...view.players.flatMap(player => [...player.columns.flat(), ...player.waste, ...(player.top != null ? [player.top] : [])])]);
	const named = new Map<Card, Piece>();
	const free = places.map((_, owner) => {
		const own = before.filter(piece => piece.owner === owner);
		while (own.length < DECK) own.push(createPiece(owner));
		return own.filter(piece => {
			if (piece.id == null || !wanted.has(piece.id) || named.has(piece.id)) return true;
			named.set(piece.id, piece);
			return false;
		});
	});
	const take = (id: Card): Piece => {
		const piece = named.get(id) ?? free[cardOwner(id)].shift() ?? createPiece(cardOwner(id));
		identify(piece, id);
		return piece;
	};
	complete.clear();
	for (const [pile, cards] of view.center.entries()) {
		river[pile] = cards.map(take);
		if (cards.length === RANKS) complete.add(pile);
	}
	const tops = view.players.map((player, index) => {
		const place = places[index];
		place.columns = player.columns.map(cards => cards.map(take));
		place.waste = player.waste.map(take);
		place.stuck = player.stuck;
		return player.top != null ? take(player.top) : null;
	});
	for (const [index, player] of view.players.entries()) {
		const place = places[index];
		const covered = free[index];
		for (const piece of covered) hide(piece);
		const top = tops[index];
		place.nerts = covered.splice(0, max(player.nerts - 1, 0));
		if (top != null) place.nerts.push(top);
		place.stock = covered.splice(0, player.stock);
		place.shown = min(fresh ? TURN : max(place.shown, 1), place.waste.length);
	}
	board.interrupt();
	const old = new Set(before);
	for (const [piece, goal] of board.goals()) if (!old.has(piece)) rest(piece, goal);
	board.settle();
}

export function correct(board: Board, view: View): void {
	for (const [index, player] of view.players.entries()) {
		const place = board.places[index];
		const shown = player.top != null ? [player.top] : [];
		const wanted = [shown, player.waste, ...player.columns];
		const spread = [place.nerts.slice(-1), place.waste, ...place.columns];
		if (player.nerts === place.nerts.length && wanted.every((cards, at) => cards.join() === joinedIds(spread[at]))) continue;
		const pieces = [...place.nerts, ...place.waste, ...place.columns.flat()];
		if (player.nerts + wanted.slice(1).flat().length !== pieces.length) continue;
		const needed = new Set(wanted.flat());
		const known = new Map(pieces.filter(piece => piece.id != null && needed.has(piece.id)).map(piece => [piece.id, piece]));
		const covered = pieces.filter(piece => piece.id == null || !needed.has(piece.id));
		const [revealed, waste, ...columns] = wanted.map(cards => cards.map(id => {
			const piece = known.get(id) ?? covered.pop()!;
			if (piece.id !== id) {
				expose(piece);
				identify(piece, id);
			}
			return piece;
		}));
		for (const piece of covered) hide(piece);
		place.nerts = [...covered, ...revealed];
		place.waste = waste;
		place.columns = columns;
		place.shown = min(max(place.shown, 1), waste.length);
	}
	board.settle();
}

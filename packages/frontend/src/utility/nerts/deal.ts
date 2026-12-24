/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { DECK } from 'misskey-games/nerts/index.js';
import { agrees, load } from './arrangement.js';
import { hide, identify } from './piece.js';
import type { View } from 'misskey-games/nerts/index.js';
import type { Board, Place, Sent } from './board.js';
import type { Piece } from './piece.js';
import { UNIT } from '@/utility/tabletop/card-design.js';
import { LAYERS } from '@/utility/tabletop/piece.js';

type Dealer = { sent: Sent | null; gathered: boolean };

const START_HOP = 32 * UNIT;

export const undealt = (view: View): View => ({ ...view, players: view.players.map(player => ({ ...player, nerts: 0, top: null, columns: player.columns.map(() => []), stock: DECK, waste: [] })) });

export const isUntouched = (view: View): boolean => view.center.every(cards => cards.length === 0) && view.players.every(player => player.waste.length === 0 && player.columns.every(cards => cards.length === 1));

export class Deal {
	private readonly dealers: Dealer[];
	private turns = 0;

	constructor(private readonly board: Board, view: View) {
		this.dealers = board.places.map(() => ({ sent: null, gathered: false }));
		board.interrupt();
		board.clearStuck();
		board.complete.clear();
		for (const place of board.places) {
			place.dealt = view.players[place.player].nerts;
			for (const piece of place.stock) hide(piece);
		}
	}

	public advance(view: View): boolean {
		if (this.dealers.every(dealer => dealer.gathered)) return this.dealNext(view);
		this.gatherNext();
		return false;
	}

	public cut(view: View): void {
		const { board } = this;
		const undealtPieces = new Set(board.places.flatMap(({ stock }) => stock));
		this.end();
		load(board, view, true);
		board.settle(board.places.flatMap(({ nerts, columns }) => [...nerts, ...columns.flat()]).filter(piece => undealtPieces.has(piece)), LAYERS.turning);
	}

	public end(): void {
		for (const place of this.board.places) place.dealt = null;
	}

	private dealNext(view: View): boolean {
		const { board, dealers } = this;
		if (dealers.some(dealer => board.isLeaving(dealer.sent))) return false;
		const index = this.turns++;
		const given = board.places.map(place => this.give(view, place, index));
		for (const [player, piece] of given.entries()) dealers[player].sent = piece != null ? board.launch(piece) : null;
		if (given.some(piece => piece != null)) {
			board.settle(given.filter(piece => piece != null), LAYERS.turning);
			return false;
		}
		this.end();
		if (!agrees(board, view)) load(board, view, true);
		for (const place of board.places) board.hop(place.nerts.slice(-1), { x: 0, y: -START_HOP * board.layout.facing(place.player) });
		return true;
	}

	private gatherNext(): void {
		const { board } = this;
		for (const [index, dealer] of this.dealers.entries()) {
			if (dealer.gathered || board.isLeaving(dealer.sent)) continue;
			const place = board.places[index];
			const group = this.gather(place);
			dealer.gathered = group.length === 0 && !board.river.flat().some(piece => piece.owner === index) && !place.stock.some(piece => piece.live);
			if (group.length === 0) continue;
			dealer.sent = board.launch(group[0]);
			board.settle(group, LAYERS.turning);
		}
	}

	private gather(place: Place): Piece[] {
		const { board } = this;
		const spread = [place.waste, ...[...place.columns].reverse()].find(pieces => pieces.length > 0);
		const flying = board.pieces().filter(piece => piece.live);
		const pile = board.nearestPile(place.player, board.layout.stock(place.player).x, index => flying.some(piece => board.layout.pileDistance(index, piece.pose) != null));
		const group = spread?.toReversed() ?? (place.nerts.length > 0 ? [...place.nerts] : pile?.slice(-1) ?? []);
		for (const piece of group) hide(piece);
		board.stow(group);
		return group;
	}

	private give({ players }: View, place: Place, index: number): Piece | null {
		const { nerts, top, columns } = players[place.player];
		const most = Math.max(...players.map(player => player.nerts));
		const cards = columns.flatMap((ids, column) => ids.map(id => ({ id, pieces: place.columns[column] })));
		const order = index - most + nerts;
		const to = order < 0 ? null : order < nerts ? { id: order === nerts - 1 ? top : null, pieces: place.nerts } : cards.at(order - nerts);
		const piece = to != null ? this.board.dealCard(place, to.pieces) : null;
		if (to == null || piece == null) return null;
		if (to.id != null) identify(piece, to.id);
		return piece;
	}
}

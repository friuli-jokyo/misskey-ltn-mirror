/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Point } from 'misskey-games';
import type { Board, Setting } from './board.js';
import type { Piece } from './piece.js';

export class Deal {
	private volley = 0;
	private sent: { piece: Piece; from: Point } | null = null;

	constructor(private readonly board: Board) {
		board.arrange({ hands: board.hands.map(() => []), field: [], blind: 0 });
	}

	public advance(read: (most: number) => Setting): boolean {
		const { board, sent } = this;
		if (sent == null ? board.moving : this.isLeaving(sent)) return false;
		const setting = read(++this.volley);
		const next = board.discards.at(-1);
		if (next == null || setting.hands.every(cards => cards.length < this.volley)) return true;
		this.sent = { piece: next, from: board.layout.toCards(next.pose) };
		board.arrange(setting);
		return false;
	}

	private isLeaving({ piece, from }: { piece: Piece; from: Point }): boolean {
		if (!piece.live) return false;
		const { x, y } = this.board.layout.toCards(piece.pose);
		return Math.hypot(x - from.x, y - from.y) < 1;
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Board, SUBSTEP } from './board.js';
import { Display } from './display.js';
import { drawFrame } from './frame.js';
import { Hands } from './hands.js';
import { covers } from './layout.js';
import { Match } from './match.js';
import { isHovering } from './piece.js';
import { Pointer } from './pointer.js';
import { Predictions } from './predictions.js';
import { readButtons, readSeats } from './status.js';
import type { Gauge, Hand, HandState, Point } from 'misskey-games';
import type { InputMessage, StateMessage } from 'misskey-games/nerts/index.js';
import type { Layout } from './layout.js';
import type { Button, ButtonId, ButtonLabels, Status } from './status.js';
import type { Frame, Measure } from '@/utility/tabletop/shapes.js';
import type { Sound } from '@/utility/tabletop/speaker.js';
import { movePiece } from '@/utility/tabletop/movement.js';

export class Table {
	private readonly board: Board;
	private readonly predictions: Predictions;
	private readonly hands: Hands;
	private readonly pointer: Pointer;
	private readonly match: Match;
	private readonly display: Display;
	private status: Status = { seats: [], buttons: [], pressed: null, idle: 0, ranking: false };
	private pressed: ButtonId | null = null;

	constructor(
		size: number,
		private readonly player: number | null,
		calm: boolean,
		send: (message: InputMessage) => number | null,
		private readonly onClose: () => void,
	) {
		this.board = new Board(size, player ?? 0, calm);
		this.predictions = new Predictions(this.board, player, send);
		this.hands = new Hands(this.board);
		this.pointer = new Pointer(this.board, player, this.predictions);
		this.match = new Match(this.board, player, this.predictions, this.hands, this.pointer);
		this.display = new Display(size, calm, this.board.rates);
	}

	public get layout(): Layout {
		return this.board.layout;
	}

	public get awaiting(): boolean {
		return this.match.awaiting;
	}

	public get moving(): boolean {
		return this.display.moving || this.match.moving || this.pointer.gripping || this.board.moving;
	}

	public resize(width: number, height: number): void {
		this.match.release();
		this.board.unclaim();
		this.board.resize(width, height);
	}

	public receive(message: StateMessage, connection: string): void {
		this.match.receive(message, connection);
	}

	public receiveGauge(player: number, gauge: Gauge): boolean {
		return this.match.receiveGauge(player, gauge);
	}

	public receiveHand(connection: string, hand: Hand | null): boolean {
		return this.match.receiveHand(connection, hand);
	}

	public draw(elapsed: number, measure: Measure, buttonLabels: ButtonLabels): Frame {
		const { board, match, pointer, hands } = this;
		const before = board.now;
		for (const piece of board.pieces()) piece.start = piece.pose;
		for (let left = elapsed; left > 1e-9; left -= SUBSTEP) {
			const time = Math.min(left, SUBSTEP);
			board.advance(time);
			match.advanceDeal();
			match.advanceLocks(time);
			match.advanceEnding(time);
			match.catchUp();
			pointer.advance(time);
			hands.advance(time);
			for (const piece of board.pieces()) if (piece.live && piece.placement.type !== 'held' && piece.placement.type !== 'gripped') movePiece(board, piece, time, { floating: isHovering(piece) || piece.toss != null });
		}
		this.status = {
			seats: readSeats(board, match),
			buttons: readButtons(board, match, this.player),
			pressed: this.pressed,
			idle: match.game?.idle ?? 0,
			ranking: match.ending?.standings != null,
		};
		this.display.advance(this.status, hands, board.now, board.now - before);
		return drawFrame(board, match, this.display, this.status, this.player, measure, buttonLabels);
	}

	public acknowledge(): void {
		this.match.acknowledge();
	}

	public takeSounds(): Sound[] {
		return this.board.takeSounds();
	}

	public hand(): HandState {
		return this.pointer.hand;
	}

	public aim(at: Point | null): void {
		this.pointer.aim(at);
	}

	public press(x: number, y: number): boolean {
		const button = this.status.buttons.find(({ area }) => covers(area, { x, y }));
		if (button == null) return this.match.movable && this.pointer.press(x, y, this.match.playable);
		this.pressed = button.enabled ? button.id : null;
		return button.enabled;
	}

	public drag(x: number, y: number): void {
		this.pointer.drag(x, y);
	}

	public lift(x: number, y: number): void {
		const { pressed } = this;
		if (pressed == null) {
			this.pointer.drop(this.match.playable);
			return;
		}
		this.pressed = null;
		const button = this.status.buttons.find(({ id, area, enabled }) => id === pressed && enabled && covers(area, { x, y }));
		if (button != null) this.push(button);
	}

	public abort(): void {
		this.pressed = null;
		this.pointer.abort();
	}

	private push({ id, area: { x, y, w } }: Button): void {
		const { board, layout, player, predictions } = this;
		board.emit({ kind: 'press', at: layout.middleInCards({ x: x + (w - layout.w) / 2, y }) });
		if (id === 'close') {
			this.onClose();
			return;
		}
		if (player == null) return;
		switch (id) {
			case 'nerts': predictions.ask({ type: 'nerts' }); return;
			case 'ready': predictions.ask({ type: 'ready', ready: !(this.match.seats[player]?.ready ?? false) }); return;
			case 'stuck': predictions.toggleStuck(board.places[player]); return;
		}
	}
}

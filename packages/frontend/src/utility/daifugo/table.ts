/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { LIMIT } from 'misskey-games/daifugo/index.js';
import { Board, SUBSTEP } from './board.js';
import { Clock } from './clock.js';
import { Display } from './display.js';
import { drawFrame } from './frame.js';
import { Gavel } from './gavel.js';
import { Hands } from './hands.js';
import { Match } from './match.js';
import { Pointer } from './pointer.js';
import { Signs } from './signs.js';
import { Standings } from './standings.js';
import type { Hand, HandState, Point } from 'misskey-games';
import type { InputMessage, StateMessage } from 'misskey-games/daifugo/index.js';
import type { Layout } from './layout.js';
import type { Frame, Measure } from '@/utility/tabletop/shapes.js';
import type { Sound } from '@/utility/tabletop/speaker.js';
import { movePiece } from '@/utility/tabletop/movement.js';
import { covers } from '@/utility/tabletop/shapes.js';

const SECOND = 1000;
const BLOWS = 2;

export type TableOptions = {
	size: number;
	player: number | null;
	key: string | null;
	calm: boolean;
	send: (message: InputMessage) => number | null;
	onClose: () => void;
	change: () => void;
	now?: () => number;
};

export class Table {
	private readonly board: Board;
	private readonly clock: Clock;
	private readonly gavel: Gavel;
	private readonly signs = new Signs();
	private readonly standings: Standings;
	private readonly match: Match;
	private readonly hands: Hands;
	private readonly pointer: Pointer;
	private readonly display: Display;
	private readonly onClose: () => void;
	private raised = 0;
	private pressed = false;

	constructor({ size, player, key, calm, send, onClose, change, now = () => performance.now() }: TableOptions) {
		this.board = new Board(size, player, calm);
		this.gavel = new Gavel(calm ? 1 : BLOWS);
		this.clock = new Clock(now, calm);
		this.standings = new Standings(this.board);
		this.match = new Match(this.board, this.clock, this.standings, key, send, change);
		this.hands = new Hands(this.board);
		this.pointer = new Pointer(this.board, this.match);
		this.display = new Display(this.board);
		this.onClose = onClose;
	}

	public get layout(): Layout {
		return this.board.layout;
	}

	public get awaiting(): boolean {
		return this.match.awaiting;
	}

	public get moving(): boolean {
		return this.display.moving || this.match.moving || this.board.moving || this.pointer.gripping || this.gavel.moving || this.signs.moving || this.standings.moving || this.clock.moving;
	}

	private get closable(): boolean {
		return this.match.stage.type === 'finished' && this.standings.isComplete(this.match.ranking);
	}

	public resize(width: number, height: number): void {
		this.pointer.abort();
		this.board.resize(width, height);
		this.gavel.reset();
	}

	public receive(message: StateMessage, connection: string): void {
		this.match.receive(message, connection);
		if (message.type === 'snapshot' || message.type === 'seats') this.hands.loseAbsent(message.seats);
	}

	public receiveHand(connection: string, hand: Hand | null): boolean {
		return this.hands.receive(this.match.seats, connection, hand);
	}

	public draw(elapsed: number, measure: Measure, closeLabel: string): Frame {
		const { board, match, clock, gavel, signs, pointer, hands, standings, display } = this;
		for (const piece of board.pieces) piece.start = piece.pose;
		const longest = board.calm ? elapsed : SUBSTEP;
		for (let left = elapsed; left > 1e-9; left -= longest) {
			const time = Math.min(left, longest);
			board.now += time;
			match.advance(time);
			this.swing(time);
			pointer.advance(time);
			for (const piece of board.pieces) if (piece.live && piece.placement.type !== 'gripped') movePiece(board, piece, time, { floating: piece.placement.type === 'claimed' });
		}
		clock.advance(elapsed, board.rates);
		signs.advance(match.view, board.rates, elapsed);
		display.advance(match, hands, { closable: this.closable, pressed: this.pressed }, elapsed);
		return drawFrame({ board, match, hands, clock, gavel, signs, standings, display }, measure, closeLabel);
	}

	private swing(time: number): void {
		const { board, match, gavel, clock } = this;
		const { layout } = board;
		const field = match.view?.field ?? null;
		if (match.clearing && !gavel.striking && !board.field.flat().some(piece => piece.live)) gavel.strike();
		if (!match.clearing) this.raised = field?.type === 'contested' && clock.left > 0 && !board.calm ? 1 - Math.min(clock.left * SECOND / LIMIT, 1) : 0;
		const rest = layout.gavel(!match.clearing && field?.type === 'reserved' ? field.by : null);
		const landed = gavel.advance({ rest, block: layout.block, raised: this.raised, rates: board.rates, time });
		if (landed === 0) return;
		board.emit({ kind: 'knock', at: layout.middleInCards(layout.cardCorner(layout.blockMiddle)) });
		if (landed === 1) match.sweep();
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
		this.pressed = this.closable && covers(this.layout.button, { x, y });
		return this.pressed || this.pointer.press({ x, y });
	}

	public drag(x: number, y: number): void {
		if (!this.pressed) this.pointer.drag({ x, y });
	}

	public lift(x: number, y: number): void {
		if (!this.pressed) {
			this.pointer.lift({ x, y });
			return;
		}
		this.pressed = false;
		if (!covers(this.layout.button, { x, y })) return;
		const { button, w } = this.layout;
		this.board.emit({ kind: 'press', at: this.layout.middleInCards({ x: button.x + (button.w - w) / 2, y: button.y }) });
		this.onClose();
	}

	public abort(): void {
		this.pressed = false;
		this.pointer.abort();
	}
}

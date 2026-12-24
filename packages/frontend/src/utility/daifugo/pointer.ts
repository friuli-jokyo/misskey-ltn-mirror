/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { HandState, Point } from 'misskey-games';
import type { Board } from './board.js';
import type { Match } from './match.js';
import type { Piece } from './piece.js';
import { CARD, UNIT } from '@/utility/tabletop/card-design.js';
import { flow, still } from '@/utility/tabletop/motion.js';
import { movePiece } from '@/utility/tabletop/movement.js';
import { covers } from '@/utility/tabletop/shapes.js';
import { Trace } from '@/utility/tabletop/trace.js';

type Grip = { lead: Piece; trace: Trace };

const SPREAD = CARD.index * UNIT;
const GRIPPED_LIFT = 2.5;

export class Pointer {
	private at: Point | null = null;
	private grip: Grip | null = null;
	private pressed: Point | null = null;

	constructor(private readonly board: Board, private readonly match: Match) {}

	public get gripping(): boolean {
		return this.grip != null;
	}

	public get hand(): HandState {
		const { layout, viewer } = this.board;
		const at = this.grip?.trace.at ?? this.at;
		return { at: at != null && viewer != null && layout.sized ? layout.toApproach(viewer, at) : null, card: null, reach: { x: 0, y: 0 } };
	}

	public aim(at: Point | null): void {
		this.at = at;
	}

	public press(at: Point): boolean {
		const { board } = this;
		const card = board.heldAt(at)?.id ?? null;
		if (card == null) {
			if (!covers(board.layout.fieldArea(0), at)) board.pick([]);
			else this.match.commit();
			return false;
		}
		this.pressed = at;
		board.touch(card);
		return true;
	}

	public drag(at: Point): void {
		const { board } = this;
		if (this.grip != null) {
			this.grip.trace.move(at, board.now);
			return;
		}
		if (this.pressed == null) return;
		const card = board.heldAt(at)?.id ?? null;
		const { touched } = board;
		if (card == null && touched != null) {
			this.match.grab(touched);
			this.grip = this.take(touched, this.pressed);
			this.grip?.trace.move(at, board.now);
			return;
		}
		this.pressed = at;
		board.touch(card);
	}

	public lift(at: Point): void {
		const { board } = this;
		this.drag(at);
		this.pressed = null;
		if (this.grip != null) {
			const { lead, trace } = this.grip;
			const middle = board.layout.cardMiddle({ x: trace.at.x + this.offset(lead).x, y: trace.at.y + this.offset(lead).y });
			const area = board.layout.fieldArea(0);
			const gripped = this.gripped();
			this.grip = null;
			if (!(covers(area, trace.at) || covers(area, middle)) || !this.match.commit()) board.putBack(gripped);
			return;
		}
		const { touched } = board;
		if (touched == null) return;
		board.touch(null);
		this.match.tap(touched);
	}

	public abort(): void {
		this.pressed = null;
		this.board.touch(null);
		if (this.grip == null) return;
		const gripped = this.gripped();
		this.grip = null;
		this.board.putBack(gripped);
	}

	public advance(time: number): void {
		if (this.grip == null) return;
		const { board } = this;
		const { lead, trace } = this.grip;
		const pieces = this.gripped();
		if (!pieces.includes(lead)) {
			this.abort();
			return;
		}
		const speed = trace.velocity(board.now);
		const from = this.offset(lead);
		for (const [index, piece] of pieces.entries()) {
			if (piece.placement.type !== 'gripped') continue;
			const { x, y } = piece.placement.offset;
			flow(x, from.x + (index - pieces.indexOf(lead)) * SPREAD * board.layout.w, board.rates.move, time);
			flow(y, from.y, board.rates.move, time);
			movePiece(board, piece, time, { guide: {
				x: { x: trace.at.x + x.x, v: speed.x + x.v, a: 0 },
				y: { x: trace.at.y + y.x, v: speed.y + y.v, a: 0 },
				angle: 0,
				lift: GRIPPED_LIFT,
			} });
		}
	}

	private offset({ placement }: Piece): Point {
		return placement.type === 'gripped' ? { x: placement.offset.x.x, y: placement.offset.y.x } : { x: 0, y: 0 };
	}

	private gripped(): Piece[] {
		return this.board.own.filter(({ placement }) => placement.type === 'gripped');
	}

	private take(card: number, at: Point): Grip | null {
		const { board } = this;
		const pieces = board.held.filter(({ id }) => id != null && board.pulled.has(id));
		const lead = pieces.find(({ id }) => id === card);
		board.touch(null);
		if (lead == null) return null;
		for (const piece of pieces) {
			piece.placement = { type: 'gripped', offset: { x: still(piece.motion.x.x - at.x), y: still(piece.motion.y.x - at.y) } };
			piece.live = true;
			piece.swaying = false;
		}
		board.settle();
		return { lead, trace: new Trace(at, board.now) };
	}
}

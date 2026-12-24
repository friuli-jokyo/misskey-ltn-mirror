/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { fitsCenter, fitsColumn } from 'misskey-games/nerts/index.js';
import { RESTING, isHovering, uppermost } from './piece.js';
import type { HandState, Point } from 'misskey-games';
import type { Card } from 'misskey-games/nerts/index.js';
import type { Board, Place } from './board.js';
import type { Piece } from './piece.js';
import type { Predictions } from './predictions.js';
import type { Motion } from '@/utility/tabletop/motion.js';
import { flow, limit, still } from '@/utility/tabletop/motion.js';
import { LEAN, movePiece } from '@/utility/tabletop/movement.js';
import { isFaceDown } from '@/utility/tabletop/piece.js';
import { Trace } from '@/utility/tabletop/trace.js';

type Grip = { lead: Piece; trace: Trace; leverX: number; leverY: number; swing: Motion };

const { sin, cos } = Math;

export class Pointer {
	private at: Point | null = null;
	private grip: Grip | null = null;

	constructor(private readonly board: Board, private readonly player: number | null, private readonly predictions: Predictions) {}

	public get gripping(): boolean {
		return this.grip != null;
	}

	private get offset(): Point {
		const placement = this.grip?.lead.placement;
		return placement?.type === 'gripped' ? placement.offset : { x: 0, y: 0 };
	}

	public get hand(): HandState {
		const { layout } = this.board;
		const at = this.grip?.trace.at ?? this.at;
		const { x, y } = this.offset;
		return {
			at: at != null && layout.sized ? layout.toBoard(at) : null,
			card: this.grip?.lead.id ?? null,
			reach: layout.turnReach({ x: x / layout.w, y: y / layout.w }),
		};
	}

	public aim(at: Point | null): void {
		this.at = at;
	}

	public press(x: number, y: number, playable: boolean): boolean {
		if (this.player == null) return false;
		const { layout, places } = this.board;
		const inside = (corner: Point) => layout.onCard(corner, { x, y });
		const place = places[this.player];
		if (inside(layout.stock(place.player))) {
			if (playable) this.turn(place);
			return false;
		}
		const singles = [...place.nerts.slice(-1), ...place.waste.filter(piece => !isHovering(piece)).slice(-1)];
		const column = place.columns.find(pieces => pieces.some(piece => inside(piece.goal)));
		const lead = column?.findLast(candidate => inside(candidate.goal)) ?? singles.find(candidate => inside(candidate.goal));
		if (lead == null || isHovering(lead)) return false;
		const group = column != null ? column.slice(column.indexOf(lead)).filter(candidate => !isHovering(candidate)) : [lead];
		if (group.some(candidate => candidate.face == null || isFaceDown(candidate.pose))) return false;
		const middle = layout.cardMiddle(lead.pose);
		const offset = ({ motion }: Piece): Point => {
			const held = layout.cardMiddle({ x: motion.x.x, y: motion.y.x });
			return { x: held.x - x, y: held.y - y };
		};
		this.letGo();
		this.grip = {
			lead,
			trace: new Trace({ x, y }, this.board.now),
			leverX: (middle.x - x) / layout.w,
			leverY: (middle.y - y) / layout.w,
			swing: still(0),
		};
		for (const candidate of group) {
			candidate.placement = { type: 'gripped', offset: offset(candidate) };
			candidate.live = true;
		}
		return true;
	}

	public drag(x: number, y: number): void {
		this.grip?.trace.move({ x, y }, this.board.now);
	}

	public letGo(): Piece[] {
		if (this.grip == null) return [];
		const pieces = this.gripped();
		this.grip = null;
		for (const piece of pieces) piece.placement = RESTING;
		return pieces;
	}

	public abort(): void {
		if (this.grip != null) this.board.settle(this.letGo());
	}

	public drop(playable: boolean): void {
		if (this.grip == null || this.player == null) return;
		const { board } = this;
		const { layout, river } = board;
		const { grip: { lead, trace: { at: { x, y } } }, offset } = this;
		const corner = layout.cardCorner({ x: x + offset.x, y: y + offset.y });
		const card = lead.id;
		const place = board.places[this.player];
		const group = this.letGo();
		if (card == null) {
			board.settle(group);
			return;
		}
		const claims = (pile: number) => board.pieces().flatMap(({ id, claim }) => id != null && claim === pile ? [id] : []);
		const home = [place.nerts, place.waste, ...place.columns].find(pieces => pieces.includes(lead));
		const options: { distance: number; run: () => void }[] = [];
		if (group.length === 1 && playable) {
			for (const pile of river.keys()) {
				const distance = layout.pileCatch(pile, corner);
				const onto = claims(pile).sort((a, b) => b - a).at(0) ?? uppermost(river[pile])?.id ?? null;
				if (distance != null && fitsCenter(card, onto)) options.push({ distance, run: () => this.moveToCenter(lead, card, pile, onto) });
			}
		}
		if (home != null && !home.some(isHovering)) {
			for (const [column, pieces] of place.columns.entries()) {
				const distance = layout.columnCatch(column, pieces.length, corner);
				const onto = uppermost(pieces);
				if (pieces === home || pieces.some(other => isHovering(other) || other.face == null) || !fitsColumn(card, onto?.id ?? null)) continue;
				if (distance != null) options.push({ distance, run: () => this.moveToColumn(place, group, card, column, onto?.id ?? null) });
			}
		}
		const best = options.sort((a, b) => a.distance - b.distance).at(0);
		if (best != null) best.run();
		else board.settle(group);
	}

	public advance(time: number): void {
		if (this.grip == null) return;
		const { layout, calm, now } = this.board;
		const { trace, leverX, leverY, swing } = this.grip;
		const { x, y } = trace.at;
		const speed = trace.velocity(now);
		flow(swing, calm ? 0 : limit((leverY * speed.x - leverX * speed.y) / layout.w / 64, 0.14), LEAN, time);
		const across = cos(swing.x);
		const along = sin(swing.x);
		for (const piece of this.gripped()) {
			if (piece.placement.type !== 'gripped') continue;
			const { x: dx, y: dy } = piece.placement.offset;
			const corner = layout.cardCorner({ x: x + dx * across - dy * along, y: y + dx * along + dy * across });
			movePiece(this.board, piece, time, { guide: { x: { x: corner.x, v: speed.x, a: 0 }, y: { x: corner.y, v: speed.y, a: 0 }, angle: swing.x } });
		}
	}

	private gripped(): Piece[] {
		return this.board.pieces().filter(({ placement }) => placement.type === 'gripped');
	}

	private turn(place: Place): void {
		if (!place.waste.some(isHovering) && place.stock.length + place.waste.length > 0) this.predictions.turn(place);
	}

	private moveToCenter(piece: Piece, card: Card, pile: number, onto: Card | null): void {
		piece.claim = pile;
		piece.placement = { type: 'claimed', at: { ...this.board.layout.pile(pile), lift: this.board.hover } };
		this.board.settle([piece]);
		this.predictions.ask({ type: 'center', card, pile, onto }, [piece]);
	}

	private moveToColumn(place: Place, group: Piece[], card: Card, column: number, onto: Card | null): void {
		const { board } = this;
		const fromNerts = place.nerts.includes(group[0]);
		board.transfer(group, place.columns[column]);
		if (fromNerts) board.reveal(place, null);
		board.clearStuck();
		board.settle(group);
		this.predictions.ask({ type: 'column', card, column, onto });
	}
}

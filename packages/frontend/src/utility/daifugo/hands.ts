/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Hand, Point, Seat } from 'misskey-games';
import type { Board } from './board.js';
import { Trace } from '@/utility/tabletop/trace.js';

type HandTrack = { connection: string; time: number; present: boolean; trace: Trace };

export class Hands {
	private readonly tracks = new Map<number, HandTrack>();

	constructor(private readonly board: Board) {}

	public isPresent(player: number): boolean {
		return this.tracks.get(player)?.present === true;
	}

	public tip(player: number): Point | null {
		const track = this.tracks.get(player);
		return track != null ? this.board.layout.fromApproach(player, track.trace.at) : null;
	}

	public receive(seats: (Seat | null)[], connection: string, hand: Hand | null): boolean {
		const player = seats.findIndex(seat => seat?.connection === connection);
		if (player < 0 || player === this.board.viewer) return false;
		const known = this.tracks.get(player);
		const track = known?.connection === connection ? known : null;
		if (hand == null) {
			if (track != null) track.present = false;
			return track != null;
		}
		if (track != null && hand.time <= track.time) return false;
		if (hand.at == null) {
			if (track == null || !track.present) return false;
			track.present = false;
			track.time = hand.time;
			return true;
		}
		if (track == null || !track.present) {
			this.tracks.set(player, { connection, time: hand.time, present: true, trace: new Trace(hand.at, this.board.now) });
			return true;
		}
		const { x, y } = track.trace.at;
		track.trace.move(hand.at, this.board.now, (hand.time - track.time) / 1000);
		track.time = hand.time;
		return x !== hand.at.x || y !== hand.at.y;
	}

	public loseAbsent(seats: (Seat | null)[]): void {
		for (const [player, track] of this.tracks) if (seats[player]?.connection !== track.connection || !seats[player].connected) track.present = false;
	}
}

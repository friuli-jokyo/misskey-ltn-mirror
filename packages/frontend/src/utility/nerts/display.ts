/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { IDLE_LIMIT } from 'misskey-games/nerts/index.js';
import { DIGITS, GAUGE_KEYS } from './status.js';
import type { HandTrack, Hands } from './hands.js';
import type { ButtonPart, Status } from './status.js';
import type { Rates } from '@/utility/tabletop/motion.js';
import { Counter } from '@/utility/tabletop/counter.js';
import { Eased } from '@/utility/tabletop/motion.js';

export const FAINT = 1e-3;

const times = <T>(count: number, make: () => T): T[] => Array.from({ length: count }, make);

export class SeatDisplay {
	public readonly marked = new Eased();
	public readonly present = new Eased();
	public readonly low = new Eased();
	public readonly total = new Counter(DIGITS, true);
	public readonly round = new Counter(DIGITS - 1, true);
	public readonly ping = new Counter(DIGITS, false);
	public readonly jitter = new Counter(DIGITS, false);
	public readonly loss = new Counter(DIGITS, false);
}

class ButtonDisplay {
	public readonly on = new Eased();
	public readonly calling = new Eased();
	public readonly glow = new Eased();
	public readonly sunk = new Eased();
}

export class HandDisplay {
	public readonly seen = new Eased();
	public readonly holding = new Eased();
	public track: HandTrack | null = null;
}

export class Display {
	public readonly seats: SeatDisplay[];
	public readonly hands: HandDisplay[];
	public readonly buttons: Record<ButtonPart, ButtonDisplay> = { nerts: new ButtonDisplay(), stock: new ButtonDisplay() };
	public readonly idle = times(IDLE_LIMIT, () => new Eased());
	public readonly standings = new Eased();
	public beat = 1;
	public moving = false;

	constructor(size: number, private readonly calm: boolean, private readonly rates: Rates) {
		this.seats = times(size, () => new SeatDisplay());
		this.hands = times(size, () => new HandDisplay());
	}

	public advance({ seats, buttons, pressed, idle, ranking }: Status, hands: Hands, now: number, time: number): void {
		const { move, press, count } = this.rates;
		const ease = (eased: Eased, target: number, rate = move) => {
			if (!eased.approach(target, rate, time)) this.moving = true;
		};
		const turn = (counter: Counter, value: number | null, plus = 0) => {
			if (!counter.approach(value, plus, count, time)) this.moving = true;
		};
		this.moving = false;
		this.beat = this.calm ? 1 : (1 - Math.cos(2 * Math.PI * now)) / 2;
		for (const seat of seats) {
			const display = this.seats[seat.player];
			ease(display.marked, seat.marked ? 1 : 0);
			ease(display.present, seat.present ? 1 : 0);
			ease(display.low, seat.low);
			turn(display.total, seat.points?.total ?? null);
			turn(display.round, seat.points?.round ?? null, 1);
			for (const name of GAUGE_KEYS) turn(display[name], seat[name]);
		}
		ease(this.standings, ranking ? 1 : 0);
		for (const { id, part, enabled, lit } of buttons) {
			const display = this.buttons[part];
			ease(display.on, enabled ? 1 : 0);
			ease(display.calling, id === 'nerts' && enabled ? 1 : 0);
			if (display.calling.value > 0 && !this.calm) this.moving = true;
			ease(display.glow, lit ? 1 : 0);
			ease(display.sunk, enabled && (pressed === id || lit) ? 1 : 0, press);
			if (id === 'stuck') for (const [index, eased] of this.idle.entries()) ease(eased, idle > index ? 1 : 0);
		}
		for (const [player, display] of this.hands.entries()) {
			const track = hands.track(player);
			ease(display.seen, track?.present === true ? 1 : 0);
			ease(display.holding, track?.carry != null ? 1 : 0);
			if (display.seen.value >= FAINT) display.track = track ?? display.track;
		}
	}
}

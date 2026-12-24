/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { TRACKS, connectionName, decodeEchoes, encodeHand, encodeJson } from 'misskey-games';
import type { Gauge, Group, HandState, InputMessage, Seat, Session } from 'misskey-games';

const REORDERING = 3;
const GAUGE_SAMPLES = 100;
const HAND_INTERVAL = 1000 / 60;

const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length;

export class Meter {
	private samples: { time: number; elapsed: number | null }[] = [];

	private get newest(): number {
		return this.samples.findLastIndex(({ elapsed }) => elapsed != null);
	}

	public send(time: number): void {
		this.samples.push({ time, elapsed: null });
		const oldest = this.newest + 1;
		if (this.samples.length - oldest > GAUGE_SAMPLES + REORDERING) this.samples.splice(oldest + 1, 1);
	}

	public receive(time: number, elapsed: number): void {
		const index = this.samples.findIndex(sample => sample.time >= time);
		if (index < 0) return;
		const sample = this.samples[index];
		if (sample.time === time) sample.elapsed ??= elapsed;
		else if (index > 0) this.samples.splice(index, 0, { time, elapsed });
	}

	public read(now: number): Gauge {
		const { newest } = this;
		if (newest < 0) return { ping: NaN, jitter: NaN, loss: NaN };
		const decided = this.samples.filter(({ elapsed }, index) => elapsed != null || index <= newest - REORDERING).slice(-GAUGE_SAMPLES);
		const next = this.samples.at(newest + 1);
		this.samples = this.samples.slice(this.samples.indexOf(decided[0]));
		const returned = decided.flatMap(({ elapsed }) => elapsed ?? []);
		return {
			ping: Math.max(mean(returned), next != null ? now - next.time : 0),
			jitter: returned.length > 1 ? mean(returned.slice(1).map((elapsed, index) => Math.abs(elapsed - returned[index]))) : 0,
			loss: 100 * (1 - returned.length / decided.length),
		};
	}
}

export type OutgoingHandlers = {
	gauge: (gauge: Gauge) => void;
	sample: () => HandState;
};

export type ConnectionEnd = 'displaced' | 'closed';

export class Outgoing {
	private readonly meter = new Meter();
	private readonly seated = Promise.withResolvers<void>();
	private readonly inputAlias = Promise.withResolvers<number>();
	private seat: { player: number; user: string } | null = null;
	private input: Group | null = null;
	private handAlias: number | null = null;
	private nextHand = 0;
	private alive = true;

	constructor(
		private readonly session: Session,
		private readonly connection: string,
		private readonly handlers: OutgoingHandlers,
	) {}

	public get closed(): Promise<unknown> {
		return this.session.closed;
	}

	public receiveSeats(seats: (Seat | null)[], complete: boolean): ConnectionEnd | null {
		const player = seats.findIndex(seat => seat?.connection === this.connection);
		const seat = seats[player];
		if (seat != null) {
			if (this.seat != null || complete && seat.connected) {
				this.seat = { player, user: seat.user };
				this.seated.resolve();
			}
			return null;
		}
		if (this.seat == null) return null;
		const { user } = this.seat;
		return seats.find(other => other?.user === user)?.connection != null ? 'displaced' : 'closed';
	}

	public receiveEchoes(payload: Uint8Array): void {
		const now = performance.now();
		for (const echo of decodeEchoes(payload)) if (echo.player === this.seat?.player) this.meter.receive(echo.time, now - echo.time - echo.held);
	}

	public async offer(): Promise<void> {
		await this.session.offer(connectionName(this.connection), {
			[TRACKS.hand]: { subscribed: alias => { this.handAlias = alias; } },
			[TRACKS.input]: { subscribed: this.inputAlias.resolve },
		});
	}

	public async openInput(): Promise<void> {
		await this.seated.promise;
		this.input = await this.session.openGroup(await this.inputAlias.promise, 0);
	}

	public begin(): void {
		this.keepHand(performance.now());
	}

	public send(message: InputMessage): number | null {
		if (this.input == null || !this.alive) return null;
		const { objects } = this.input;
		void this.input.send(encodeJson(message)).catch(() => {});
		return objects;
	}

	private keepHand(due: number): void {
		if (!this.alive) return;
		const time = performance.now();
		const gauge = this.meter.read(time);
		if (this.handAlias != null) {
			this.meter.send(time);
			this.session.sendDatagram(this.handAlias, this.nextHand++, encodeHand({ time, inputs: this.input?.objects ?? 0, ...this.handlers.sample(), ...gauge }));
		}
		this.handlers.gauge(gauge);
		const next = Math.max(due + HAND_INTERVAL, time);
		window.setTimeout(() => { this.keepHand(next); }, next - time);
	}

	public close(): void {
		this.alive = false;
		this.session.close();
	}
}

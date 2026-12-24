/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { constants, createGzip } from 'node:zlib';
import { stageWinners } from 'misskey-games';
import type { Hand, InputMessage, Point, StateMessage } from 'misskey-games';
import type { GameName } from './names.js';

const ENTRIES_PER_SECOND = 60;
const SAMPLES_PER_GAUGE = 100;

const round = (value: number, digits: number) => Number(value.toFixed(digits));

export class MatchRecord {
	private readonly gzip = createGzip();
	private readonly started = performance.now();
	private readonly written: Promise<void>;
	private readonly counts = new Map<string, number>();
	private readonly hands = new Map<number, { shape: string; samples: number }>();
	private round: number | null = null;
	private seats = '';

	constructor(directory: string, game: GameName, seats: number, onError: (error: unknown) => void) {
		const startedAt = new Date().toISOString();
		const file = join(directory, `${startedAt.replace(/[:.]/g, '-')}-${randomUUID()}.jsonl.gz`);
		this.written = pipeline(this.gzip, createWriteStream(file, { flags: 'wx', mode: 0o600 })).catch(onError);
		this.write({ type: 'match', game, startedAt, seats });
	}

	public state(message: StateMessage): void {
		switch (message.type) {
			case 'snapshot': {
				const { stage } = message;
				const winners = stageWinners(stage);
				if ('round' in stage && stage.round !== this.round) {
					this.round = stage.round;
					this.write({ type: 'round', round: stage.round, view: stage.game });
				}
				if (winners != null) this.write({ type: 'ended', winners });
				break;
			}
			case 'answer':
				this.writeLimited(message.player, 'accepted', { input: message.input, events: message.events });
				break;
			case 'refusal':
				this.writeLimited(message.player, 'refused', { input: message.input, reason: message.reason });
				break;
			case 'events':
				this.write({ type: 'events', events: message.events });
				break;
			case 'seats': {
				const seats = message.seats.map(seat => seat == null ? null : { connected: seat.connected, ready: seat.ready });
				const shape = JSON.stringify(seats);
				if (shape === this.seats) break;
				this.seats = shape;
				this.write({ type: 'seats', seats });
				this.gzip.flush(constants.Z_SYNC_FLUSH);
				break;
			}
		}
	}

	public input(player: number, index: number, message: InputMessage): void {
		this.writeLimited(player, 'input', { input: index, message });
	}

	public hand(player: number, { time, inputs, at, card, reach, ping, jitter, loss }: Hand): void {
		const point = ({ x, y }: Point) => [round(x, 3), round(y, 3)];
		const last = this.hands.get(player) ?? { shape: '', samples: 0 };
		const state = { position: at != null ? point(at) : null, card, reach: card != null ? point(reach) : null };
		const shape = JSON.stringify(state);
		const samples = last.samples + 1;
		this.hands.set(player, { shape, samples });
		if (shape !== last.shape) this.writeLimited(player, 'hand', { sent: round(time, 2), inputs, ...state });
		if (samples % SAMPLES_PER_GAUGE === 0) this.writeLimited(player, 'gauge', { sent: round(time, 2), ping: round(ping, 2), jitter: round(jitter, 2), loss: round(loss, 4) });
	}

	public async close(): Promise<void> {
		if (!this.gzip.writableEnded) this.gzip.end();
		await this.written;
	}

	private writeLimited(player: number, type: string, entry: Record<string, unknown>): void {
		const key = `${player}:${type}`;
		const count = this.counts.get(key) ?? 0;
		if (count >= ENTRIES_PER_SECOND * (1 + (performance.now() - this.started) / 1000)) return;
		this.counts.set(key, count + 1);
		this.write({ type, player, ...entry });
	}

	private write(entry: Record<string, unknown>): void {
		if (!this.gzip.writable) return;
		this.gzip.write(`${JSON.stringify({ at: round(performance.now() - this.started, 2), ...entry })}\n`);
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { computed, shallowRef } from 'vue';
import { isWaiting } from 'misskey-games';
import type { GameTypes, Gauge, Hand, HandState, InputMessage, Snapshot, StateMessage } from 'misskey-games';
import type { GameCanvas, GameTable } from '@/utility/games/canvas.js';

type Shown = { type: 'none' } | { type: 'running'; table: GameTable; outdated: boolean } | { type: 'finished'; table: GameTable };

export class ShownTable<Types extends GameTypes> {
	private readonly shown = shallowRef<Shown>({ type: 'none' });
	private key: string | null = null;
	public readonly visible = computed(() => this.shown.value.type !== 'none');

	constructor(
		private readonly canvas: () => GameCanvas<Types> | null,
		private readonly send: (message: InputMessage<Types>) => number | null,
	) {}

	private get table(): GameTable | null {
		return this.shown.value.type !== 'none' ? this.shown.value.table : null;
	}

	public get awaiting(): boolean {
		return this.table?.awaiting ?? false;
	}

	public get hand(): HandState {
		return this.table?.hand() ?? { at: null, card: null, reach: { x: 0, y: 0 } };
	}

	public expire(key: string | null = null): void {
		this.key = key;
		const shown = this.shown.value;
		if (shown.type === 'running') this.shown.value = { ...shown, outdated: true };
	}

	public receive(message: StateMessage<Types>, connection: string, player: number | null): void {
		if (message.type === 'snapshot') this.arrange(message, player);
		const shown = this.shown.value;
		if (shown.type !== 'running') return;
		this.canvas()?.receive(message, connection);
		if (message.type === 'snapshot' && isWaiting(message.stage)) this.shown.value = { type: 'finished', table: shown.table };
	}

	public receiveHand(connection: string, hand: Hand | null): void {
		this.canvas()?.receiveHand(connection, hand);
	}

	public receiveGauge(player: number, gauge: Gauge): void {
		if (this.shown.value.type === 'running') this.canvas()?.receiveGauge(player, gauge);
	}

	private arrange({ stage, seats }: Snapshot<Types>, player: number | null): void {
		const shown = this.shown.value;
		if (stage.type === 'gathering') {
			if (shown.type === 'running') this.close();
		} else if (shown.type === 'running' ? shown.outdated : stage.type !== 'finished') {
			this.open(seats.length, player);
		}
	}

	private open(size: number, player: number | null): void {
		const table = this.canvas()?.open({ size, player, key: this.key, send: this.send, onClose: () => { this.close(); } });
		if (table != null) this.shown.value = { type: 'running', table, outdated: false };
	}

	private close(): void {
		this.canvas()?.close();
		this.shown.value = { type: 'none' };
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { TRACKS, connectionName, decodeHand, decodeMessage } from 'misskey-games';
import type { Hand, InputMessage, Session } from 'misskey-games';
import { bindThis } from '@/decorators.js';
import type { Room } from './Room.js';

type PlayerHandlers = {
	input: (player: number, index: number, message: InputMessage) => Promise<void>;
	hand: (player: number, hand: Hand) => void;
};

type ConnectionState = 'expected' | 'attached' | 'dismissed';

export type Arrival = 'done' | 'unreachable' | 'superseded';

export class PlayerConnection {
	private currentState: ConnectionState = 'expected';
	private arrival: Promise<Arrival> | null = null;
	private readonly end = Promise.withResolvers<void>();

	constructor(
		private readonly id: string,
		public readonly user: string,
		private readonly room: Room,
		private readonly opening: Promise<Session>,
		private readonly handlers: PlayerHandlers,
	) {
		opening.then(session => session.closed).then(this.dismiss, this.dismiss);
	}

	public get state(): ConnectionState {
		return this.currentState;
	}

	public get player(): number | null {
		return this.room.playerBy(this.id);
	}

	public get ended(): Promise<void> {
		return this.end.promise;
	}

	public arrive(): Promise<Arrival> {
		return this.arrival ??= this.tryAttaching();
	}

	private async tryAttaching(): Promise<Arrival> {
		try {
			await Promise.race([this.attach(), this.ended.then(() => { throw new Error('ended'); })]);
			return 'done';
		} catch {
			this.dismiss();
			return this.room.linkState(this.user, this.id) === 'superseded' ? 'superseded' : 'unreachable';
		}
	}

	private get attachedPlayer(): number | null {
		return this.currentState === 'attached' ? this.player : null;
	}

	private async attach(): Promise<void> {
		const session = await this.opening;
		const name = connectionName(this.id);
		const { ended } = await session.subscribe(name, TRACKS.input, ({ object, payload }) => {
			const message = decodeMessage(payload, this.room.game);
			const { attachedPlayer } = this;
			return message != null && attachedPlayer != null ? this.handlers.input(attachedPlayer, object, message) : undefined;
		});
		await session.subscribe(name, TRACKS.hand, ({ payload }) => {
			const hand = decodeHand(payload);
			const { attachedPlayer } = this;
			if (hand != null && attachedPlayer != null) this.handlers.hand(attachedPlayer, hand);
		});
		if (this.room.attach(this.id) == null) throw new Error('superseded');
		this.currentState = 'attached';
		void ended.then(this.dismiss);
	}

	@bindThis
	public dismiss(): void {
		if (this.currentState === 'dismissed') return;
		this.currentState = 'dismissed';
		this.room.detach(this.id);
		this.opening.then(session => { session.close(); }, () => {});
		this.end.resolve();
	}
}

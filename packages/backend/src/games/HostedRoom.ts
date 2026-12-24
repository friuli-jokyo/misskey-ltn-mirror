/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { randomInt } from 'node:crypto';
import { TRACKS, serverName } from 'misskey-games';
import type { Session, StateMessage } from 'misskey-games';
import { bindThis } from '@/decorators.js';
import { EchoBatcher } from './EchoBatcher.js';
import { MatchRecorder } from './MatchRecorder.js';
import { PlayerConnection } from './PlayerConnection.js';
import { Room } from './Room.js';
import { StatePublisher } from './StatePublisher.js';
import type { Game } from './Game.js';
import type { RecordOptions } from './MatchRecorder.js';
import type { Arrival } from './PlayerConnection.js';
import type { RelayLink } from './RelayLink.js';
import type { Relay } from './RelayProvider.js';
import type { RoomChange } from './Room.js';

export class HostedRoom {
	public readonly room: Room;
	private readonly publisher: StatePublisher;
	private readonly echoes: EchoBatcher;
	private readonly recorder: MatchRecorder | null;
	private readonly connections = new Map<string, PlayerConnection>();
	private readonly expiries = new Map<string, NodeJS.Timeout>();
	private withdraw: (() => void) | null = null;
	private closed = false;

	constructor(id: string, game: Game, creator: string, link: Pick<RelayLink, 'session'>, recordOptions: RecordOptions | null, private readonly onChange: (change: RoomChange) => void) {
		this.room = new Room(id, game, creator, randomInt, { send: this.send, change: this.change });
		this.publisher = new StatePublisher(link);
		this.echoes = new EchoBatcher(link, this.room);
		this.recorder = recordOptions != null ? new MatchRecorder(game.name, recordOptions) : null;
	}

	@bindThis
	private send(message: StateMessage): void {
		this.recorder?.state(message);
		this.publisher.send(message);
	}

	@bindThis
	private change(change: RoomChange): void {
		if (change === 'left') this.dismissUnseated();
		this.onChange(change);
	}

	public async publish(session: Session): Promise<void> {
		this.publisher.alias = null;
		this.echoes.alias = null;
		const withdraw = await session.publish(serverName(this.room.id), {
			[TRACKS.state]: { subscribed: alias => { this.publisher.alias = alias; this.room.sendSnapshot(); } },
			[TRACKS.echo]: { subscribed: alias => { this.echoes.alias = alias; } },
		});
		if (this.closed) withdraw();
		else this.withdraw = withdraw;
	}

	private get unseated(): PlayerConnection[] {
		return [...this.connections.values()].filter(({ player }) => player == null);
	}

	private dismissUnseated(): void {
		for (const connection of this.unseated) if (connection.state !== 'attached' || this.room.seatedAs(connection.user) == null) connection.dismiss();
	}

	private endWait(user: string): void {
		clearTimeout(this.expiries.get(user));
		this.expiries.delete(user);
	}

	private limitWait(connection: PlayerConnection, lifetime: number): void {
		this.expiries.set(connection.user, setTimeout(() => {
			this.expiries.delete(connection.user);
			if (this.room.waiting) this.room.leave(connection.user);
			else connection.dismiss();
		}, lifetime * 1000));
	}

	public async admit(user: string, id: string, { readUrl, lifetime }: Relay, connect: () => Promise<Session>): Promise<void> {
		if (this.room.admit(user, id, readUrl) == null) return;
		this.dismissUnseated();
		const connection = new PlayerConnection(id, user, this.room, connect(), {
			input: (player, index, message) => {
				this.recorder?.input(player, index, message);
				this.room.receive(id, index, message);
				return this.publisher.sent;
			},
			hand: (player, hand) => {
				this.recorder?.hand(player, hand);
				this.echoes.add(player, hand.time);
			},
		});
		this.connections.set(id, connection);
		this.endWait(user);
		if (lifetime != null) this.limitWait(connection, lifetime);
		await connection.ended;
		this.connections.delete(id);
		this.dismissUnseated();
	}

	public async arrive(id: string): Promise<Arrival> {
		const connection = this.connections.get(id);
		if (connection == null) return 'superseded';
		const arrival = await connection.arrive();
		if (arrival !== 'done') return arrival;
		if (connection.player != null) this.endWait(connection.user);
		for (const other of this.unseated) other.dismiss();
		return arrival;
	}

	public async closeRecord(): Promise<void> {
		await this.recorder?.close();
	}

	public close(): void {
		this.closed = true;
		for (const user of [...this.expiries.keys()]) this.endWait(user);
		for (const connection of this.connections.values()) connection.dismiss();
		this.withdraw?.();
		this.room.close();
		void this.closeRecord();
	}
}

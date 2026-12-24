/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { SERVER_PREFIX, namePath } from 'misskey-games';
import type { Session } from 'misskey-games';
import { bindThis } from '@/decorators.js';
import { HostedRoom } from './HostedRoom.js';
import { RelayLink } from './RelayLink.js';
import type { Games } from './Game.js';
import type { RecordOptions } from './MatchRecorder.js';
import type { GameName } from './names.js';
import type { Arrival } from './PlayerConnection.js';
import type { Connect } from './RelayLink.js';
import type { Relay, RelayProvider } from './RelayProvider.js';
import type { Room } from './Room.js';

export class RelayHost {
	public readonly link: RelayLink;
	private readonly hosted = new Map<string, HostedRoom>();
	private announced = '[]';

	private constructor(
		private readonly games: Games,
		provider: RelayProvider,
		relay: Relay,
		connect: Connect,
		private readonly recordOptions: RecordOptions | null,
		private readonly onError: (error: unknown) => void,
		private readonly onListings: () => void,
	) {
		this.link = new RelayLink(provider, relay, connect, this.publish, onError);
	}

	public static async open(games: Games, provider: RelayProvider, connect: Connect, recordOptions: RecordOptions | null, onError: (error: unknown) => void, onListings: () => void): Promise<RelayHost> {
		await provider.prepare?.(onError);
		return new RelayHost(games, provider, await provider.open(namePath(SERVER_PREFIX)), connect, recordOptions, onError, onListings);
	}

	@bindThis
	private async publish(session: Session): Promise<void> {
		await Promise.all([...this.hosted.values()].map(hosted => hosted.publish(session)));
	}

	public async stop(): Promise<void> {
		await Promise.all([...[...this.hosted.values()].map(hosted => hosted.closeRecord()), this.link.stop()]);
	}

	public async create<T>(id: string, game: GameName, creator: string, enter: (room: Room) => T): Promise<T | null> {
		const hosted = new HostedRoom(id, this.games[game], creator, this.link, this.recordOptions, change => {
			if (change === 'listing') this.announce();
			else this.discardIfAbandoned(id);
		});
		this.hosted.set(id, hosted);
		try {
			if (this.link.session != null && !await this.published(hosted, this.link.session)) return null;
			return enter(hosted.room);
		} finally {
			this.discardIfAbandoned(id);
		}
	}

	private async published(hosted: HostedRoom, session: Session): Promise<boolean> {
		try {
			await hosted.publish(session);
			return true;
		} catch (error) {
			this.onError(error);
			return false;
		}
	}

	private discardIfAbandoned(id: string): void {
		const hosted = this.hosted.get(id);
		if (hosted == null || !hosted.room.abandoned) return;
		this.hosted.delete(id);
		hosted.close();
		this.announce();
	}

	private announce(): void {
		const listings = JSON.stringify(this.rooms.map(({ entry }) => entry));
		if (listings === this.announced) return;
		this.announced = listings;
		this.onListings();
	}

	public get(id: string): Room | null {
		return this.hosted.get(id)?.room ?? null;
	}

	public get rooms(): Room[] {
		return [...this.hosted.values()].map(({ room }) => room);
	}

	public admit(id: string, user: string, connection: string, relay: Relay): void {
		void this.hosted.get(id)?.admit(user, connection, relay, () => this.link.dial(relay.readUrl())).then(relay.close).catch(this.onError);
	}

	public async arrive(id: string, connection: string): Promise<Arrival> {
		return await this.hosted.get(id)?.arrive(connection) ?? 'superseded';
	}
}

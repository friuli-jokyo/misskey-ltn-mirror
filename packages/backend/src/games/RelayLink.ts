/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Session, connectionName, namePath } from 'misskey-games';
import type { Relay, RelayProvider } from './RelayProvider.js';

export type Connect = (url: string) => Parameters<typeof Session.open>[0];

export class RelayLink {
	private readonly relays = new Set<Relay>();
	private readonly relay: Relay;
	private current: Session | null = null;
	private connecting: Promise<void> | null = null;
	private readonly stopping = new AbortController();

	constructor(
		private readonly provider: RelayProvider,
		relay: Relay,
		private readonly openTransport: Connect,
		private readonly publish: (session: Session) => Promise<unknown>,
		private readonly onError: (error: unknown) => void,
	) {
		this.relay = this.track(relay);
	}

	public get session(): Session | null {
		return this.current;
	}

	public get readUrl(): string {
		return this.relay.readUrl();
	}

	private track(relay: Relay): Relay {
		const tracked: Relay = { ...relay, close: async () => { if (this.relays.delete(tracked)) await relay.close(); } };
		this.relays.add(tracked);
		return tracked;
	}

	public async openRelay(connection: string): Promise<Relay> {
		return this.track(await this.provider.open(namePath(connectionName(connection))));
	}

	public dial(url: string): Promise<Session> {
		return Session.open(this.openTransport(this.provider.reach(url)));
	}

	public connect(): Promise<void> {
		return this.connecting ??= this.establish().catch((error: unknown) => {
			this.current?.close();
			this.current = null;
			this.connecting = null;
			throw error;
		});
	}

	private async establish(): Promise<void> {
		this.stopping.signal.throwIfAborted();
		const session = await this.dial(this.relay.writeUrl());
		this.current = session;
		this.stopping.signal.throwIfAborted();
		await this.publish(session);
		void session.closed.then(() => {
			this.current = null;
			this.connecting = null;
			if (!this.stopping.signal.aborted) this.connect().catch(this.onError);
		});
	}

	public async stop(): Promise<void> {
		this.stopping.abort();
		this.current?.close();
		await Promise.all([...this.relays].map(relay => relay.close().catch(this.onError)));
	}
}

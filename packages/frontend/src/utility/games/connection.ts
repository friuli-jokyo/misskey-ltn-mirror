/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PROTOCOL, Session, TRACKS, connectionName, decodeHand, decodeState, serverName } from 'misskey-games';
import { Outgoing } from './outgoing.js';
import type { Admission, GameTypes, Hand, InputMessage, Seat, StateMessage } from 'misskey-games';
import type { Received } from 'misskey-games/moq/session.js';
import type { ConnectionEnd, OutgoingHandlers } from './outgoing.js';

export type ConnectionHandlers<Types extends GameTypes> = OutgoingHandlers & {
	state: (message: StateMessage<Types>) => void;
	hand: (connection: string, hand: Hand | null) => void;
	sync: () => Promise<unknown>;
};

async function dial(url: string, signal: AbortSignal): Promise<Session> {
	const transport = new WebTransport(url, { protocols: [PROTOCOL] } as WebTransportOptions);
	const close = () => { transport.close(); };
	signal.addEventListener('abort', close);
	try {
		return await Session.open(transport);
	} finally {
		signal.removeEventListener('abort', close);
	}
}

class StateReader<Types extends GameTypes> {
	private group = -1;

	public read({ group, object, payload }: Received): StateMessage<Types> | null {
		if (group < this.group || group > this.group && object !== 0) return null;
		this.group = group;
		return decodeState<Types>(payload);
	}
}

class FollowedHand {
	private session: Session | null = null;
	private readonly stopping = new AbortController();

	constructor(
		private readonly connection: string,
		private readonly url: string,
		private readonly receive: (hand: Hand | null) => void,
	) {}

	public async follow(): Promise<void> {
		const { signal } = this.stopping;
		const session = await dial(this.url, signal);
		if (signal.aborted) {
			session.close();
			return;
		}
		this.session = session;
		try {
			const { ended } = await session.subscribe(connectionName(this.connection), TRACKS.hand, ({ payload }) => {
				const hand = decodeHand(payload);
				if (hand != null) this.receive(hand);
			});
			await Promise.race([ended, session.closed]);
			this.receive(null);
		} finally {
			session.close();
		}
	}

	public close(): void {
		this.stopping.abort();
		this.session?.close();
	}
}

export class RoomConnection<Types extends GameTypes> {
	private readonly reader = new StateReader<Types>();
	private readonly followed = new Map<string, FollowedHand>();
	private readonly end = Promise.withResolvers<ConnectionEnd>();
	private phase: 'opening' | 'following' | 'ended' = 'opening';
	private seats: (Seat | null)[] = [];

	private constructor(
		private readonly admission: Admission,
		private readonly session: Session,
		private readonly outgoing: Outgoing | null,
		private readonly handlers: ConnectionHandlers<Types>,
	) {}

	public static async open<Types extends GameTypes>(admission: Admission, handlers: ConnectionHandlers<Types>, signal: AbortSignal): Promise<RoomConnection<Types> | 'displaced'> {
		const dials = [dial(admission.readUrl, signal), ...(admission.writeUrl != null ? [dial(admission.writeUrl, signal)] : [])];
		const [session, own = null] = await Promise.all(dials).catch((error: unknown) => {
			for (const opening of dials) opening.then(opened => { opened.close(); }, () => {});
			throw error;
		});
		const connection = new RoomConnection(admission, session, own != null ? new Outgoing(own, admission.connection, handlers) : null, handlers);
		const close = () => { connection.close(); };
		signal.addEventListener('abort', close);
		try {
			signal.throwIfAborted();
			await connection.start();
		} catch (error) {
			connection.close();
			if (await connection.closed === 'displaced') return 'displaced';
			throw error;
		} finally {
			signal.removeEventListener('abort', close);
		}
		return connection;
	}

	public get closed(): Promise<ConnectionEnd> {
		return this.end.promise;
	}

	private assertOpen(): void {
		if (this.phase === 'ended') throw new Error('closed');
	}

	private async start(): Promise<void> {
		const { session, outgoing } = this;
		const name = serverName(this.admission.room);
		for (const { closed } of [session, ...(outgoing != null ? [outgoing] : [])]) void closed.then(() => { this.close(); });
		const { ended } = await session.subscribe(name, TRACKS.state, received => {
			const message = this.reader.read(received);
			if (message != null) this.receive(message);
		});
		void ended.then(() => { this.close(); });
		if (outgoing != null) {
			await session.subscribe(name, TRACKS.echo, ({ payload }) => { outgoing.receiveEchoes(payload); });
			await outgoing.offer();
		}
		this.assertOpen();
		await this.handlers.sync();
		if (outgoing == null) return;
		await Promise.race([outgoing.openInput(), this.closed]);
		this.assertOpen();
		outgoing.begin();
	}

	public follow(): void {
		if (this.phase === 'ended') return;
		this.phase = 'following';
		this.followHands();
	}

	private receive(message: StateMessage<Types>): void {
		if (message.type === 'snapshot' || message.type === 'seats') {
			const end = this.outgoing?.receiveSeats(message.seats, message.type === 'snapshot');
			if (end != null) {
				this.finish(end);
				return;
			}
			this.seats = message.seats;
		}
		this.handlers.state(message);
		this.followHands();
	}

	private followHands(): void {
		if (this.phase !== 'following') return;
		const present = new Map(this.seats.flatMap(seat => seat?.connected && seat.connection != null && seat.url != null && seat.connection !== this.admission.connection ? [[seat.connection, seat.url]] : []));
		for (const [connection, hand] of this.followed) if (!present.has(connection)) hand.close();
		for (const [connection, url] of present) {
			if (this.followed.has(connection)) continue;
			const hand = new FollowedHand(connection, url, value => { this.handlers.hand(connection, value); });
			this.followed.set(connection, hand);
			void hand.follow().catch(() => {}).finally(() => { this.followed.delete(connection); });
		}
	}

	public send(message: InputMessage<Types>): number | null {
		return this.outgoing?.send(message) ?? null;
	}

	private finish(end: ConnectionEnd): void {
		if (this.phase === 'ended') return;
		this.phase = 'ended';
		this.session.close();
		this.outgoing?.close();
		for (const hand of this.followed.values()) hand.close();
		this.end.resolve(end);
	}

	public close(): void {
		this.finish('closed');
	}
}

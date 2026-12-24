/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { randomUUID } from 'node:crypto';
import type { ControlRequest, ControlResponse, NoSuchRoom, SeatedElsewhere } from './control.js';
import type { RelayHost } from './RelayHost.js';
import type { Room } from './Room.js';

type Decision = { type: 'seat'; room: Room } | { type: 'watch'; room: Room } | NoSuchRoom | SeatedElsewhere;
type Reservation = { room: string; surrendering: string[] };

export class Admissions {
	private readonly reservations = new Map<string, Reservation>();

	constructor(
		private readonly host: RelayHost,
		private readonly onError: (error: unknown) => void,
	) {}

	public async create({ user, game, leaveOther }: ControlRequest<'create'>): Promise<ControlResponse<'create'>> {
		if (!await this.linked()) return { type: 'unreachable' };
		const conflict = this.conflict(user, null, leaveOther);
		if (conflict != null) return conflict;
		return await this.host.create(randomUUID(), game, user, room => this.reserve(room, user, leaveOther)) ?? { type: 'unreachable' };
	}

	public async join(request: ControlRequest<'join'>): Promise<ControlResponse<'join'>> {
		if (!await this.linked()) return { type: 'unreachable' };
		if (request.barred) this.release(request.user, request.room);
		const connection = randomUUID();
		const decision = this.decide(request);
		return decision.type === 'seat' ? await this.seat(request, connection) : this.answer(decision, connection);
	}

	public leave({ user, room: id, surrender }: ControlRequest<'leave'>): ControlResponse<'leave'> {
		const room = this.host.get(id);
		if (room == null) return { type: 'noSuchRoom' };
		if (!surrender && room.undecided && room.seatedAs(user) != null) return { type: 'matchStarted' };
		this.vacate(room, user);
		return { type: 'done' };
	}

	private release(user: string, id: string): void {
		const room = this.host.get(id);
		if (room?.waiting && room.seatedAs(user) != null) this.vacate(room, user);
	}

	private vacate(room: Room, user: string): void {
		room.leave(user);
		if (this.reservations.get(user)?.room === room.id) this.reservations.delete(user);
	}

	public async arrive({ user, room: id, connection }: ControlRequest<'arrive'>): Promise<ControlResponse<'arrive'>> {
		const room = this.host.get(id);
		if (room == null) return { type: 'noSuchRoom' };
		switch (room.linkState(user, connection)) {
			case 'current': return { type: await this.host.arrive(id, connection) };
			case 'lost': return { type: 'unreachable' };
			case 'superseded': return { type: 'superseded' };
		}
	}

	private async linked(): Promise<boolean> {
		try {
			await this.host.link.connect();
			return true;
		} catch (error) {
			this.onError(error);
			return false;
		}
	}

	private otherRooms(user: string, id: string | null): Room[] {
		return this.host.rooms.filter(room => room.id !== id && room.seatedAs(user) != null);
	}

	private undecidedRooms(user: string, id: string | null): Room[] {
		return this.otherRooms(user, id).filter(room => room.undecided);
	}

	private conflict(user: string, id: string | null, leaveOther: boolean): SeatedElsewhere | null {
		if (leaveOther) return null;
		const reservation = this.reservations.get(user);
		const surrendering = reservation?.room === id ? reservation.surrendering : [];
		const undecided = this.undecidedRooms(user, id).find(({ matchKey }) => !surrendering.includes(matchKey));
		return undecided != null ? { type: 'seatedElsewhere', room: undecided.id } : null;
	}

	private reserve(room: Room, user: string, leaveOther: boolean): ControlResponse<'create'> {
		const conflict = this.conflict(user, room.id, leaveOther);
		if (conflict != null) return conflict;
		const previous = this.reservations.get(user);
		if (previous != null) this.host.get(previous.room)?.leave(user);
		room.reserve(user);
		this.reservations.set(user, { room: room.id, surrendering: this.undecidedRooms(user, room.id).map(({ matchKey }) => matchKey) });
		return { type: 'created', room: room.id };
	}

	private decide({ user, room: id, seat, leaveOther }: ControlRequest<'join'>): Decision {
		const room = this.host.get(id);
		if (room == null) return { type: 'noSuchRoom' };
		const player = seat ? room.availableSeat(user) : room.seatedAs(user);
		if (player == null) return { type: 'watch', room };
		return this.conflict(user, id, leaveOther) ?? { type: 'seat', room };
	}

	private async seat(request: ControlRequest<'join'>, connection: string): Promise<ControlResponse<'join'>> {
		const relay = await this.host.link.openRelay(connection);
		const decision = this.decide(request);
		if (decision.type !== 'seat') {
			void relay.close().catch(this.onError);
			return this.answer(decision, connection);
		}
		const { room } = decision;
		for (const other of this.otherRooms(request.user, room.id)) other.leave(request.user);
		this.reservations.delete(request.user);
		this.host.admit(room.id, request.user, connection, relay);
		return this.admission(room, connection, relay.writeUrl());
	}

	private answer(decision: Exclude<Decision, { type: 'seat' }>, connection: string): ControlResponse<'join'> {
		return decision.type === 'watch' ? this.admission(decision.room, connection, null) : decision;
	}

	private admission(room: Room, connection: string, writeUrl: string | null): ControlResponse<'join'> {
		return { type: 'admission', admission: { readUrl: this.host.link.readUrl, writeUrl, room: room.id, connection, key: room.sealingKey(connection) } };
	}
}

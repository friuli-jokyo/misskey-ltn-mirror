/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Seat } from 'misskey-games';
import type { Sealer } from './Sealer.js';

export type Link = { connection: string; url: string; connected: boolean; sealer: Sealer };

type Member = Pick<Seat, 'user' | 'color' | 'pattern' | 'device' | 'away' | 'ready'> & { link: Link | null; arrival: number };

export type TakenSeat = { player: number; member: Member };

export const isConnected = ({ link }: Member): boolean => link?.connected === true;

export class Seats {
	private members: (Member | null)[];
	private arrivals = 0;

	constructor(private readonly creator: string, size: number, private readonly colors: number) {
		this.members = Array.from({ length: size }, () => null);
	}

	public get size(): number {
		return this.members.length;
	}

	public get taken(): TakenSeat[] {
		return this.members.flatMap((member, player) => member != null ? [{ player, member }] : []);
	}

	private get connected(): TakenSeat[] {
		return this.taken.filter(({ member }) => isConnected(member));
	}

	public get users(): string[] {
		return this.taken.map(({ member }) => member.user);
	}

	public get connectedUsers(): string[] {
		return this.connected.map(({ member }) => member.user);
	}

	public get owner(): number | null {
		const [first] = this.connected.sort(({ member: a }, { member: b }) =>
			Number(a.away) - Number(b.away) || Number(b.user === this.creator) - Number(a.user === this.creator) || a.arrival - b.arrival);
		return first?.player ?? null;
	}

	public get view(): (Seat | null)[] {
		const { owner } = this;
		return this.members.map((member, player) => {
			if (member == null) return null;
			const { user, color, pattern, device, link, away, ready } = member;
			return { user, color, pattern, device, connection: link?.connection ?? null, url: link?.url ?? null, connected: isConnected(member), away, ready, owner: player === owner };
		});
	}

	public withUser(user: string): TakenSeat | null {
		return this.taken.find(({ member }) => member.user === user) ?? null;
	}

	public withConnection(connection: string): TakenSeat | null {
		return this.taken.find(({ member }) => member.link?.connection === connection) ?? null;
	}

	public get nextSeat(): number | null {
		return [
			this.members.indexOf(null),
			this.members.findIndex(member => member?.link == null),
			this.members.findIndex(member => member?.link?.connected !== true),
		].find(player => player >= 0) ?? null;
	}

	public isColorFree(color: number, player: number): boolean {
		return this.taken.every(other => other.player === player || other.member.color !== color);
	}

	public take(player: number, user: string): TakenSeat {
		const color = Array.from({ length: this.colors }, (_, candidate) => candidate).findIndex(candidate => this.isColorFree(candidate, player));
		const member: Member = { user, color, pattern: 0, device: null, link: null, away: false, ready: false, arrival: this.arrivals++ };
		this.members[player] = member;
		return { player, member };
	}

	public empty(player: number): void {
		this.members[player] = null;
	}

	public resize(size: number): void {
		const outside = this.connected.filter(({ player }) => player >= size);
		this.members = Array.from({ length: size }, (_, player) => this.members[player] ?? null);
		for (const { member } of outside) this.members[this.nextSeat!] = member;
	}

	public clearReady(): void {
		for (const { member } of this.taken) member.ready = false;
	}

	public clearAway(): void {
		for (const { member } of this.taken) member.away = false;
	}
}

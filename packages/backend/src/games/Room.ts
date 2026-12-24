/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { isCommand, isUndecided, isWaiting } from 'misskey-games';
import type { Command, InputMessage, MatchResult, Outcome, Settings, Snapshot, Spectator, StateMessage } from 'misskey-games';
import { Sealer } from './Sealer.js';
import { Seats, isConnected } from './Seats.js';
import type { Game, Match } from './Game.js';
import type { RoomEntry } from './listing.js';
import type { Link, TakenSeat } from './Seats.js';

export type RoomChange = 'listing' | 'left';

export type LinkState = 'current' | 'lost' | 'superseded';

type RoomOutput = {
	send: (message: StateMessage) => void;
	change: (change: RoomChange) => void;
};

export class Room {
	private readonly seats: Seats;
	private match: Match | null = null;
	private readonly results: MatchResult[] = [];
	private readonly answered = new Map<string, number>();
	private readonly invited = new Set<string>();
	private readonly spectators = new Set<{ user: string }>();
	private regulars: Set<string>;
	private open = false;
	private clock: { timer: NodeJS.Timeout; deadline: number } | null = null;

	constructor(
		public readonly id: string,
		public readonly game: Game,
		private readonly creator: string,
		private readonly random: (below: number) => number,
		private readonly output: RoomOutput,
	) {
		this.seats = new Seats(creator, game.sizes[0], game.designs.colors);
		this.regulars = new Set([creator]);
	}

	public get size(): number {
		return this.seats.size;
	}

	private get running(): Match | null {
		return this.match != null && !isWaiting(this.match.stage) ? this.match : null;
	}

	public get waiting(): boolean {
		return this.running == null;
	}

	public get undecided(): boolean {
		return this.match != null && isUndecided(this.match.stage);
	}

	public get matchKey(): string {
		return `${this.id}/${this.results.length}`;
	}

	public get abandoned(): boolean {
		return this.users.length === 0;
	}

	public get users(): string[] {
		return this.seats.users;
	}

	public seatedAs(user: string): number | null {
		return this.seats.withUser(user)?.player ?? null;
	}

	public playerBy(connection: string): number | null {
		return this.seats.withConnection(connection)?.player ?? null;
	}

	public sealingKey(connection: string): string | null {
		return this.seats.withConnection(connection)?.member.link?.sealer.key ?? null;
	}

	public linkState(user: string, connection: string): LinkState {
		const seat = this.seats.withUser(user);
		if (seat == null) return 'superseded';
		const { link } = seat.member;
		if (link == null) return 'lost';
		return link.connection === connection ? 'current' : 'superseded';
	}

	private get admitted(): Set<string> {
		return this.invited.union(this.regulars);
	}

	public availableSeat(user: string): number | null {
		const own = this.seatedAs(user);
		if (own != null || !this.waiting || !(this.open || this.admitted.has(user))) return own;
		return this.seats.nextSeat;
	}

	private get listedUsers(): string[] {
		return this.waiting ? this.seats.connectedUsers : this.users;
	}

	public get entry(): RoomEntry {
		return {
			id: this.id,
			game: this.game.name,
			size: this.size,
			users: this.listedUsers,
			seated: this.users,
			invited: [...this.invited],
			admitted: [...this.admitted],
			started: !this.waiting,
			connected: this.seats.connectedUsers.length > 0,
			open: this.open,
			vacant: this.seats.nextSeat != null,
		};
	}

	public knows(user: string): boolean {
		return this.invited.has(user) || this.seatedAs(user) != null || [...this.spectators].some(spectator => spectator.user === user);
	}

	public invite(inviter: string, user: string): boolean {
		const player = this.seatedAs(inviter);
		if (!this.waiting || player == null || player !== this.seats.owner) return false;
		this.invited.add(user);
		this.sendAudience();
		this.output.change('listing');
		return true;
	}

	public addSpectator(user: string): () => void {
		const spectator = { user };
		this.spectators.add(spectator);
		this.sendAudience();
		return () => {
			if (this.spectators.delete(spectator)) this.sendAudience();
		};
	}

	public admit(user: string, connection: string, url: () => string): number | null {
		const seat = this.occupy(user);
		if (seat == null) return null;
		this.relink(seat, { connection, url: url(), connected: false, sealer: new Sealer() });
		return seat.player;
	}

	public reserve(user: string): void {
		this.occupy(user);
	}

	private occupy(user: string): TakenSeat | null {
		const player = this.availableSeat(user);
		return player != null ? this.seats.withUser(user) ?? this.seats.take(player, user) : null;
	}

	public attach(connection: string): number | null {
		const seat = this.seats.withConnection(connection);
		if (seat?.member.link == null) return null;
		seat.member.link.connected = true;
		this.answered.set(connection, -1);
		this.updatePresence(seat);
		this.sendSnapshot();
		return seat.player;
	}

	public detach(connection: string): void {
		const seat = this.seats.withConnection(connection);
		this.answered.delete(connection);
		if (seat != null) this.relink(seat, null);
	}

	private relink(seat: TakenSeat, link: Link | null): void {
		const { member } = seat;
		const interrupted = isConnected(member);
		member.link = link;
		if (!interrupted) return;
		member.ready = false;
		this.updatePresence(seat);
		this.sendSeats();
		this.advance();
	}

	public leave(user: string): void {
		if (this.abandoned) return;
		const player = this.seatedAs(user);
		if (player != null) this.vacate(player);
		this.output.change('left');
	}

	private vacate(player: number): void {
		this.seats.empty(player);
		if (this.match != null && this.undecided) {
			this.match.surrender(player);
			this.conclude(this.match);
			return;
		}
		this.sendSeats();
		this.advance();
	}

	private configure({ size = this.size, open = this.open }: Settings): void {
		if (!this.waiting || !this.game.sizes.includes(size) || size < this.seats.connectedUsers.length) return;
		const seated = this.users.length;
		if (size !== this.size) {
			this.seats.resize(size);
			this.match = null;
		}
		if (this.open && !open) this.regulars = new Set([this.creator, ...this.users]);
		this.open = open;
		this.restartUnready();
		if (this.users.length < seated) this.output.change('left');
	}

	private unseat({ user, connection }: Extract<Command, { type: 'unseat' }>): void {
		const seat = this.seats.withUser(user);
		if (!this.waiting || seat == null || seat.player === this.seats.owner) return;
		const { link } = seat.member;
		if (connection !== (link?.connection ?? null) || link?.connected === false) return;
		if (link != null) {
			this.invited.delete(user);
			this.regulars.delete(user);
		}
		this.seats.empty(seat.player);
		this.sendSeats();
		this.sendAudience();
		this.output.change('left');
	}

	private proceed(player: number): void {
		const unfinished = this.running?.unfinished(this.seats.view);
		if (unfinished == null) return;
		if (unfinished.includes(player)) return;
		for (const seat of this.seats.taken) if (!seat.member.away && unfinished.includes(seat.player)) this.setAway(seat, true);
		this.sendSeats();
		this.advance();
	}

	private setAway(seat: TakenSeat, away: boolean): void {
		seat.member.away = away;
		this.updatePresence(seat);
	}

	private updatePresence({ player, member }: TakenSeat): void {
		const outcome = this.running?.setPresence(player, { connected: isConnected(member), away: member.away });
		if (outcome == null) return;
		if (outcome.events.length > 0) this.output.send({ type: 'events', events: outcome.events });
		this.settle(outcome);
	}

	public receive(connection: string, index: number, message: InputMessage): void {
		const seat = this.seats.withConnection(connection);
		if (seat == null) return;
		const { player, member } = seat;
		this.answered.set(connection, index);
		const returning = message.type === 'ready' ? this.running?.readiness === 'chosen' : message.type !== 'device';
		if (member.away && returning) {
			this.setAway(seat, false);
			this.sendSeats();
		}
		if (isCommand(message)) {
			this.output.send({ type: 'answer', connection, input: index, player, events: [] });
			this.execute(seat, message);
			return;
		}
		const result = this.running?.input(player, message) ?? { accepted: false as const, reason: 'ended' };
		if (!result.accepted) {
			this.output.send({ type: 'refusal', connection, input: index, player, reason: result.reason });
			return;
		}
		this.output.send({ type: 'answer', connection, input: index, player, events: result.events });
		if (result.events.length > 0 || this.running?.limit == null) this.restartClock();
		this.settle(result);
	}

	private restartClock(): void {
		this.close();
		const limit = this.running?.limit;
		if (limit != null) this.clock = { timer: setTimeout(() => this.expire(), limit), deadline: performance.now() + limit };
	}

	private expire(): void {
		const outcome = this.running?.expire();
		this.restartClock();
		if (outcome == null) return;
		if (outcome.events.length > 0) this.output.send({ type: 'events', events: outcome.events });
		this.settle(outcome);
	}

	public close(): void {
		clearTimeout(this.clock?.timer);
		this.clock = null;
	}

	private execute({ player, member }: TakenSeat, command: Command): void {
		switch (command.type) {
			case 'ready': {
				if (this.running?.readiness === 'ignored') return;
				member.ready = command.ready;
				this.sendSeats();
				this.advance();
				return;
			}
			case 'device': {
				member.device = command.device;
				this.sendSeats();
				return;
			}
			case 'design': {
				if (!this.waiting || !this.seats.isColorFree(command.color, player)) return;
				member.color = command.color;
				member.pattern = command.pattern;
				this.sendSeats();
				return;
			}
			case 'settings': {
				if (player === this.seats.owner) this.configure(command);
				return;
			}
			case 'proceed': {
				if (player === this.seats.owner) this.proceed(player);
				return;
			}
			case 'unseat': {
				if (player === this.seats.owner) this.unseat(command);
				return;
			}
		}
	}

	public snapshot(): Snapshot {
		return {
			type: 'snapshot',
			stage: this.match?.view() ?? { type: 'gathering' },
			seats: this.seats.view,
			answered: Object.fromEntries(this.answered),
			sealed: this.sealed(),
			remaining: this.clock != null ? Math.max(this.clock.deadline - performance.now(), 0) : null,
			open: this.open,
			audience: this.audience(),
			results: this.results,
		};
	}

	private sealed(): Record<string, string> {
		return Object.fromEntries(this.seats.taken.flatMap(({ player, member: { link } }) => {
			const hand = this.running?.hand(player);
			return link != null && hand != null ? [[link.connection, link.sealer.seal(hand)]] : [];
		}));
	}

	public sendSnapshot(): void {
		this.output.send(this.snapshot());
		this.output.change('listing');
	}

	private audience(): Spectator[] {
		const { admitted } = this;
		return [...new Set([...this.spectators].map(({ user }) => user))].map(user => ({ user, admitted: admitted.has(user) }));
	}

	private sendAudience(): void {
		this.output.send({ type: 'audience', audience: this.audience() });
	}

	private sendSeats(): void {
		this.output.send({ type: 'seats', seats: this.seats.view });
		this.output.change('listing');
	}

	private advance(): void {
		const seats = this.seats.view;
		const { running } = this;
		if (running != null) {
			if (running.advance(seats)) this.conclude(running);
			return;
		}
		const entrants = seats.flatMap(seat => seat?.connected && seat.ready ? [seat] : []);
		if (entrants.length < seats.length) return;
		this.match = this.game.start(entrants, this.random);
		this.restartUnready();
	}

	private conclude(match: Match): void {
		if (this.waiting) this.results.push(match.result);
		this.restartUnready();
	}

	private settle({ stageChanged }: Outcome): void {
		if (stageChanged) this.sendSnapshot();
	}

	private restartUnready(): void {
		this.restartClock();
		this.seats.clearReady();
		if (this.waiting) this.seats.clearAway();
		this.sendSnapshot();
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import * as Misskey from 'misskey-js';
import { computed, ref, shallowRef } from 'vue';
import { isUndecided } from 'misskey-games';
import type { Command, GameTypes, InputMessage, Snapshot, StateMessage } from 'misskey-games';
import type { ConnectionEnd } from '@/utility/games/outgoing.js';
import type { GameCanvas } from '@/utility/games/canvas.js';
import { $i } from '@/i.js';
import { prefer } from '@/preferences.js';
import { useStream } from '@/stream.js';
import { DEFAULT_DEVICE_KIND } from '@/utility/device-kind.js';
import { fetchUsersByIds } from '@/utility/fetch-users-by-ids.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { enterRoom, errorCode, retriable } from '@/utility/games/admission.js';
import { RoomConnection } from '@/utility/games/connection.js';
import { ShownTable } from '@/utility/games/shown-table.js';

type StopReason = 'unsupported' | 'missing' | 'refused' | 'displaced';

export type SessionStatus = { type: 'suspended' | 'connecting' | 'retrying' | 'connected' } | { type: 'stopped'; reason: StopReason };

export type RoomState = Pick<Snapshot, 'seats' | 'open' | 'audience' | 'results'>;

export type SeatAccess = 'admitted' | 'uninvited' | 'forbidden' | 'unknown';

async function nextEvent(signal: AbortSignal, add: (listener: () => void) => void, remove: (listener: () => void) => void): Promise<void> {
	if (signal.aborted) return;
	const { promise, resolve } = Promise.withResolvers<void>();
	const listener = () => { resolve(); };
	signal.addEventListener('abort', listener);
	add(listener);
	await promise;
	remove(listener);
	signal.removeEventListener('abort', listener);
}

async function reachable(signal: AbortSignal): Promise<void> {
	if (!window.navigator.onLine) await nextEvent(signal, listener => window.addEventListener('online', listener), listener => window.removeEventListener('online', listener));
	const stream = useStream();
	if (stream.state !== 'connected') await nextEvent(signal, listener => stream.on('_connected_', listener), listener => stream.off('_connected_', listener));
}

export class RoomSession<Types extends GameTypes> {
	private readonly connectionId = ref<string | null>(null);
	private readonly requested = new Set<string>();
	private attempt = new AbortController();
	private connection: RoomConnection<Types> | null = null;
	private audience: Misskey.IChannelConnection<Misskey.Channels['gamesAudience']> | null = null;
	public readonly status = shallowRef<SessionStatus>({ type: 'suspended' });
	public readonly room = shallowRef<RoomState | null>(null);
	public readonly users = shallowRef<ReadonlyMap<string, Misskey.entities.UserLite>>(new Map());
	public readonly awaiting = ref(false);
	public readonly surrenderable = ref(false);
	private readonly player = computed(() => {
		const player = this.room.value?.seats.findIndex(seat => seat?.connection === this.connectionId.value) ?? -1;
		return player >= 0 ? player : null;
	});
	public readonly own = computed(() => this.player.value != null ? this.room.value?.seats[this.player.value] ?? null : null);
	public readonly seatAccess = computed<SeatAccess>(() => {
		if (!$i?.policies.canPlayGames) return 'forbidden';
		const viewer = this.room.value?.audience.find(({ user }) => user === $i?.id);
		if (this.room.value?.open || viewer?.admitted) return 'admitted';
		return viewer != null ? 'uninvited' : 'unknown';
	});
	public readonly table: ShownTable<Types>;

	constructor(
		private readonly roomId: string,
		private readonly canvas: () => GameCanvas<Types> | null,
	) {
		this.table = new ShownTable(canvas, message => this.send(message));
	}

	public resume(): void {
		if (this.status.value.type !== 'suspended') return;
		this.status.value = { type: 'connecting' };
		void this.connect(false);
	}

	public suspend(): void {
		this.status.value = { type: 'suspended' };
		this.attempt.abort();
		this.disconnect();
	}

	public focus(): void {
		const status = this.status.value;
		if (status.type === 'stopped' && (status.reason === 'refused' || status.reason === 'displaced')) void this.connect(false);
	}

	public takeSeat(): void {
		void this.connect(true);
	}

	public async spectate(): Promise<void> {
		if (await this.vacate(false)) void this.connect(false);
	}

	public leave(): Promise<boolean> {
		return this.vacate(false);
	}

	public surrender(): Promise<boolean> {
		return this.vacate(true);
	}

	public send(message: InputMessage<Types>): number | null {
		return this.connection?.send(message) ?? null;
	}

	public execute(command: Command): void {
		if (command.type === 'ready') this.canvas()?.wakeSpeaker();
		this.send(command);
	}

	public sendDevice(): void {
		this.send({ type: 'device', device: prefer.r.overridedDeviceKind.value ?? DEFAULT_DEVICE_KIND });
	}

	private async vacate(surrender: boolean): Promise<boolean> {
		this.attempt.abort();
		try {
			await misskeyApi('games/leave', { roomId: this.roomId, surrender });
		} catch (error) {
			if (errorCode(error) === 'NO_SUCH_ROOM') return true;
			void this.connect(false);
			if (errorCode(error) === 'MATCH_STARTED') return false;
			throw error;
		}
		return true;
	}

	private disconnect(): void {
		this.connection?.close();
		this.connection = null;
		this.audience?.dispose();
		this.audience = null;
	}

	private stop(reason: StopReason): void {
		this.status.value = { type: 'stopped', reason };
	}

	private async connect(seat: boolean): Promise<void> {
		if (this.status.value.type === 'suspended') return;
		this.attempt.abort();
		this.attempt = new AbortController();
		const { signal } = this.attempt;
		this.disconnect();
		this.status.value = { type: 'connecting' };
		this.surrenderable.value = false;
		this.awaiting.value = false;
		const canvas = this.canvas();
		const supported = 'WebTransport' in window && await canvas?.prepare();
		if (signal.aborted) return;
		if (!supported) {
			this.stop('unsupported');
			return;
		}
		void canvas?.failed.then(() => { if (!signal.aborted) void this.connect(false); });
		await this.persist(() => this.enter(seat, signal), signal);
	}

	private async persist(action: () => Promise<unknown>, signal: AbortSignal): Promise<boolean> {
		do {
			try {
				await action();
				return true;
			} catch (error) {
				if (signal.aborted) return false;
				const code = errorCode(error);
				if (typeof code === 'string' && !retriable(error)) {
					this.stop(code === 'NO_SUCH_ROOM' ? 'missing' : 'refused');
					return false;
				}
				this.status.value = { type: 'retrying' };
			}
			await reachable(signal);
		} while (!signal.aborted);
		return false;
	}

	private async decline(seat: boolean, signal: AbortSignal): Promise<void> {
		if (this.attempt.signal !== signal) return;
		const declined = seat || await this.persist(() => misskeyApi('games/leave', { roomId: this.roomId, surrender: false }), signal);
		if (declined && !signal.aborted) void this.connect(false);
	}

	private async enter(seat: boolean, signal: AbortSignal): Promise<void> {
		const { roomId } = this;
		const admission = await enterRoom({ roomId, seat }, signal);
		if (admission === 'declined') {
			await this.decline(seat, signal);
			return;
		}
		if (signal.aborted) return;
		const spectating = admission.writeUrl == null;
		this.connectionId.value = admission.connection;
		this.table.expire(admission.key);
		const opened = await RoomConnection.open<Types>(admission, {
			state: message => { if (!signal.aborted) this.receive(message, admission.connection); },
			hand: (from, hand) => { this.table.receiveHand(from, hand); },
			gauge: gauge => { if (this.player.value != null) this.table.receiveGauge(this.player.value, gauge); },
			sample: () => this.table.hand,
			sync: () => misskeyApi('games/refresh', { roomId, ...(spectating ? {} : { connection: admission.connection }) }),
		}, signal);
		if (signal.aborted) {
			if (opened !== 'displaced') opened.close();
			return;
		}
		if (opened === 'displaced') {
			this.stop('displaced');
			return;
		}
		this.connection = opened;
		opened.follow();
		this.sendDevice();
		if (spectating) this.audience = useStream().useChannel('gamesAudience', { roomId });
		this.status.value = { type: 'connected' };
		void opened.closed.then(end => { if (!signal.aborted) this.recover(end, spectating); });
	}

	private recover(end: ConnectionEnd, spectating: boolean): void {
		if (end === 'displaced' || spectating && this.room.value?.seats.some(seat => seat?.user === $i?.id && seat?.connected)) this.stop('displaced');
		else void this.connect(false);
	}

	private receive(message: StateMessage<Types>, connection: string): void {
		if (message.type === 'audience' || message.type === 'snapshot') this.loadUsers(message.audience.map(({ user }) => user));
		const known = message.type === 'snapshot' ? message : this.room.value;
		if (known == null) return;
		if (message.type === 'audience') {
			this.room.value = { ...known, audience: message.audience };
			return;
		}
		if (message.type === 'snapshot' || message.type === 'seats') {
			const users = message.seats.flatMap(seat => seat?.user ?? []);
			if (users.length === 0) {
				void this.connect(false);
				return;
			}
			this.loadUsers(users);
			const { open, audience, results } = known;
			this.room.value = { seats: message.seats, open, audience, results };
			this.loadUsers(results.flatMap(({ players }) => players.map(({ user }) => user)));
		}
		if (message.type === 'snapshot') this.surrenderable.value = this.own.value != null && isUndecided(message.stage);
		this.table.receive(message, connection, this.player.value);
		this.awaiting.value = this.table.awaiting;
	}

	private loadUsers(ids: string[]): void {
		const missing = ids.filter(user => !this.requested.has(user));
		if (missing.length === 0) return;
		for (const user of missing) this.requested.add(user);
		fetchUsersByIds(missing).then(found => {
			this.users.value = new Map([...this.users.value, ...found.map(user => [user.id, user] as const)]);
			for (const user of found) this.canvas()?.loadAvatar(user).catch(() => {});
		}, () => {
			for (const user of missing) this.requested.delete(user);
		});
	}
}

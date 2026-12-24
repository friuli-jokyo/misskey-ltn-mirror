/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { SEALING, isCommand } from 'misskey-games';
import { DaifugoMatch, LIMIT, cardId, legalPlays, mayPlay, weakest } from 'misskey-games/daifugo/index.js';
import { opponentPlay } from './opponent.js';
import type { Outcome, Seat } from 'misskey-games';
import type { Card, Event, InputMessage, MatchInput, StateMessage } from 'misskey-games/daifugo/index.js';

export const OWN = { player: 0, connection: 'own' } as const;
export const OPPONENTS = [{ player: 1, connection: 'left' }, { player: 2, connection: 'right' }] as const;

export type Turn = { player: number; input: MatchInput };

const spade = (rank: number): Card => cardId(0, rank);
const heart = (rank: number): Card => cardId(1, rank);
const diamond = (rank: number): Card => cardId(2, rank);
const club = (rank: number): Card => cardId(3, rank);

const HANDS = [
	[diamond(4), spade(6), heart(6), club(9), diamond(11), spade(12), heart(13), club(13)],
	[heart(5), heart(7), club(7), club(8), diamond(10), spade(11), spade(13), heart(1)],
	[diamond(5), spade(9), heart(9), heart(10), club(12), diamond(13), spade(1), club(2)],
];

export const PLAYERS = HANDS.length;

const random = (below: number): number => Math.floor(Math.random() * below);
const writeBytes = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));

export class LocalMatch {
	public readonly size = PLAYERS;
	public readonly key: string;
	private readonly secret: Promise<CryptoKey>;
	private readonly seats: Seat[];
	private readonly match: DaifugoMatch;
	private inputs = 0;
	private replies = 0;
	private timer: number | null = null;
	private sending: Promise<void> = Promise.resolve();
	public cut = false;
	public turn: Turn | null = null;

	constructor(user: string, private readonly output: (message: StateMessage) => void) {
		const bytes = crypto.getRandomValues(new Uint8Array(SEALING.keyBytes));
		this.key = writeBytes(bytes);
		this.secret = crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt']);
		this.seats = [{ user, connection: OWN.connection }, ...OPPONENTS.map(({ connection }) => ({ user: '', connection }))].map((seat, color) => ({ ...seat, color, pattern: 0, device: null, url: null, connected: true, away: false, ready: false, owner: false }));
		this.match = new DaifugoMatch(this.seats, random, HANDS);
	}

	public get hand(): Card[] {
		return this.match.hand(OWN.player);
	}

	public get playable(): boolean {
		const { stage } = this;
		return stage.type === 'playing' && mayPlay(OWN.player, stage.game.field) && legalPlays(this.hand, stage.game).length > 0;
	}

	public get stage(): ReturnType<DaifugoMatch['view']> {
		return this.match.view();
	}

	private emit(message: StateMessage | Promise<StateMessage>): void {
		this.sending = this.sending.then(async () => this.output(await message));
	}

	private async seal(hand: Card[]): Promise<string> {
		const iv = crypto.getRandomValues(new Uint8Array(SEALING.nonceBytes));
		const content = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await this.secret, new TextEncoder().encode(JSON.stringify(hand)));
		return writeBytes(new Uint8Array([...iv, ...new Uint8Array(content)]));
	}

	public sendSnapshot(): void {
		const { stage, seats } = this;
		const remaining = stage.type === 'exchanging' ? LIMIT : null;
		const answered = { [OWN.connection]: this.inputs - 1 };
		this.emit(this.seal(this.hand).then(sealed => ({
			type: 'snapshot',
			stage,
			seats,
			answered,
			sealed: { [OWN.connection]: sealed },
			remaining,
			open: false,
			audience: [],
			results: [],
		})));
	}

	public close(): void {
		if (this.timer != null) window.clearTimeout(this.timer);
		this.timer = null;
	}

	public send(message: InputMessage): number {
		const input = this.inputs++;
		queueMicrotask(() => this.answer(input, message));
		return input;
	}

	public reply(): void {
		const { turn } = this;
		if (turn == null) return;
		const { connection } = OPPONENTS.find(({ player }) => player === turn.player)!;
		this.accept(turn.player, connection, this.replies++, turn.input);
	}

	private answer(input: number, message: InputMessage): void {
		if (!isCommand(message)) {
			this.accept(OWN.player, OWN.connection, input, message);
			return;
		}
		if (message.type !== 'ready') return;
		this.emit({ type: 'answer', ...OWN, input, events: [] });
		if (this.match.advance(this.seats.map(seat => ({ ...seat, ready: true })))) this.follow({ events: [], stageChanged: true });
	}

	private accept(player: number, connection: string, input: number, message: MatchInput): void {
		const result = this.match.input(player, message);
		if (!result.accepted) {
			this.emit({ type: 'refusal', connection, input, player, reason: result.reason });
			return;
		}
		this.emit({ type: 'answer', connection, input, player, events: result.events });
		this.follow(result);
	}

	private follow({ events, stageChanged }: Outcome<Event>): void {
		this.cut = !stageChanged && events.some(({ type }) => type === 'played') && events.some(({ type }) => type === 'opened');
		this.restart();
		if (stageChanged) this.sendSnapshot();
	}

	private restart(): void {
		this.close();
		this.turn = this.chooseTurn();
		const { limit } = this.match;
		if (limit != null) this.timer = window.setTimeout(() => this.expire(), limit);
	}

	private expire(): void {
		const outcome = this.match.expire();
		if (outcome.events.length > 0) this.emit({ type: 'events', events: outcome.events });
		this.follow(outcome);
	}

	private chooseTurn(): Turn | null {
		const { stage } = this;
		if (stage.type === 'exchanging') {
			const trade = stage.game.pending.find(({ winner }) => winner !== OWN.player);
			return trade != null ? { player: trade.winner, input: { type: 'give', cards: weakest(this.match.hand(trade.winner), trade.count) } } : null;
		}
		if (stage.type !== 'playing' || this.playable) return null;
		const { game: view } = stage;
		const last = view.field.type === 'open' ? OWN.player : view.field.by;
		const players = this.seats.map((_, index) => (last + index) % this.size).filter(player => player !== OWN.player);
		for (const player of players) {
			const play = opponentPlay(this.match.hand(player), player, view);
			if (play != null) return { player, input: { type: 'play', ...play, onto: view.turn } };
		}
		return null;
	}
}

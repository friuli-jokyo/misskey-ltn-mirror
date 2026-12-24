/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { isCommand } from 'misskey-games';
import { Game, cardId, endRound, nertsSize, sortedDeck, tallyRound, viewStage } from 'misskey-games/nerts/index.js';
import type { Seat } from 'misskey-games';
import type { Card, Deal, Event, Input, InputMessage, RunningStage, StateMessage } from 'misskey-games/nerts/index.js';

export const OWN = { player: 0, connection: 'own' } as const;
export const OPPONENT = { player: 1, connection: 'other' } as const;

type Face = { suit: number; rank: number };

const spade = (rank: number): Face => ({ suit: 0, rank });
const heart = (rank: number): Face => ({ suit: 1, rank });
const diamond = (rank: number): Face => ({ suit: 2, rank });
const club = (rank: number): Face => ({ suit: 3, rank });

function arrangedDeck(owner: number, first: Face[], last: Face[]): Card[] {
	const [top, bottom] = [first, last].map(faces => faces.map(({ suit, rank }) => cardId(owner, suit, rank)));
	return [...top, ...sortedDeck(owner).filter(card => !top.includes(card) && !bottom.includes(card)), ...bottom];
}

const DEALS: Deal[] = [
	{
		deck: arrangedDeck(OWN.player, [diamond(6), heart(8), spade(3), spade(1), club(9), heart(13), diamond(13), club(5)], [spade(7), heart(12), diamond(8)]),
		nerts: 4,
		total: 0,
	},
	{
		deck: arrangedDeck(OPPONENT.player, [spade(13), heart(13), diamond(13), club(13), spade(12), heart(12), diamond(12), diamond(11), club(12), spade(2), heart(11), club(11), spade(11), diamond(10)], []),
		nerts: nertsSize(0),
		total: 0,
	},
];

export class LocalMatch {
	public readonly size = DEALS.length;
	private readonly seats: Seat[];
	private running: RunningStage<Game> = { type: 'playing', round: 1, game: new Game(DEALS) };
	private readonly sent = { inputs: 0, replies: 0 };

	constructor(user: string, private readonly output: (message: StateMessage) => void) {
		this.seats = [{ user, connection: OWN.connection }, { user: '', connection: OPPONENT.connection }].map((seat, color) => ({ ...seat, color, pattern: 0, device: null, url: null, connected: true, away: false, ready: false, owner: false }));
	}

	public get stage(): RunningStage {
		return viewStage(this.running);
	}

	public get replies(): number {
		return this.sent.replies;
	}

	public sendSnapshot(): void {
		this.output({
			type: 'snapshot',
			stage: this.stage,
			seats: this.seats,
			answered: { [OWN.connection]: this.sent.inputs - 1 },
			sealed: {},
			remaining: null,
			open: false,
			audience: [],
			results: [],
		});
	}

	public send(message: InputMessage): number {
		const input = this.sent.inputs++;
		queueMicrotask(() => this.answer(input, message));
		return input;
	}

	public reply(message: Input): void {
		const result = this.running.game.input(OPPONENT.player, message);
		if (!result.accepted) return;
		this.settle(result.events);
		this.output({ type: 'answer', ...OPPONENT, input: this.sent.replies++, events: result.events });
	}

	private answer(input: number, message: InputMessage): void {
		if (isCommand(message)) {
			if (message.type !== 'ready') return;
			this.output({ type: 'answer', ...OWN, input, events: [] });
			if (this.running.type !== 'arranging') return;
			this.running = tallyRound(this.running);
			this.sendSnapshot();
			return;
		}
		const result = this.running.game.input(OWN.player, message);
		if (!result.accepted) {
			this.output({ type: 'refusal', ...OWN, input, reason: result.reason });
			return;
		}
		this.settle(result.events);
		this.output({ type: 'answer', ...OWN, input, events: result.events });
		if (message.type === 'stuck') this.reply(message);
	}

	private settle(events: Event[]): void {
		if (this.running.type === 'playing' && events.some(event => event.type === 'ended')) this.running = endRound(this.running, this.running.game.totals);
	}
}

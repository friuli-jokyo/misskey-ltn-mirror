/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { leaders } from '../stage.js';
import { Exchange, weakest } from './exchange.js';
import { Game, LIMIT, isTimed, shuffledHands } from './game.js';
import { matchWinners, roundPoints } from './stage.js';
import type { MatchResult } from '../protocol.js';
import type { GatheringStage, MatchSeat, Outcome, Readiness } from '../stage.js';
import type { Card, Event, Rejection } from './game.js';
import type { MatchInput } from './protocol.js';
import type { MatchStage } from './stage.js';

type Step =
	| { type: 'exchanging'; exchange: Exchange }
	| { type: 'playing'; game: Game }
	| { type: 'ranked'; game: Game; winners: number[] | null }
	| { type: 'finished'; game: Game; winners: number[] };

const isPresent = (seat: MatchSeat | null): seat is MatchSeat => seat != null && seat.connected && !seat.away;

export class DaifugoMatch {
	private round = 1;
	private order: number[] | null = null;
	private totals: number[];
	private step: Step;
	private readonly entrants: string[];

	constructor(seats: MatchSeat[], private readonly random: (below: number) => number, hands = shuffledHands(seats.length, random)) {
		this.entrants = seats.map(({ user }) => user);
		this.totals = seats.map(() => 0);
		this.step = { type: 'playing', game: new Game(hands) };
	}

	private get hands(): Card[][] {
		return this.entrants.map((_, player) => this.hand(player));
	}

	public get stage(): Exclude<MatchStage, GatheringStage> {
		return this.view();
	}

	public get result(): MatchResult {
		return { players: this.entrants.map((user, player) => ({ user, total: this.totals[player] })), winners: 'winners' in this.step ? this.step.winners ?? [] : [] };
	}

	public get readiness(): Readiness {
		switch (this.step.type) {
			case 'exchanging':
			case 'playing': return 'ignored';
			case 'ranked': return 'automatic';
			case 'finished': return 'chosen';
		}
	}

	public get limit(): number | null {
		return this.step.type === 'exchanging' || this.step.type === 'playing' && isTimed(this.step.game.view()) ? LIMIT : null;
	}

	public view(): Exclude<MatchStage, GatheringStage> {
		const { step, round, order } = this;
		const shown = { round, order, totals: [...this.totals] };
		switch (step.type) {
			case 'exchanging': return { ...shown, type: step.type, game: { hands: this.hands.map(({ length }) => length), pending: step.exchange.pending } };
			case 'playing': return { ...shown, type: step.type, game: step.game.view() };
			case 'ranked': return { ...shown, type: step.type, game: step.game.view(), winners: step.winners };
			case 'finished': return { ...shown, type: step.type, game: step.game.view(), winners: step.winners };
		}
	}

	public hand(player: number): Card[] {
		return this.step.type === 'exchanging' ? this.step.exchange.hand(player) : this.step.game.hand(player);
	}

	public setPresence(): Outcome<Event> {
		return { events: [], stageChanged: false };
	}

	public input(player: number, input: MatchInput): { accepted: true } & Outcome<Event> | { accepted: false; reason: Rejection } {
		const { step } = this;
		if (input.type === 'give') {
			if (step.type !== 'exchanging' || !step.exchange.give(player, input.cards)) return { accepted: false, reason: 'illegal' };
			this.playExchanged(step.exchange);
			return { accepted: true, events: [], stageChanged: true };
		}
		if (step.type !== 'playing') return { accepted: false, reason: 'ended' };
		const result = step.game.input(player, input);
		return result.accepted ? { accepted: true, ...this.settle(step.game, result.events) } : result;
	}

	public expire(): Outcome<Event> {
		const { step } = this;
		switch (step.type) {
			case 'exchanging': {
				step.exchange.expire();
				this.playExchanged(step.exchange);
				return { events: [], stageChanged: true };
			}
			case 'playing': return this.settle(step.game, step.game.expire());
			case 'ranked':
			case 'finished': return { events: [], stageChanged: false };
		}
	}

	public unfinished(seats: (MatchSeat | null)[]): number[] {
		switch (this.step.type) {
			case 'exchanging': return this.step.exchange.pending.map(({ winner }) => winner);
			case 'ranked': return seats.flatMap((seat, player) => seat?.ready === true ? [] : [player]);
			case 'playing':
			case 'finished': return [];
		}
	}

	public advance(seats: (MatchSeat | null)[]): boolean {
		const { step } = this;
		if (!seats.some(isPresent)) return false;
		switch (step.type) {
			case 'playing':
			case 'finished': return false;
			case 'exchanging': return this.passOver(step.exchange, seats);
			case 'ranked': {
				if (seats.some(seat => isPresent(seat) && !seat.ready)) return false;
				if (step.winners != null) {
					this.step = { type: 'finished', game: step.game, winners: step.winners };
					return true;
				}
				const exchange = new Exchange(shuffledHands(this.entrants.length, this.random), step.game.view().order ?? []);
				this.round++;
				this.step = { type: 'exchanging', exchange };
				this.passOver(exchange, seats);
				return true;
			}
		}
	}

	public surrender(player: number): void {
		const { step } = this;
		if (step.type === 'finished') return;
		const game = step.type === 'exchanging' ? new Game(this.hands) : step.game;
		this.step = { type: 'finished', game, winners: leaders(this.totals, [...this.totals.keys()].filter(other => other !== player)) };
	}

	private passOver(exchange: Exchange, seats: (MatchSeat | null)[]): boolean {
		const absent = exchange.pending.filter(({ winner }) => seats[winner]?.away === true);
		for (const { winner, count } of absent) exchange.give(winner, weakest(exchange.hand(winner), count));
		this.playExchanged(exchange);
		return absent.length > 0;
	}

	private playExchanged(exchange: Exchange): void {
		if (exchange.pending.length === 0) this.step = { type: 'playing', game: new Game(this.hands, this.order?.[0]) };
	}

	private settle(game: Game, events: Event[]): Outcome<Event> {
		const { order } = game.view();
		if (order == null) return { events, stageChanged: false };
		const points = roundPoints(order);
		this.order = order;
		this.totals = this.totals.map((total, player) => total + points[player]);
		this.step = { type: 'ranked', game, winners: matchWinners(this.totals) };
		return { events, stageChanged: true };
	}
}

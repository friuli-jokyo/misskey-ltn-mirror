/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { leaders } from '../stage.js';

export type Card = number;

export type Input =
	| { type: 'turn' }
	| { type: 'center'; card: Card; pile: number; onto: Card | null }
	| { type: 'column'; card: Card; column: number; onto: Card | null }
	| { type: 'stuck'; declared: boolean }
	| { type: 'nerts' };

type Place = { type: 'nerts' } | { type: 'waste' } | { type: 'column'; column: number };

export type Event =
	| { type: 'turned'; player: number; cards: Card[] }
	| { type: 'recycled'; player: number }
	| { type: 'moved'; player: number; from: Place; to: { type: 'center'; pile: number } | { type: 'column'; column: number }; cards: Card[]; revealed: Card | null }
	| { type: 'stuck'; player: number; declared: boolean }
	| { type: 'shuffled'; idle: number }
	| { type: 'connected'; player: number; connected: boolean }
	| { type: 'ended'; by: number | null; points: number[] };

export type Rejection = 'ended' | 'stale' | 'illegal';

export type Result = { accepted: true; events: Event[] } | { accepted: false; reason: Rejection };

type PlayerView = {
	nerts: number;
	top: Card | null;
	columns: Card[][];
	stock: number;
	waste: Card[];
	stuck: boolean;
	connected: boolean;
	total: number;
};

export type View = {
	players: PlayerView[];
	center: Card[][];
	idle: number;
	ended: boolean;
};

export type Presence = 'present' | 'away' | 'disconnected';

export type Deal = { deck: Card[]; nerts: number; total: number };

type Player = {
	nerts: Card[];
	columns: Card[][];
	stock: Card[];
	waste: Card[];
	stuck: boolean;
	presence: Presence;
	total: number;
};

export const SIZES = [2, 4, 6] as const;
const SUITS = 4;
export const RANKS = 13;
export const DECK = SUITS * RANKS;
export const PILES = 4;
export const COLUMNS = 4;
export const TURN = 3;
export const PENALTY = 2;
const GOAL = 100;
const NERTS = 10;
const STEP = 25;
export const IDLE_LIMIT = 3;

export const cardId = (owner: number, suit: number, rank: number): Card => owner * DECK + suit * RANKS + rank - 1;
export const cardOwner = (card: Card): number => Math.floor(card / DECK);
export const cardSuit = (card: Card): number => Math.floor(card % DECK / RANKS);
export const cardRank = (card: Card): number => card % RANKS + 1;
const isRed = (card: Card): boolean => cardSuit(card) === 1 || cardSuit(card) === 2;

export function fitsCenter(card: Card, top: Card | null): boolean {
	if (top == null) return cardRank(card) === 1;
	return cardSuit(card) === cardSuit(top) && cardRank(card) === cardRank(top) + 1;
}

export function fitsColumn(card: Card, top: Card | null): boolean {
	return top == null || isRed(card) !== isRed(top) && cardRank(card) === cardRank(top) - 1;
}

export function nertsSize(total: number): number {
	return Math.max(1, NERTS + Math.trunc(total / STEP));
}

export const sortedDeck = (owner: number): Card[] => Array.from({ length: DECK }, (_, i) => cardId(owner, 0, 1) + i);

function shuffledDeck(owner: number, random: (below: number) => number): Card[] {
	const deck = sortedDeck(owner);
	for (let i = deck.length - 1; i > 0; i--) {
		const j = random(i + 1);
		[deck[i], deck[j]] = [deck[j], deck[i]];
	}
	return deck;
}

export function shuffledDeals(totals: number[], random: (below: number) => number): Deal[] {
	return totals.map((total, player) => ({ deck: shuffledDeck(player, random), nerts: nertsSize(total), total }));
}

export const roundPoints = (river: number, nerts: number): number => river - PENALTY * nerts;

export function reshuffle<T>(stock: T[], waste: T[]): T[] {
	const cards = [...waste.toReversed(), ...stock];
	return [...cards.slice(-1), ...cards.slice(0, -1)];
}

export function awaitedPlayers(seats: ({ connected: boolean; away: boolean; done: boolean } | null)[], decided: boolean): number[] {
	const alone = !decided && seats.filter(seat => seat?.connected && !seat.away).length === 1;
	return seats.flatMap((seat, player) => seat != null && !seat.away && (seat.connected ? !seat.done : alone) ? [player] : []);
}

const last = (cards: Card[]): Card | null => cards.at(-1) ?? null;

export class Game {
	private readonly players: Player[];
	private readonly center: Card[][];
	private idle = 0;
	private ended = false;

	constructor(deals: Deal[]) {
		if (!SIZES.some(size => size === deals.length)) throw new RangeError('players');
		this.center = Array.from({ length: deals.length * PILES }, () => []);
		this.players = deals.map(({ deck, nerts, total }) => ({
			nerts: deck.slice(0, nerts),
			columns: Array.from({ length: COLUMNS }, (_, column) => deck.slice(nerts + column, nerts + column + 1)),
			stock: deck.slice(nerts + COLUMNS),
			waste: [],
			stuck: false,
			presence: 'present',
			total,
		}));
	}

	public get totals(): number[] {
		return this.players.map(({ total }) => total);
	}

	public view(): View {
		return {
			players: this.players.map(({ nerts, columns, stock, waste, stuck, presence, total }) => ({
				stuck,
				connected: presence === 'present',
				total,
				nerts: nerts.length,
				top: last(nerts),
				columns: columns.map(cards => [...cards]),
				stock: stock.length,
				waste: [...waste],
			})),
			center: this.center.map(cards => [...cards]),
			idle: this.idle,
			ended: this.ended,
		};
	}

	public input(player: number, input: Input): Result {
		if (this.ended && input.type !== 'column') return { accepted: false, reason: 'ended' };
		switch (input.type) {
			case 'turn': return this.turn(player);
			case 'center': return this.toCenter(player, input.card, input.pile, input.onto);
			case 'column': return this.toColumn(player, input.card, input.column, input.onto);
			case 'stuck': return this.declareStuck(player, input.declared);
			case 'nerts': {
				if (this.players[player].nerts.length > 0) return { accepted: false, reason: 'illegal' };
				return { accepted: true, events: [this.end(player)] };
			}
		}
	}

	public setPresence(player: number, presence: Presence): Event[] {
		const self = this.players[player];
		const connected = presence === 'present';
		const changed = connected !== (self.presence === 'present');
		self.presence = presence;
		if (!changed) return this.settleStuck();
		self.stuck = false;
		return [{ type: 'connected', player, connected }, ...this.settleStuck()];
	}

	private turn(player: number): Result {
		const self = this.players[player];
		if (self.stock.length > 0) {
			const cards = self.stock.splice(-TURN).reverse();
			self.waste.push(...cards);
			return { accepted: true, events: [{ type: 'turned', player, cards }] };
		}
		if (self.waste.length === 0) return { accepted: false, reason: 'illegal' };
		self.stock = self.waste.reverse();
		self.waste = [];
		return { accepted: true, events: [{ type: 'recycled', player }] };
	}

	private find(player: number, card: Card): { from: Place; cards: Card[]; count: number } | null {
		const self = this.players[player];
		if (last(self.nerts) === card) return { from: { type: 'nerts' }, cards: self.nerts, count: 1 };
		if (last(self.waste) === card) return { from: { type: 'waste' }, cards: self.waste, count: 1 };
		for (const [column, cards] of self.columns.entries()) {
			const index = cards.indexOf(card);
			if (index >= 0) return { from: { type: 'column', column }, cards, count: cards.length - index };
		}
		return null;
	}

	private toCenter(player: number, card: Card, pile: number, onto: Card | null): Result {
		const target = this.center.at(pile);
		if (target == null || pile < 0) return { accepted: false, reason: 'illegal' };
		const source = this.find(player, card);
		if (source == null || source.count !== 1 || last(target) !== onto) return { accepted: false, reason: 'stale' };
		if (!fitsCenter(card, onto)) return { accepted: false, reason: 'illegal' };
		return this.move(player, source, target, { type: 'center', pile });
	}

	private toColumn(player: number, card: Card, column: number, onto: Card | null): Result {
		const target = this.players[player].columns.at(column);
		if (target == null || column < 0) return { accepted: false, reason: 'illegal' };
		const source = this.find(player, card);
		if (source == null || last(target) !== onto) return { accepted: false, reason: 'stale' };
		if (source.cards === target || !fitsColumn(card, onto)) return { accepted: false, reason: 'illegal' };
		return this.move(player, source, target, { type: 'column', column });
	}

	private move(player: number, source: { from: Place; cards: Card[]; count: number }, target: Card[], to: { type: 'center'; pile: number } | { type: 'column'; column: number }): Result {
		const cards = source.cards.splice(-source.count);
		target.push(...cards);
		this.idle = 0;
		for (const other of this.players) other.stuck = false;
		return { accepted: true, events: [{ type: 'moved', player, from: source.from, to, cards, revealed: source.from.type === 'nerts' ? last(source.cards) : null }] };
	}

	private declareStuck(player: number, declared: boolean): Result {
		const self = this.players[player];
		if (self.stuck === declared) return { accepted: true, events: [] };
		self.stuck = declared;
		return { accepted: true, events: [{ type: 'stuck', player, declared }, ...this.settleStuck()] };
	}

	private settleStuck(): Event[] {
		if (this.ended || this.players.every(({ presence }) => presence !== 'present')) return [];
		if (awaitedPlayers(this.players.map(({ presence, stuck }) => ({ connected: presence === 'present', away: presence === 'away', done: stuck })), false).length > 0) return [];
		this.idle++;
		for (const other of this.players) {
			other.stuck = false;
			other.stock = reshuffle(other.stock, other.waste);
			other.waste = [];
		}
		const shuffled: Event = { type: 'shuffled', idle: this.idle };
		return this.idle < IDLE_LIMIT ? [shuffled] : [shuffled, this.end(null)];
	}

	private end(by: number | null): Event {
		this.ended = true;
		const river = this.center.flat();
		const points = this.players.map(({ nerts }, player) => roundPoints(river.filter(card => cardOwner(card) === player).length, nerts.length));
		for (const [player, self] of this.players.entries()) self.total += points[player];
		return { type: 'ended', by, points };
	}
}

export function advance(view: View, event: Event): void {
	switch (event.type) {
		case 'turned': {
			const self = view.players[event.player];
			self.stock -= event.cards.length;
			self.waste.push(...event.cards);
			break;
		}
		case 'recycled': {
			const self = view.players[event.player];
			self.stock = self.waste.length;
			self.waste = [];
			break;
		}
		case 'moved': {
			const self = view.players[event.player];
			if (event.from.type === 'nerts') {
				self.nerts--;
				self.top = event.revealed;
			} else {
				(event.from.type === 'waste' ? self.waste : self.columns[event.from.column]).splice(-event.cards.length);
			}
			(event.to.type === 'center' ? view.center[event.to.pile] : self.columns[event.to.column]).push(...event.cards);
			view.idle = 0;
			for (const other of view.players) other.stuck = false;
			break;
		}
		case 'stuck': {
			view.players[event.player].stuck = event.declared;
			break;
		}
		case 'shuffled': {
			for (const other of view.players) {
				other.stuck = false;
				other.stock += other.waste.length;
				other.waste = [];
			}
			view.idle = event.idle;
			break;
		}
		case 'connected': {
			view.players[event.player].connected = event.connected;
			view.players[event.player].stuck = false;
			break;
		}
		case 'ended': {
			for (const [player, self] of view.players.entries()) self.total += event.points[player];
			view.ended = true;
			break;
		}
	}
}

export function matchWinners(totals: number[]): number[] | null {
	const ahead = leaders(totals);
	return ahead.length === 1 && totals[ahead[0]] >= GOAL ? ahead : null;
}

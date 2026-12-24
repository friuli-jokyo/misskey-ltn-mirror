/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export type Card = number;

export type Play = { cards: Card[]; low: number | null };

export type Input = { type: 'play'; onto: number } & Play;

export type Contested = { type: 'contested'; by: number; common: number[] | null; bound: number[] | null; turned: boolean; final: boolean } & Play;

export type Field = Contested | { type: 'reserved'; by: number } | { type: 'open' };

export type Event =
	| { type: 'played'; player: number } & Play
	| { type: 'cleared' }
	| { type: 'opened' }
	| { type: 'dethroned'; player: number }
	| { type: 'ended'; order: number[] };

export type Rejection = 'ended' | 'stale' | 'reserved' | 'illegal';

export type Result = { accepted: true; events: Event[] } | { accepted: false; reason: Rejection };

export type View = {
	hands: number[];
	field: Field;
	turn: number;
	revolution: boolean;
	finished: number[];
	fouled: number[];
	dethroned: number | null;
	order: number[] | null;
};

const RANKS = 13;
const SUITS = 4;
const SUITED = SUITS * RANKS;
const JOKERS = 2;
const RUN = 3;
const REVOLUTION = 4;
const LOWEST = 3;
export const LIMIT = 5000;
export const SIZES = [3, 4, 5, 6, 7, 8] as const;

export const cardId = (suit: number, rank: number): Card => suit * RANKS + rank - 1;
export const isJoker = (card: Card): boolean => card >= SUITED;
export const cardSuit = (card: Card): number => Math.floor(card / RANKS);
const rankStep = (rank: number): number => (rank - LOWEST + RANKS) % RANKS;
export const cardStep = (card: Card): number => rankStep(card % RANKS + 1);

const SPADE_THREE = cardId(0, 3);
const EIGHT = rankStep(8);
const JACK = rankStep(11);
const TOP = RANKS - 1;

const suited = (cards: Card[]): Card[] => cards.filter(card => !isJoker(card));
const suitsIn = (cards: Card[]): number[] => [...new Set(suited(cards).map(cardSuit))].sort((a, b) => a - b);
const stepsIn = ({ cards, low }: Play): number[] => low != null ? cards.map((_, i) => low + i) : [...new Set(suited(cards).map(cardStep))];

export const isReversed = ({ revolution, field }: Pick<View, 'revolution' | 'field'>): boolean => revolution !== (field.type === 'contested' && field.turned);

function isGroup({ cards, low }: Play): boolean {
	if (cards.length === 0 || new Set(cards).size !== cards.length) return false;
	const steps = suited(cards).map(cardStep);
	if (low == null) return new Set(steps).size <= 1;
	return Number.isInteger(low) && low >= 0 && low + cards.length <= RANKS && cards.length >= RUN
		&& suitsIn(cards).length === 1 && new Set(steps).size === steps.length && steps.every(step => step >= low && step < low + cards.length);
}

const strength = (play: Play, reversed: boolean): number => {
	const [step] = stepsIn(play);
	return step == null ? Infinity : reversed ? -step : step;
};

const isAnswer = ({ cards }: Play, field: Contested): boolean => cards.length === 1 && cards[0] === SPADE_THREE && field.cards.length === 1 && isJoker(field.cards[0]);

export const mayPlay = (player: number, field: Field): boolean => field.type === 'open' || (field.type === 'reserved') === (field.by === player);

export function isLegal(play: Play, view: Pick<View, 'revolution' | 'field'>): boolean {
	const { field } = view;
	if (!isGroup(play)) return false;
	if (field.type !== 'contested') return true;
	if (field.final) return false;
	if (isAnswer(play, field)) return true;
	if (play.cards.length !== field.cards.length || (play.low == null) !== (field.low == null)) return false;
	const { bound } = field;
	if (bound != null && !suitsIn(play.cards).every(suit => bound.includes(suit))) return false;
	const reversed = isReversed(view);
	return strength(play, reversed) > strength(field, reversed);
}

export function isFoul({ cards, low }: Play, view: Pick<View, 'revolution' | 'field'>): boolean {
	const steps = stepsIn({ cards, low });
	return cards.some(card => isJoker(card) || card === SPADE_THREE) || steps.includes(EIGHT) || steps.includes(isReversed(view) ? 0 : TOP);
}

function commonSuits({ cards }: Play, field: Field): number[] | null {
	if (cards.some(isJoker)) return null;
	const suits = suitsIn(cards);
	if (field.type !== 'contested') return suits;
	const { common } = field;
	return common != null && suits.length === common.length && suits.every((suit, i) => suit === common[i]) ? common : null;
}

export const isTimed = ({ order, field }: Pick<View, 'order' | 'field'>): boolean => order == null && field.type !== 'open';

export const deckSize = (players: number): number => SUITED + ((SUITED + JOKERS) % players === 0 ? JOKERS - 1 : JOKERS);

export function shuffledHands(players: number, random: (below: number) => number): Card[][] {
	const deck = Array.from({ length: deckSize(players) }, (_, card) => card);
	for (let i = deck.length - 1; i > 0; i--) {
		const j = random(i + 1);
		[deck[i], deck[j]] = [deck[j], deck[i]];
	}
	const held = Math.floor(deck.length / players);
	return Array.from({ length: players }, (_, player) => deck.slice(player * held, (player + 1) * held));
}

export function advance(view: View, event: Event): void {
	switch (event.type) {
		case 'played': {
			const { player, cards, low } = event;
			const { field } = view;
			const common = commonSuits(event, field);
			view.hands[player] -= cards.length;
			if (view.hands[player] === 0) (isFoul(event, view) ? view.fouled : view.finished).push(player);
			view.field = {
				type: 'contested',
				by: player,
				cards,
				low,
				common,
				bound: field.type !== 'contested' ? null : field.bound ?? common,
				turned: (field.type === 'contested' && field.turned) !== stepsIn(event).includes(JACK),
				final: field.type === 'contested' && isAnswer(event, field),
			};
			if (low == null && cards.length >= REVOLUTION) view.revolution = !view.revolution;
			view.turn++;
			break;
		}
		case 'cleared': {
			if (view.field.type === 'contested') view.field = { type: 'reserved', by: view.field.by };
			view.turn++;
			break;
		}
		case 'opened': {
			view.field = { type: 'open' };
			view.turn++;
			break;
		}
		case 'dethroned': {
			view.hands[event.player] = 0;
			view.dethroned = event.player;
			break;
		}
		case 'ended': {
			view.order = event.order;
			break;
		}
	}
}

export class Game {
	private readonly state: View;
	private readonly hands: Set<Card>[];

	constructor(hands: Card[][], private readonly champion: number | null = null) {
		this.hands = hands.map(cards => new Set(cards));
		this.state = { hands: hands.map(cards => cards.length), field: { type: 'open' }, turn: 0, revolution: false, finished: [], fouled: [], dethroned: null, order: null };
	}

	public view(): View {
		return structuredClone(this.state);
	}

	public hand(player: number): Card[] {
		return [...this.hands[player]];
	}

	public input(player: number, { cards, low, onto }: Input): Result {
		const { field, turn, order } = this.state;
		if (order != null) return { accepted: false, reason: 'ended' };
		if (onto !== turn) return { accepted: false, reason: 'stale' };
		if (!mayPlay(player, field)) return { accepted: false, reason: field.type === 'reserved' ? 'reserved' : 'illegal' };
		const hand = this.hands[player];
		if (!cards.every(card => hand.has(card)) || !isLegal({ cards, low }, this.state)) return { accepted: false, reason: 'illegal' };
		for (const card of cards) hand.delete(card);
		const played = this.apply({ type: 'played', player, cards: [...cards], low });
		const cut = stepsIn({ cards, low }).includes(EIGHT) ? [this.apply({ type: 'opened' })] : [];
		return { accepted: true, events: [played, ...cut, ...this.settle()] };
	}

	public expire(): Event[] {
		const { field } = this.state;
		if (!isTimed(this.state) || field.type === 'open') return [];
		return [this.apply({ type: field.type === 'contested' && this.hands[field.by].size > 0 ? 'cleared' : 'opened' })];
	}

	private dethrone(): Event[] {
		const { champion, state: { finished, dethroned } } = this;
		if (champion == null || dethroned != null || finished.length === 0 || finished[0] === champion) return [];
		this.hands[champion].clear();
		return [this.apply({ type: 'dethroned', player: champion })];
	}

	private settle(): Event[] {
		const events = this.dethrone();
		const { finished, fouled, dethroned } = this.state;
		const left = [...this.hands.keys()].filter(player => this.hands[player].size > 0);
		if (left.length > 1) return events;
		const last = dethroned != null ? [dethroned] : [];
		return [...events, this.apply({ type: 'ended', order: [...finished, ...left, ...fouled.filter(player => player !== dethroned).reverse(), ...last] })];
	}

	private apply(event: Event): Event {
		advance(this.state, event);
		return event;
	}
}

const subsets = <T>(values: T[]): T[][] => values.reduce<T[][]>((all, value) => [...all, ...all.map(chosen => [...chosen, value])], [[]]);

const lacking = <T>(values: T[], most: number): T[][] => most === 0 ? [values] : [values, ...values.flatMap((_, i) => lacking(values.slice(i + 1), most - 1).map(after => [...values.slice(0, i), ...after]))];

export function legalPlays(hand: Card[], view: Pick<View, 'revolution' | 'field'>): Play[] {
	const jokers = hand.filter(isJoker);
	const cards = suited(hand);
	const spare = jokers.map((_, i) => jokers.slice(0, i + 1));
	const sets = [...Map.groupBy(cards, cardStep).values()].flatMap(same => subsets(same).slice(1)).flatMap(chosen => [chosen, ...spare.map(added => [...chosen, ...added])]);
	const runs = [...Map.groupBy(cards, cardSuit).values()].flatMap(same => {
		const held = new Map(same.map(card => [cardStep(card), card]));
		return Array.from({ length: RANKS }, (_, low) => Array.from({ length: RANKS - low }, (_, i) => ({ low, length: i + 1 }))).flat().flatMap(({ low, length }) => {
			const steps = Array.from({ length }, (_, i) => low + i);
			const missing = steps.filter(step => !held.has(step)).length;
			if (length < RUN || missing > jokers.length) return [];
			const own = steps.flatMap(step => held.get(step) ?? []);
			return lacking(own, jokers.length - missing).filter(chosen => chosen.length > 0).map(chosen => ({ low, cards: [...chosen, ...jokers.slice(0, length - chosen.length)] }));
		});
	});
	return [...[...sets, ...spare].map(chosen => ({ cards: chosen, low: null })), ...runs].filter(play => isLegal(play, view));
}

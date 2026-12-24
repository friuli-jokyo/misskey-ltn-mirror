/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { cardStep, cardSuit, isJoker, isLegal, isReversed, legalPlays } from 'misskey-games/daifugo/index.js';
import type { Card, Play, View } from 'misskey-games/daifugo/index.js';

const RUN_STEPS = 13;

const strength = (card: Card, reversed: boolean): number => isJoker(card) ? Infinity : reversed ? -cardStep(card) : cardStep(card);

export const sortedHand = (cards: Card[], reversed: boolean): Card[] => cards.toSorted((a, b) => strength(a, reversed) === strength(b, reversed) ? a - b : strength(a, reversed) - strength(b, reversed));

export function laidCards({ cards, low }: Play): Card[] {
	const jokers = cards.filter(isJoker);
	const suited = cards.filter(card => !isJoker(card)).sort((a, b) => cardStep(a) - cardStep(b) || cardSuit(a) - cardSuit(b));
	if (low == null) return [...suited, ...jokers];
	return cards.map((_, index) => suited.find(card => cardStep(card) === low + index) ?? jokers.shift()!);
}

export function strongestPlay(cards: Card[], view: Pick<View, 'revolution' | 'field'>): Play | null {
	const lows = Array.from({ length: RUN_STEPS }, (_, low) => low);
	const readings = [null, ...isReversed(view) ? lows : lows.reverse()].map(low => ({ cards, low }));
	const play = readings.find(reading => isLegal(reading, view));
	return play != null ? { ...play, cards: laidCards(play) } : null;
}

export const playableCards = (hand: Card[], view: View): Set<Card> => new Set(legalPlays(hand, view).flatMap(({ cards }) => cards));

function compare(a: number[], b: number[]): number {
	return a.map((value, index) => value - b[index]).find(difference => difference !== 0) ?? 0;
}

export function pickedCards(hand: Card[], picked: Card[], card: Card, view: View): Card[] {
	const contested = view.field.type === 'contested';
	const plays = legalPlays(hand, contested ? view : { ...view, field: { type: 'open' } }).map(({ cards }) => cards).filter(cards => cards.includes(card));
	if (!contested) {
		const union = [...new Set([...picked, card])];
		return plays.some(cards => union.every(other => cards.includes(other))) ? union : [card];
	}
	const reversed = isReversed(view);
	const cost = (cards: Card[]) => [
		-cards.filter(other => !isJoker(other) && picked.includes(other)).length,
		cards.filter(isJoker).length,
		Math.max(...cards.filter(other => !isJoker(other)).map(other => strength(other, reversed))),
	];
	return plays.map(cards => ({ cards, cost: cost(cards) })).sort((a, b) => compare(a.cost, b.cost)).at(0)?.cards ?? [];
}

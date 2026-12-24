/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { cardStep, isFoul, isJoker, isReversed, legalPlays, mayPlay } from 'misskey-games/daifugo/index.js';
import type { Card, Play, View } from 'misskey-games/daifugo/index.js';

export function opponentPlay(hand: Card[], player: number, view: View): Play | null {
	const { field, order } = view;
	if (order != null || hand.length === 0 || !mayPlay(player, field)) return null;
	const reversed = isReversed(view);
	const held = Map.groupBy(hand, card => isJoker(card) ? null : cardStep(card));
	const cost = ({ cards, low }: Play): number[] => {
		const steps = cards.filter(card => !isJoker(card)).map(cardStep);
		return [
			Number(cards.length === hand.length && isFoul({ cards, low }, view)),
			cards.filter(isJoker).length,
			Number(steps.some(step => low != null ? held.get(step)!.length > 1 : held.get(step)!.length > cards.length)),
			Math.max(...steps.map(step => reversed ? -step : step)),
			-cards.length,
		];
	};
	return legalPlays(hand, view).map(play => ({ play, cost: cost(play) })).sort((a, b) => a.cost.map((value, i) => value === b.cost[i] ? 0 : value - b.cost[i]).find(difference => difference !== 0) ?? 0).at(0)?.play ?? null;
}

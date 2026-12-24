/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { cardId, isFoul, isJoker, isReversed, legalPlays } from 'misskey-games/daifugo/index.js';
import type { Card, View } from 'misskey-games/daifugo/index.js';
import type { LocalMatch } from './local-match.js';
import { OWN } from './local-match.js';

export type Lesson =
	| 'select' | 'blind' | 'any' | 'together' | 'run' | 'foul' | 'cut'
	| 'stronger' | 'count' | 'reversed' | 'bound' | 'spadeThree'
	| 'priority' | 'reserved' | 'covered' | 'clearing'
	| 'out' | 'dethroned' | 'points' | 'victory'
	| 'give' | 'given' | 'exchange';

type Shown = Pick<LocalMatch, 'stage' | 'hand' | 'playable' | 'turn' | 'cut'>;

const SPADE_THREE = cardId(0, 3);

const hasRun = (hand: Card[], view: View): boolean => legalPlays(hand, view).some(({ low }) => low != null);

function freeLesson({ stage: { round }, hand, cut }: Shown, view: View): Lesson {
	if (cut) return 'cut';
	if (view.turn === 0) return round === 1 ? 'select' : 'blind';
	if (isReversed(view)) return 'reversed';
	if (hasRun(hand, view)) return 'run';
	return legalPlays(hand, view).some(({ cards }) => cards.length > 1) ? 'together' : 'any';
}

export function currentLesson(match: Shown): Lesson {
	const { stage, hand, playable, turn } = match;
	if (stage.type === 'finished') return 'victory';
	if (stage.type === 'ranked') return stage.game.dethroned === OWN.player ? 'dethroned' : 'points';
	if (stage.type === 'exchanging') {
		const { pending } = stage.game;
		if (pending.some(({ winner }) => winner === OWN.player)) return 'give';
		return pending.some(({ loser }) => loser === OWN.player) ? 'given' : 'exchange';
	}
	const { game: view } = stage;
	const { field } = view;
	if (hand.length === 0) return 'out';
	if (playable && legalPlays(hand, view).some(play => play.cards.length === hand.length && isFoul(play, view))) return 'foul';
	if (field.type === 'open') return freeLesson(match, view);
	if (field.type === 'reserved') {
		if (field.by !== OWN.player) return 'reserved';
		return stage.round > 1 && hasRun(hand, view) ? 'run' : 'priority';
	}
	if (!playable) return turn != null ? 'covered' : 'clearing';
	if (field.cards.length === 1 && isJoker(field.cards[0]) && hand.includes(SPADE_THREE)) return 'spadeThree';
	if (field.bound != null) return 'bound';
	if (isReversed(view)) return 'reversed';
	return field.cards.length > 1 ? 'count' : 'stronger';
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { isIndex } from '../index.js';
import { SIZES } from './game.js';
import type * as Games from '../index.js';
import type { Card, Event, Input, Rejection } from './game.js';
import type { MatchStage } from './stage.js';

export const DESIGNS: Games.Designs = { colors: Math.max(...SIZES), patterns: 1 };

export type Give = { type: 'give'; cards: Card[] };
export type MatchInput = Input | Give;

export type DaifugoTypes = { stage: Exclude<MatchStage, Games.GatheringStage>; event: Event; input: MatchInput; rejection: Rejection };

export type Snapshot = Games.Snapshot<DaifugoTypes>;
export type StateMessage = Games.StateMessage<DaifugoTypes>;
export type InputMessage = Games.InputMessage<DaifugoTypes>;

const areCards = (value: unknown): value is Card[] => Array.isArray(value) && value.every(isIndex);

export function decodeInput({ type, cards, low, onto }: Games.InputFields): MatchInput | null {
	if (!areCards(cards)) return null;
	switch (type) {
		case 'play': return (low === null || isIndex(low)) && isIndex(onto) ? { type, cards, low, onto } : null;
		case 'give': return { type, cards };
		default: return null;
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { isIndex } from '../index.js';
import type { Card, Event, Input, Rejection } from './game.js';
import type * as Games from '../index.js';
import type { MatchStage } from './stage.js';

export const CARD_COLORS = ['orange', 'blue', 'green', 'purple', 'yellow', 'gray'] as const;
export type CardColor = typeof CARD_COLORS[number];
export const CARD_PATTERNS = ['crossed', 'grid', 'ruled', 'dotted'] as const;
export type CardPattern = typeof CARD_PATTERNS[number];
export const DESIGNS: Games.Designs = { colors: CARD_COLORS.length, patterns: CARD_PATTERNS.length };

export type NertsTypes = { stage: Exclude<MatchStage, Games.GatheringStage>; event: Event; input: Input; rejection: Rejection };

export type Snapshot = Games.Snapshot<NertsTypes>;
export type StateMessage = Games.StateMessage<NertsTypes>;
export type InputMessage = Games.InputMessage<NertsTypes>;

const isTop = (value: unknown): value is Card | null => value === null || isIndex(value);

export function decodeMove({ type, card, pile, column, onto, declared }: Games.InputFields): Input | null {
	switch (type) {
		case 'turn':
		case 'nerts': return { type };
		case 'center': return isIndex(card) && isIndex(pile) && isTop(onto) ? { type, card, pile, onto } : null;
		case 'column': return isIndex(card) && isIndex(column) && isTop(onto) ? { type, card, column, onto } : null;
		case 'stuck': return typeof declared === 'boolean' ? { type, declared } : null;
		default: return null;
	}
}

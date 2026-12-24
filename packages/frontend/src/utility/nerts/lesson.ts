/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { fitsCenter, fitsColumn } from 'misskey-games/nerts/index.js';
import type { Card, RunningStage } from 'misskey-games/nerts/index.js';
import { OWN } from './local-match.js';
import { opponentInput } from './opponent.js';

export type Lesson = 'ace' | 'other' | 'build' | 'column' | 'turn' | 'waste' | 'empty' | 'call' | 'points' | 'victory';

export function currentLesson(stage: RunningStage): Lesson {
	if (stage.type === 'tallied') return 'victory';
	if (stage.type === 'arranging') return 'points';
	const { players: { [OWN.player]: { nerts, top, columns, waste } }, center } = stage.game;
	if (top == null) return 'call';
	if (opponentInput(stage) != null) return 'other';
	const placeable = (card: Card) => columns.some(cards => fitsColumn(card, cards.at(-1) ?? null));
	if (center.some(cards => fitsCenter(top, cards.at(-1) ?? null))) return center.every(cards => cards.length === 0) ? 'ace' : 'build';
	if (placeable(top)) return nerts > 1 ? 'column' : 'empty';
	return waste.length > 0 && placeable(waste.at(-1)!) ? 'waste' : 'turn';
}

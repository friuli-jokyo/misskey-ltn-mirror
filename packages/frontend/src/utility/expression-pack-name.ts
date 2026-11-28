/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type * as Misskey from 'misskey-js';
import { i18n } from '@/i18n.js';

export function expressionPackNameOf(pack: Misskey.entities.ExpressionPack): string {
	return pack.userId == null && pack.name === '' ? i18n.ts.other : pack.name;
}

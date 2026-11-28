/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type * as Misskey from 'misskey-js';
import { i18n } from '@/i18n.js';

export type ExpressionStatus = keyof typeof i18n.ts._expressionPack._status;

export const expressionPackVersionStatuses = ['wip', 'pending', 'qualified', 'approved', 'graveyard'] as const satisfies Misskey.entities.ExpressionPackVersion['status'][];

export function expressionStatusOf(status: ExpressionStatus, systemPack: boolean): ExpressionStatus {
	return systemPack && status === 'approved' ? 'alumni' : status;
}

export function expressionStatusLabelOf(status: ExpressionStatus): string {
	switch (status) {
		case 'wip': return i18n.ts._expressionPack._status.wip;
		case 'pending': return i18n.ts._expressionPack._status.pending;
		case 'qualified': return i18n.ts._expressionPack._status.qualified;
		case 'approved': return i18n.ts._expressionPack._status.approved;
		case 'alumni': return i18n.ts._expressionPack._status.alumni;
		case 'graveyard': return i18n.ts._expressionPack._status.graveyard;
	}
}

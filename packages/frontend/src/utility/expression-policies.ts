/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { $i } from '@/i.js';

type ExpressionPolicyFlag = 'canCreateExpressionPack' | 'canReviewExpressionPack' | 'canNominateExpressionPack' | 'canRequestExpressionPack' | 'canCreateExpressionPackRequestRegulation';
type ExpressionPolicyLimit = 'expressionPackDraftLimit' | 'emojiEachExpressionPackVersionsLimit' | 'expressionPackRequestLimit';

export function hasExpressionPolicy(key: ExpressionPolicyFlag): boolean {
	return $i != null && ($i.isModerator || $i.policies[key]);
}

export function expressionPolicyLimit(key: ExpressionPolicyLimit): number {
	if ($i == null) return 0;
	return $i.isModerator ? Number.POSITIVE_INFINITY : $i.policies[key];
}

export function canActAs(userId: string | null | undefined): boolean {
	return $i != null && ($i.isModerator || userId === $i.id);
}

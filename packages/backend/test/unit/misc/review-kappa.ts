/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { pushReviewHistory, REVIEW_HISTORY_LENGTH, reviewKappa } from '@/misc/review-kappa.js';
import type { ReviewJudgement } from '@/misc/review-kappa.js';

function history(judgements: ReviewJudgement[]): string {
	return judgements.reduce((h, j) => pushReviewHistory(h, j), '');
}

function repeat(n: number, judgement: ReviewJudgement): ReviewJudgement[] {
	return Array.from({ length: n }, () => judgement);
}

const none = { reviewerNonCompliant: false, nominatorNonCompliant: false };
const miss = { reviewerNonCompliant: false, nominatorNonCompliant: true };
const wrong = { reviewerNonCompliant: true, nominatorNonCompliant: false };
const hit = { reviewerNonCompliant: true, nominatorNonCompliant: true };

describe('reviewKappa', () => {
	test('α が十分小さければ Cohen の κ に近づく', () => {
		const h = history([...repeat(6, none), ...repeat(2, miss), hit, wrong]);
		expect(reviewKappa(h, 1e-9)).toBeCloseTo((0.7 - 0.62) / 0.38, 5);
	});

	test('いつも非準拠なしとするレビュワーは 0', () => {
		const h = history([...repeat(9, none), miss]);
		expect(reviewKappa(h, 1e-9)).toBeCloseTo(0, 5);
	});

	test('すべて一致し判断が分かれていれば 1', () => {
		const h = history([...repeat(5, none), ...repeat(5, hit)]);
		expect(reviewKappa(h, 1e-9)).toBeCloseTo(1, 5);
	});

	test('判断が無いときと分母が 0 のときは 0', () => {
		expect(reviewKappa('', 0.1)).toBe(0);
		expect(reviewKappa(history(repeat(5, none)), 0.1)).toBe(0);
	});

	test('α が大きいほど新しい判断を重く数える', () => {
		const h = history([...repeat(10, none), ...repeat(10, hit), ...repeat(5, wrong), ...repeat(5, miss)]);
		expect(reviewKappa(h, 0.5)).toBeLessThan(reviewKappa(h, 0.01));
	});

	test('履歴は直近の決まった数だけ持つ', () => {
		expect(history(repeat(REVIEW_HISTORY_LENGTH + 10, none)).length).toBe(REVIEW_HISTORY_LENGTH);
	});
});

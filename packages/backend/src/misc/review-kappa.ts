/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export const REVIEW_HISTORY_LENGTH = 1024;

export type ReviewJudgement = {
	reviewerNonCompliant: boolean;
	nominatorNonCompliant: boolean;
};

const codes = ['a', 'b', 'c', 'd'] as const;

export function encodeReviewJudgement(judgement: ReviewJudgement): string {
	return codes[(judgement.reviewerNonCompliant ? 2 : 0) + (judgement.nominatorNonCompliant ? 1 : 0)];
}

export function pushReviewHistory(history: string, judgement: ReviewJudgement): string {
	return (encodeReviewJudgement(judgement) + history).slice(0, REVIEW_HISTORY_LENGTH);
}

export function reviewKappa(history: string, alpha: number): number {
	const cells = [0, 0, 0, 0];
	let weight = alpha;
	for (const c of history) {
		const i = codes.indexOf(c as typeof codes[number]);
		if (i < 0) continue;
		cells[i] += weight;
		weight *= 1 - alpha;
	}

	const total = cells[0] + cells[1] + cells[2] + cells[3];
	if (total === 0) return 0;

	const observed = (cells[0] + cells[3]) / total;
	const reviewerYes = (cells[2] + cells[3]) / total;
	const nominatorYes = (cells[1] + cells[3]) / total;
	const expected = reviewerYes * nominatorYes + (1 - reviewerYes) * (1 - nominatorYes);
	if (expected >= 1) return 0;

	return (observed - expected) / (1 - expected);
}

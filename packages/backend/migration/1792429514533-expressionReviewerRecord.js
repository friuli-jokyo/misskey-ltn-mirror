/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class ExpressionReviewerRecord1792429514533 {
	name = 'ExpressionReviewerRecord1792429514533'

	async up(queryRunner) {
		await queryRunner.query(`CREATE TABLE "expression_reviewer_record" ("userId" character varying(32) NOT NULL, "history" character varying(1024) NOT NULL DEFAULT '', "count" integer NOT NULL DEFAULT '0', CONSTRAINT "PK_17b0f0864d37abe7987d8b2b9f2" PRIMARY KEY ("userId"))`);
	}

	async down(queryRunner) {
		await queryRunner.query(`DROP TABLE "expression_reviewer_record"`);
	}
}

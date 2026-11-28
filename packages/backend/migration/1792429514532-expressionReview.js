/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class ExpressionReview1792429514532 {
	name = 'ExpressionReview1792429514532'

	async up(queryRunner) {
		await queryRunner.query(`CREATE TABLE "expression_checklist_version" ("id" character varying(32) NOT NULL, "items" jsonb NOT NULL DEFAULT '[]', CONSTRAINT "PK_a77217662668d344190a7b7125f" PRIMARY KEY ("id"))`);
		await queryRunner.query(`ALTER TABLE "meta" ADD "expressionRequiredHeartCount" integer NOT NULL DEFAULT '1'`);
		await queryRunner.query(`ALTER TABLE "meta" ADD "expressionQualifyPeriodHours" integer NOT NULL DEFAULT '168'`);
		await queryRunner.query(`ALTER TABLE "meta" ADD "expressionAbandonPeriodDays" integer NOT NULL DEFAULT '28'`);
		await queryRunner.query(`ALTER TABLE "expression_pack_version" ADD "nominatorId" character varying(32)`);
	}

	async down(queryRunner) {
		await queryRunner.query(`ALTER TABLE "expression_pack_version" DROP COLUMN "nominatorId"`);
		await queryRunner.query(`ALTER TABLE "meta" DROP COLUMN "expressionAbandonPeriodDays"`);
		await queryRunner.query(`ALTER TABLE "meta" DROP COLUMN "expressionQualifyPeriodHours"`);
		await queryRunner.query(`ALTER TABLE "meta" DROP COLUMN "expressionRequiredHeartCount"`);
		await queryRunner.query(`DROP TABLE "expression_checklist_version"`);
	}
}

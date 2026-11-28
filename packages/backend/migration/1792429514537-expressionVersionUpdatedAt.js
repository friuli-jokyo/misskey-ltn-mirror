/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class ExpressionVersionUpdatedAt1792429514537 {
	name = 'ExpressionVersionUpdatedAt1792429514537'

	async up(queryRunner) {
		await queryRunner.query(`ALTER TABLE "meta" RENAME COLUMN "expressionAbandonPeriodDays" TO "expressionGraveyardPeriodDays"`);
		await queryRunner.query(`ALTER TABLE "expression_pack_version" ADD "updatedAt" TIMESTAMP WITH TIME ZONE`);
		await queryRunner.query(`UPDATE "expression_pack_version" SET "updatedAt" = "statusChangedAt"`);
		await queryRunner.query(`ALTER TABLE "expression_pack_version" ALTER COLUMN "updatedAt" SET NOT NULL`);
	}

	async down(queryRunner) {
		await queryRunner.query(`ALTER TABLE "expression_pack_version" DROP COLUMN "updatedAt"`);
		await queryRunner.query(`ALTER TABLE "meta" RENAME COLUMN "expressionGraveyardPeriodDays" TO "expressionAbandonPeriodDays"`);
	}
}

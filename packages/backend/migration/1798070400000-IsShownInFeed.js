/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class IsShownInFeed1798070400000 {
	name = 'IsShownInFeed1798070400000'

	async up(queryRunner) {
		await queryRunner.query(`ALTER TABLE "clip" ADD "isShownInFeed" boolean NOT NULL DEFAULT false`);
		await queryRunner.query(`ALTER TABLE "flash" ADD "isShownInFeed" boolean NOT NULL DEFAULT false`);
		await queryRunner.query(`ALTER TABLE "page" ADD "isShownInFeed" boolean NOT NULL DEFAULT false`);
	}

	async down(queryRunner) {
		await queryRunner.query(`ALTER TABLE "page" DROP COLUMN "isShownInFeed"`);
		await queryRunner.query(`ALTER TABLE "flash" DROP COLUMN "isShownInFeed"`);
		await queryRunner.query(`ALTER TABLE "clip" DROP COLUMN "isShownInFeed"`);
	}
}

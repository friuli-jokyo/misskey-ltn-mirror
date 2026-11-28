/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class RemoteEmojiIdentity1792429514528 {
	name = 'RemoteEmojiIdentity1792429514528'

	async up(queryRunner) {
		await queryRunner.query(`DROP INDEX "public"."IDX_4f4d35e1256c84ae3d1f0eab10"`);
		await queryRunner.query(`UPDATE "emoji" SET "uri" = NULL WHERE "id" IN (SELECT "id" FROM (SELECT "id", row_number() OVER (PARTITION BY "host", "uri", "originalUrl" ORDER BY "id" DESC) AS "n" FROM "emoji" WHERE "host" IS NOT NULL AND "uri" IS NOT NULL) AS "d" WHERE "n" > 1)`);
		await queryRunner.query(`CREATE UNIQUE INDEX "IDX_f519cab26558264449d22958c0" ON "emoji" ("host", "uri", "originalUrl") `);
	}

	async down(queryRunner) {
		await queryRunner.query(`DROP INDEX "public"."IDX_f519cab26558264449d22958c0"`);
		await queryRunner.query(`CREATE UNIQUE INDEX "IDX_4f4d35e1256c84ae3d1f0eab10" ON "emoji" ("name", "host") `);
	}
}

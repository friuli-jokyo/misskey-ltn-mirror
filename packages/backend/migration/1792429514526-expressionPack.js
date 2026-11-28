/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class ExpressionPack1792429514526 {
	name = 'ExpressionPack1792429514526'

	async up(queryRunner) {
		await queryRunner.query(`CREATE TABLE "expression" ("id" character varying(32) NOT NULL, "kind" character varying(32) NOT NULL, "isLegacy" boolean NOT NULL DEFAULT false, "revokedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_3c1f60477d5c71d9d4d910bd19e" PRIMARY KEY ("id")); COMMENT ON COLUMN "expression"."isLegacy" IS 'Whether the expression was migrated from the legacy custom emoji.'; COMMENT ON COLUMN "expression"."revokedAt" IS 'When the expression was revoked in a way that hides it from display.'`);
		await queryRunner.query(`CREATE INDEX "IDX_3421dbd1515dc22974609bd4de" ON "expression" ("isLegacy") `);
		await queryRunner.query(`CREATE TABLE "expression_pack" ("id" character varying(32) NOT NULL, "updatedAt" TIMESTAMP WITH TIME ZONE, "userId" character varying(32), "name" character varying(128) NOT NULL, "description" character varying(2048), "currentVersionId" character varying(32), CONSTRAINT "PK_2f087a8e1ca9e4d2e240618c4a6" PRIMARY KEY ("id")); COMMENT ON COLUMN "expression_pack"."userId" IS 'The owner ID. null means the pack is owned by the system.'; COMMENT ON COLUMN "expression_pack"."currentVersionId" IS 'The latest approved version that is not withdrawn.'`);
		await queryRunner.query(`CREATE INDEX "IDX_a297760449b9b7f274685c2360" ON "expression_pack" ("userId") `);
		await queryRunner.query(`CREATE TABLE "expression_pack_version" ("id" character varying(32) NOT NULL, "packId" character varying(32) NOT NULL, "number" integer NOT NULL, "status" character varying(16) NOT NULL, "statusChangedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "approvedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_91fc062a8d18e64b33c80a6278b" PRIMARY KEY ("id"))`);
		await queryRunner.query(`CREATE INDEX "IDX_389c88d75f0a40c34b3bd5315d" ON "expression_pack_version" ("status", "statusChangedAt") `);
		await queryRunner.query(`CREATE UNIQUE INDEX "IDX_d7814f27b0f36e77f4b14ebcd1" ON "expression_pack_version" ("packId", "number") `);
		await queryRunner.query(`CREATE TABLE "expression_pack_version_item" ("versionId" character varying(32) NOT NULL, "expressionId" character varying(32) NOT NULL, "name" character varying(128) NOT NULL, "description" character varying(2048), "license" character varying(1024), CONSTRAINT "PK_f982644ae771879e4699086eadb" PRIMARY KEY ("versionId", "expressionId"))`);
		await queryRunner.query(`CREATE INDEX "IDX_3cf8780ede83281c1ddc4ec16d" ON "expression_pack_version_item" ("expressionId") `);
		await queryRunner.query(`CREATE TABLE "expression_pack_version_emoji" ("versionId" character varying(32) NOT NULL, "emojiId" character varying(32) NOT NULL, "code" character varying(128) NOT NULL, "aliases" character varying(128) array NOT NULL DEFAULT '{}', CONSTRAINT "PK_41ef8e3d7444404c1cba21fee3d" PRIMARY KEY ("versionId", "emojiId"))`);
		await queryRunner.query(`CREATE UNIQUE INDEX "IDX_abee2f513d026898b637f53174" ON "expression_pack_version_emoji" ("versionId", "code") `);
		await queryRunner.query(`ALTER TABLE "emoji" ADD "fileId" character varying(32)`);
		await queryRunner.query(`CREATE INDEX "IDX_6606c5938dd47d90d75a38a46f" ON "emoji" ("fileId") `);

		await queryRunner.query(`INSERT INTO "expression" ("id", "kind", "isLegacy") SELECT "id", 'emoji', "host" IS NULL FROM "emoji"`);

		await queryRunner.query(`CREATE TEMPORARY TABLE "legacy_emoji_pack" ON COMMIT DROP AS SELECT "category", min("id") AS "id" FROM "emoji" WHERE "host" IS NULL GROUP BY "category"`);
		await queryRunner.query(`INSERT INTO "expression_pack" ("id", "userId", "name", "currentVersionId") SELECT "id", NULL, coalesce("category", ''), "id" FROM "legacy_emoji_pack"`);
		await queryRunner.query(`INSERT INTO "expression_pack_version" ("id", "packId", "number", "status", "statusChangedAt", "approvedAt") SELECT "id", "id", 1, 'approved', now(), now() FROM "legacy_emoji_pack"`);
		await queryRunner.query(`INSERT INTO "expression_pack_version_item" ("versionId", "expressionId", "name", "license") SELECT "p"."id", "e"."id", "e"."name", "e"."license" FROM "emoji" "e" JOIN "legacy_emoji_pack" "p" ON "p"."category" IS NOT DISTINCT FROM "e"."category" WHERE "e"."host" IS NULL`);
		await queryRunner.query(`INSERT INTO "expression_pack_version_emoji" ("versionId", "emojiId", "code", "aliases") SELECT "p"."id", "e"."id", "e"."name", "e"."aliases" FROM "emoji" "e" JOIN "legacy_emoji_pack" "p" ON "p"."category" IS NOT DISTINCT FROM "e"."category" WHERE "e"."host" IS NULL`);

		await queryRunner.query(`ALTER TABLE "emoji" ADD CONSTRAINT "FK_df74ce05e24999ee01ea0bc50a3" FOREIGN KEY ("id") REFERENCES "expression"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
		await queryRunner.query(`ALTER TABLE "expression_pack_version" ADD CONSTRAINT "FK_3f9410b81b8340a2aafbdaffe7c" FOREIGN KEY ("packId") REFERENCES "expression_pack"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
		await queryRunner.query(`ALTER TABLE "expression_pack_version_item" ADD CONSTRAINT "FK_65fa378d9f99432a29212f9db12" FOREIGN KEY ("versionId") REFERENCES "expression_pack_version"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
		await queryRunner.query(`ALTER TABLE "expression_pack_version_item" ADD CONSTRAINT "FK_3cf8780ede83281c1ddc4ec16df" FOREIGN KEY ("expressionId") REFERENCES "expression"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
		await queryRunner.query(`ALTER TABLE "expression_pack_version_emoji" ADD CONSTRAINT "FK_41ef8e3d7444404c1cba21fee3d" FOREIGN KEY ("versionId", "emojiId") REFERENCES "expression_pack_version_item"("versionId","expressionId") ON DELETE NO ACTION ON UPDATE NO ACTION`);
	}

	async down(queryRunner) {
		await queryRunner.query(`ALTER TABLE "expression_pack_version_emoji" DROP CONSTRAINT "FK_41ef8e3d7444404c1cba21fee3d"`);
		await queryRunner.query(`ALTER TABLE "expression_pack_version_item" DROP CONSTRAINT "FK_3cf8780ede83281c1ddc4ec16df"`);
		await queryRunner.query(`ALTER TABLE "expression_pack_version_item" DROP CONSTRAINT "FK_65fa378d9f99432a29212f9db12"`);
		await queryRunner.query(`ALTER TABLE "expression_pack_version" DROP CONSTRAINT "FK_3f9410b81b8340a2aafbdaffe7c"`);
		await queryRunner.query(`ALTER TABLE "emoji" DROP CONSTRAINT "FK_df74ce05e24999ee01ea0bc50a3"`);
		await queryRunner.query(`DROP INDEX "public"."IDX_6606c5938dd47d90d75a38a46f"`);
		await queryRunner.query(`ALTER TABLE "emoji" DROP COLUMN "fileId"`);
		await queryRunner.query(`DROP TABLE "expression_pack_version_emoji"`);
		await queryRunner.query(`DROP TABLE "expression_pack_version_item"`);
		await queryRunner.query(`DROP TABLE "expression_pack_version"`);
		await queryRunner.query(`DROP TABLE "expression_pack"`);
		await queryRunner.query(`DROP TABLE "expression"`);
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class ExpressionDiscussion1792429514536 {
	name = 'ExpressionDiscussion1792429514536'

	async up(queryRunner) {
		await queryRunner.query(`CREATE TABLE "expression_discussion_post" ("id" character varying(32) NOT NULL, "packId" character varying(32) NOT NULL, "userId" character varying(32), "parentId" character varying(32), "kind" character varying(16) NOT NULL, "versionId" character varying(32), "event" character varying(32), "data" jsonb, "listVersionId" character varying(32), "judgements" jsonb, "requestStatus" character varying(16), "updatedAt" TIMESTAMP WITH TIME ZONE, "text" character varying(2048), "deletedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_d6cb2ea261d3456f330c9204d71" PRIMARY KEY ("id"))`);
		await queryRunner.query(`CREATE INDEX "IDX_95d76e8f77eb21d2d601751a8d" ON "expression_discussion_post" ("userId", "requestStatus")`);
		await queryRunner.query(`CREATE INDEX "IDX_25d3f32f46a64c0b9ec5045b13" ON "expression_discussion_post" ("requestStatus", "updatedAt")`);
		await queryRunner.query(`CREATE INDEX "IDX_ba773ebd4d982b415007d78435" ON "expression_discussion_post" ("versionId", "id")`);
		await queryRunner.query(`CREATE INDEX "IDX_dced9cee74ebeb0172a61f8633" ON "expression_discussion_post" ("parentId", "id")`);
		await queryRunner.query(`CREATE INDEX "IDX_d6e6f228ccd904e1c90f14ea92" ON "expression_discussion_post" ("packId", "id")`);
		await queryRunner.query(`ALTER TABLE "expression_discussion_post" ADD CONSTRAINT "FK_3deb61a7155db58653e862c9c74" FOREIGN KEY ("packId") REFERENCES "expression_pack"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
		await queryRunner.query(`ALTER TABLE "expression_discussion_post" ADD CONSTRAINT "FK_10544fe819df80edabb0fc59949" FOREIGN KEY ("versionId") REFERENCES "expression_pack_version"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
	}

	async down(queryRunner) {
		await queryRunner.query(`ALTER TABLE "expression_discussion_post" DROP CONSTRAINT "FK_10544fe819df80edabb0fc59949"`);
		await queryRunner.query(`ALTER TABLE "expression_discussion_post" DROP CONSTRAINT "FK_3deb61a7155db58653e862c9c74"`);
		await queryRunner.query(`DROP INDEX "public"."IDX_d6e6f228ccd904e1c90f14ea92"`);
		await queryRunner.query(`DROP INDEX "public"."IDX_dced9cee74ebeb0172a61f8633"`);
		await queryRunner.query(`DROP INDEX "public"."IDX_ba773ebd4d982b415007d78435"`);
		await queryRunner.query(`DROP INDEX "public"."IDX_25d3f32f46a64c0b9ec5045b13"`);
		await queryRunner.query(`DROP INDEX "public"."IDX_95d76e8f77eb21d2d601751a8d"`);
		await queryRunner.query(`DROP TABLE "expression_discussion_post"`);
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class ExpressionPackVersionRead1792429514538 {
	name = 'ExpressionPackVersionRead1792429514538'

	async up(queryRunner) {
		await queryRunner.query(`CREATE TABLE "expression_pack_version_read" ("userId" character varying(32) NOT NULL, "versionId" character varying(32) NOT NULL, "readAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_2e356bcc82075791ce04f752fcc" PRIMARY KEY ("userId", "versionId"))`);
		await queryRunner.query(`ALTER TABLE "expression_pack_version_read" ADD CONSTRAINT "FK_c368e682faa1880212240158c17" FOREIGN KEY ("versionId") REFERENCES "expression_pack_version"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
	}

	async down(queryRunner) {
		await queryRunner.query(`ALTER TABLE "expression_pack_version_read" DROP CONSTRAINT "FK_c368e682faa1880212240158c17"`);
		await queryRunner.query(`DROP TABLE "expression_pack_version_read"`);
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class ExpressionRequest1792429514535 {
	name = 'ExpressionRequest1792429514535'

	async up(queryRunner) {
		await queryRunner.query(`CREATE TABLE "expression_request_regulation" ("id" character varying(32) NOT NULL, "userId" character varying(32) NOT NULL, "name" character varying(128) NOT NULL, "currentVersionId" character varying(32), CONSTRAINT "PK_1c02887182e67138f7704545e18" PRIMARY KEY ("id"))`);
		await queryRunner.query(`CREATE INDEX "IDX_e308d32debd7bac3362e94874b" ON "expression_request_regulation" ("userId")`);
		await queryRunner.query(`CREATE TABLE "expression_request_regulation_version" ("id" character varying(32) NOT NULL, "regulationId" character varying(32) NOT NULL, "number" integer NOT NULL, "items" jsonb NOT NULL DEFAULT '[]', "reviewMode" character varying(16) NOT NULL, "abandonPeriodDays" integer, CONSTRAINT "PK_24b14808a8bdbbbffa7381212ba" PRIMARY KEY ("id"))`);
		await queryRunner.query(`CREATE UNIQUE INDEX "IDX_b4ebd251fc942385d107fc2793" ON "expression_request_regulation_version" ("regulationId", "number")`);
		await queryRunner.query(`ALTER TABLE "expression_pack" ADD "requestRegulationId" character varying(32)`);
		await queryRunner.query(`ALTER TABLE "expression_request_regulation_version" ADD CONSTRAINT "FK_f54107790b57761a92d84a7068e" FOREIGN KEY ("regulationId") REFERENCES "expression_request_regulation"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
	}

	async down(queryRunner) {
		await queryRunner.query(`ALTER TABLE "expression_request_regulation_version" DROP CONSTRAINT "FK_f54107790b57761a92d84a7068e"`);
		await queryRunner.query(`ALTER TABLE "expression_pack" DROP COLUMN "requestRegulationId"`);
		await queryRunner.query(`DROP TABLE "expression_request_regulation_version"`);
		await queryRunner.query(`DROP TABLE "expression_request_regulation"`);
	}
}

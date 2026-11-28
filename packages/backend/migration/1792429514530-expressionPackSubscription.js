/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class ExpressionPackSubscription1792429514530 {
	name = 'ExpressionPackSubscription1792429514530'

	async up(queryRunner) {
		await queryRunner.query(`CREATE TABLE "expression_pack_subscription" ("id" character varying(32) NOT NULL, "userId" character varying(32) NOT NULL, "packId" character varying(32) NOT NULL, CONSTRAINT "PK_95a04745ad1159501a08741c1bd" PRIMARY KEY ("id"))`);
		await queryRunner.query(`CREATE INDEX "IDX_af178108fe7048f8487e973a70" ON "expression_pack_subscription" ("packId") `);
		await queryRunner.query(`CREATE UNIQUE INDEX "IDX_81d21e896c19cec1b43ce2940e" ON "expression_pack_subscription" ("userId", "packId") `);
		await queryRunner.query(`CREATE TABLE "expression_code" ("userId" character varying(32) NOT NULL, "userCode" character varying(128) NOT NULL, "packId" character varying(32) NOT NULL, "packCode" character varying(128) NOT NULL, CONSTRAINT "PK_5b3c7e4ec013f49e7e7e28d3479" PRIMARY KEY ("userId", "userCode"))`);
		await queryRunner.query(`CREATE INDEX "IDX_059077dac723c82be75b04bbe9" ON "expression_code" ("packId") `);
		await queryRunner.query(`CREATE UNIQUE INDEX "IDX_4547c019ff5db6f710781bca12" ON "expression_code" ("userId", "packId", "packCode") `);
		await queryRunner.query(`ALTER TABLE "expression_pack" ADD "autoSubscribe" boolean NOT NULL DEFAULT false`);
		await queryRunner.query(`CREATE INDEX "IDX_c6f50cc53aa1b0bd29ad89e9a5" ON "expression_pack" ("autoSubscribe") `);
		await queryRunner.query(`UPDATE "expression_pack" SET "autoSubscribe" = true WHERE "userId" IS NULL`);
		await queryRunner.query(`ALTER TABLE "expression_pack_subscription" ADD CONSTRAINT "FK_af178108fe7048f8487e973a704" FOREIGN KEY ("packId") REFERENCES "expression_pack"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
		await queryRunner.query(`ALTER TABLE "expression_code" ADD CONSTRAINT "FK_059077dac723c82be75b04bbe93" FOREIGN KEY ("packId") REFERENCES "expression_pack"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
	}

	async down(queryRunner) {
		await queryRunner.query(`ALTER TABLE "expression_code" DROP CONSTRAINT "FK_059077dac723c82be75b04bbe93"`);
		await queryRunner.query(`ALTER TABLE "expression_pack_subscription" DROP CONSTRAINT "FK_af178108fe7048f8487e973a704"`);
		await queryRunner.query(`DROP INDEX "public"."IDX_c6f50cc53aa1b0bd29ad89e9a5"`);
		await queryRunner.query(`ALTER TABLE "expression_pack" DROP COLUMN "autoSubscribe"`);
		await queryRunner.query(`DROP TABLE "expression_code"`);
		await queryRunner.query(`DROP TABLE "expression_pack_subscription"`);
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class ContractVersion1792429514531 {
	name = 'ContractVersion1792429514531'

	async up(queryRunner) {
		await queryRunner.query(`CREATE TABLE "contract_version" ("id" character varying(32) NOT NULL, "kind" character varying(32) NOT NULL, "roleId" character varying(32) NOT NULL, "title" character varying(256) NOT NULL, "text" character varying(65536) NOT NULL, CONSTRAINT "PK_dc22c2043e8f7513b637c461fcd" PRIMARY KEY ("id"))`);
		await queryRunner.query(`CREATE UNIQUE INDEX "IDX_ab0d0bff22a8337f3f666c332c" ON "contract_version" ("roleId") `);
		await queryRunner.query(`CREATE INDEX "IDX_fcb6f0c61d27e0542828d3e773" ON "contract_version" ("kind", "id") `);
		await queryRunner.query(`ALTER TABLE "contract_version" ADD CONSTRAINT "FK_ab0d0bff22a8337f3f666c332cf" FOREIGN KEY ("roleId") REFERENCES "role"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
	}

	async down(queryRunner) {
		await queryRunner.query(`ALTER TABLE "contract_version" DROP CONSTRAINT "FK_ab0d0bff22a8337f3f666c332cf"`);
		await queryRunner.query(`DROP TABLE "contract_version"`);
	}
}

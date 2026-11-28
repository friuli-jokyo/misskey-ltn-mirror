/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

async function alterNoteCopies(queryRunner, action) {
	const [{ copies }] = await queryRunner.query(`SELECT array_remove(ARRAY[to_regclass('note')::text, to_regclass('note_old')::text, to_regclass('note_p')::text], NULL) AS "copies"`);
	for (const copy of copies) {
		await queryRunner.query(`ALTER TABLE "${copy}" ${action}`);
	}

	const [state] = await queryRunner.query(`
		SELECT c.relkind = 'p' AS "partitioned",
			CASE WHEN c.relkind = 'p' THEN to_regclass('note_old')::text ELSE to_regclass('note_p')::text END AS "inactive",
			EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = c.oid AND t.tgname = 'note_sync') AS "synced"
		FROM pg_class c
		WHERE c.oid = 'note'::regclass
	`);
	if (state.inactive == null || !state.synced) return;

	const shadow = state.inactive;
	const fnName = state.partitioned ? 'note_sync_to_old' : 'note_sync_to_p';
	await queryRunner.query(`
		DO $$
		DECLARE
			cols text;
			conflict text;
		BEGIN
			SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum)
			INTO cols
			FROM pg_attribute
			WHERE attrelid = 'note'::regclass AND attnum > 0 AND NOT attisdropped;

			SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY k.ord)
			INTO conflict
			FROM pg_index i
			CROSS JOIN unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
			JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
			WHERE i.indrelid = '${shadow}'::regclass AND i.indisprimary;

			EXECUTE format($fn$
				CREATE OR REPLACE FUNCTION ${fnName}() RETURNS trigger AS $body$
				BEGIN
					IF TG_OP = 'INSERT' THEN
						EXECUTE 'INSERT INTO ${shadow} (%1$s) SELECT ($1).* ON CONFLICT (%2$s) DO NOTHING' USING NEW;
					ELSIF TG_OP = 'UPDATE' THEN
						EXECUTE 'UPDATE ${shadow} SET (%1$s) = ROW(($1).*) WHERE "id" = $2' USING NEW, NEW."id";
					ELSIF TG_OP = 'DELETE' THEN
						EXECUTE 'DELETE FROM ${shadow} WHERE "id" = $1' USING OLD."id";
					END IF;
					RETURN NULL;
				END;
				$body$ LANGUAGE plpgsql
			$fn$, cols, conflict);
		END $$
	`);
}

export class TextEmojiIds1792429514527 {
	name = 'TextEmojiIds1792429514527'

	async up(queryRunner) {
		await alterNoteCopies(queryRunner, `ADD "emojiIds" jsonb`);
		await queryRunner.query(`ALTER TABLE "user" ADD "emojiIds" jsonb`);
	}

	async down(queryRunner) {
		await queryRunner.query(`ALTER TABLE "user" DROP COLUMN "emojiIds"`);
		await alterNoteCopies(queryRunner, `DROP COLUMN "emojiIds"`);
	}
}

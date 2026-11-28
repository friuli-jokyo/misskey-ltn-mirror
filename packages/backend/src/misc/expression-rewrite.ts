/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

const legacyReactionPattern = '^:([A-Za-z0-9_+-]+)(?:@([A-Za-z0-9.-]+))?:$';

export function idReactionKeySql(keyExpr: string): string {
	return `(
		SELECT ':_' || "e"."id" || CASE WHEN "e"."host" IS NULL THEN '' ELSE '@' || "e"."host" END || ':' AS "newKey"
		FROM (SELECT regexp_match(${keyExpr}, '${legacyReactionPattern}') AS "m") AS "p"
		JOIN "emoji" "e" ON "p"."m" IS NOT NULL AND left("p"."m"[1], 1) <> '_' AND "e"."name" = "p"."m"[1] AND "e"."host" IS NOT DISTINCT FROM NULLIF("p"."m"[2], '.')
		ORDER BY "e"."id" DESC
		LIMIT 1
	)`;
}

function partitionRangeSql(column: string): string {
	return ` AND ${column} >= $4 AND (${column} < $5 OR $5 IS NULL)`;
}

export function emojiIdsFromNamesSql(table: string, hostColumn: string, partitionColumn: string | null = null): string {
	return `
		WITH batch AS (
			SELECT "id", "${hostColumn}" AS "host", "emojis" FROM "${table}"
			WHERE "id" > $1 AND "id" <= $2${partitionColumn != null ? partitionRangeSql(`"${partitionColumn}"`) : ''}
			ORDER BY "id"
			LIMIT $3
		), maps AS (
			SELECT "b"."id", coalesce(jsonb_object_agg("x"."name", "x"."emojiId") FILTER (WHERE "x"."name" IS NOT NULL), '{}'::jsonb) AS "map"
			FROM batch "b"
			LEFT JOIN LATERAL (
				SELECT DISTINCT ON ("e"."name") "e"."name", "e"."id" AS "emojiId"
				FROM "emoji" "e"
				WHERE "e"."name" = ANY("b"."emojis") AND "e"."host" IS NOT DISTINCT FROM "b"."host"
				ORDER BY "e"."name", "e"."id" DESC
			) "x" ON true
			WHERE cardinality("b"."emojis") > 0
			GROUP BY "b"."id"
		), upd AS (
			UPDATE "${table}" "t" SET "emojiIds" = "m"."map"
			FROM maps "m"
			WHERE "t"."id" = "m"."id" AND "t"."emojiIds" IS NULL${partitionColumn != null ? partitionRangeSql(`"t"."${partitionColumn}"`) : ''}
		)
		SELECT max("id") AS "maxId" FROM batch
	`;
}

export const noteReactionKeysSql = `
	WITH batch AS (
		SELECT "id" FROM "note"
		WHERE "id" > $1 AND "id" <= $2${partitionRangeSql('"id"')}
		ORDER BY "id"
		LIMIT $3
	), targets AS (
		SELECT "n"."id", "n"."reactions", "n"."reactionAndUserPairCache"
		FROM "note" "n"
		WHERE "n"."id" IN (SELECT "id" FROM batch)${partitionRangeSql('"n"."id"')}
			AND (
				EXISTS (SELECT 1 FROM jsonb_object_keys("n"."reactions") AS "k" WHERE "k" ~ '${legacyReactionPattern}' AND "k" !~ '^:_')
				OR EXISTS (SELECT 1 FROM unnest("n"."reactionAndUserPairCache") AS "v" WHERE split_part("v", '/', 2) ~ '${legacyReactionPattern}' AND split_part("v", '/', 2) !~ '^:_')
			)
		FOR UPDATE
	), new_reactions AS (
		SELECT "t"."id", jsonb_object_agg("r"."key", "r"."count") AS "reactions"
		FROM targets "t", LATERAL (
			SELECT coalesce(${idReactionKeySql('"e"."key"')}, "e"."key") AS "key", sum("e"."value"::int) AS "count"
			FROM jsonb_each_text("t"."reactions") AS "e"
			GROUP BY 1
		) "r"
		GROUP BY "t"."id"
	), new_pairs AS (
		SELECT "t"."id", coalesce(array_agg(split_part("p"."v", '/', 1) || '/' || coalesce(${idReactionKeySql('split_part("p"."v", \'/\', 2)')}, split_part("p"."v", '/', 2)) ORDER BY "p"."ord") FILTER (WHERE "p"."v" IS NOT NULL), '{}') AS "pairs"
		FROM targets "t"
		LEFT JOIN LATERAL unnest("t"."reactionAndUserPairCache") WITH ORDINALITY AS "p"("v", "ord") ON true
		GROUP BY "t"."id"
	), upd AS (
		UPDATE "note" "n" SET
			"reactions" = coalesce("nr"."reactions", '{}'::jsonb),
			"reactionAndUserPairCache" = "np"."pairs"
		FROM targets "t"
		LEFT JOIN new_reactions "nr" ON "nr"."id" = "t"."id"
		LEFT JOIN new_pairs "np" ON "np"."id" = "t"."id"
		WHERE "n"."id" = "t"."id"${partitionRangeSql('"n"."id"')}
	)
	SELECT max("id") AS "maxId" FROM batch
`;

export const noteReactionRowsSql = `
	WITH batch AS (
		SELECT "id", "noteId", "reaction" FROM "note_reaction"
		WHERE "id" > $1 AND "id" <= $2${partitionRangeSql('"noteId"')}
		ORDER BY "id"
		LIMIT $3
	), mapped AS (
		SELECT "b"."id", "b"."noteId", ${idReactionKeySql('"b"."reaction"')} AS "newKey"
		FROM batch "b"
		WHERE "b"."reaction" !~ '^:_'
	), upd AS (
		UPDATE "note_reaction" "r" SET "reaction" = "m"."newKey"
		FROM mapped "m"
		WHERE "r"."id" = "m"."id" AND "r"."noteId" = "m"."noteId" AND "m"."newKey" IS NOT NULL${partitionRangeSql('"r"."noteId"')}
	)
	SELECT max("id") AS "maxId" FROM batch
`;

export type TextEmojiIdsTarget = {
	table: string;
	columns: string[];
	arrayColumns?: string[];
	jsonColumns?: string[];
	remoteHostSql?: string;
};

export const textEmojiIdsTargets: TextEmojiIdsTarget[] = [
	{ table: 'chat_message', columns: ['text'], remoteHostSql: '(SELECT "u"."host" FROM "user" "u" WHERE "u"."id" = "t"."fromUserId")' },
	{ table: 'channel', columns: ['name', 'description'] },
	{ table: 'clip', columns: ['name', 'description'] },
	{ table: 'page', columns: ['title', 'summary'], jsonColumns: ['content'] },
	{ table: 'gallery_post', columns: ['title', 'description'] },
	{ table: 'flash', columns: ['title', 'summary'] },
	{ table: 'abuse_user_report', columns: ['comment'], remoteHostSql: '"t"."reporterHost"' },
	{ table: 'announcement', columns: ['title', 'text'] },
	{ table: 'note_draft', columns: ['text', 'cw'], arrayColumns: ['pollChoices'] },
];

export function collectPageContentTexts(content: unknown): string[] {
	const texts: string[] = [];
	const walk = (blocks: unknown) => {
		if (!Array.isArray(blocks)) return;
		for (const block of blocks) {
			if (typeof block !== 'object' || block === null) continue;
			if ('text' in block && typeof block.text === 'string') texts.push(block.text);
			if ('title' in block && typeof block.title === 'string') texts.push(block.title);
			if ('children' in block) walk(block.children);
		}
	};
	walk(content);
	return texts;
}

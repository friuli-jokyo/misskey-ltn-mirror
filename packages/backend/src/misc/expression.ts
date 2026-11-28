/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { In, IsNull } from 'typeorm';
import { MiEmoji } from '@/models/Emoji.js';
import { MiExpression } from '@/models/Expression.js';
import { MiExpressionPackVersionItem } from '@/models/ExpressionPackVersionItem.js';
import type { MiExpressionPack } from '@/models/ExpressionPack.js';
import type { ExpressionPackVersionStatus, MiExpressionPackVersion } from '@/models/ExpressionPackVersion.js';
import type { MiUser } from '@/models/User.js';
import type { DataSource, EntityManager } from 'typeorm';

const codeRegexp = /^[a-zA-Z0-9_+-]{1,128}$/;
const reservedCodeRegexp = /^_|_\d+$/;

export function isValidExpressionCode(code: string): boolean {
	return codeRegexp.test(code) && !reservedCodeRegexp.test(code);
}

export type EmojiPlacement = {
	packId: MiExpressionPack['id'];
	packName: string;
	packUserId: MiUser['id'] | null;
	versionId: MiExpressionPackVersion['id'];
	versionStatus: ExpressionPackVersionStatus;
	isCurrent: boolean;
	code: string;
	aliases: string[];
	license: string | null;
	revoked: boolean;
};

/**
 * 絵文字ごとに、載っている版を 1 つ選ぶ SQL。パックの現在の版に載っていればその版を、なければ番号が最も大きい版を選ぶ
 */
export function emojiPlacementsSql(condition = 'TRUE'): string {
	return `
		SELECT DISTINCT ON ("ve"."emojiId")
			"ve"."emojiId", "ve"."code", "ve"."aliases", "i"."license",
			"v"."id" AS "versionId", "v"."status" AS "versionStatus",
			"p"."id" AS "packId", "p"."name" AS "packName", "p"."userId" AS "packUserId",
			coalesce("p"."currentVersionId" = "v"."id", false) AS "isCurrent",
			"x"."revokedAt" IS NOT NULL AS "revoked"
		FROM "expression_pack_version_emoji" "ve"
		JOIN "expression_pack_version_item" "i" ON "i"."versionId" = "ve"."versionId" AND "i"."expressionId" = "ve"."emojiId"
		JOIN "expression_pack_version" "v" ON "v"."id" = "ve"."versionId"
		JOIN "expression_pack" "p" ON "p"."id" = "v"."packId"
		JOIN "expression" "x" ON "x"."id" = "ve"."emojiId"
		WHERE ${condition}
		ORDER BY "ve"."emojiId", coalesce("p"."currentVersionId" = "v"."id", false) DESC, "v"."number" DESC
	`;
}

export async function fetchEmojiPlacements(db: DataSource | EntityManager, ids: MiEmoji['id'][]): Promise<Map<MiEmoji['id'], EmojiPlacement>> {
	if (ids.length === 0) return new Map();
	const rows: (EmojiPlacement & { emojiId: MiEmoji['id'] })[] = await db.query(emojiPlacementsSql('"ve"."emojiId" = ANY($1)'), [ids]);
	return new Map(rows.map(({ emojiId, ...placement }) => [emojiId, placement]));
}

export async function insertEmojiExpression(db: DataSource | EntityManager, emoji: Partial<MiEmoji> & Pick<MiEmoji, 'id' | 'name' | 'host' | 'originalUrl'>, isLegacy = false): Promise<MiEmoji> {
	return await db.transaction(async em => {
		await em.insert(MiExpression, { id: emoji.id, kind: 'emoji', isLegacy });
		await em.insert(MiEmoji, emoji);
		return await em.findOneByOrFail(MiEmoji, { id: emoji.id });
	});
}

export async function deleteEmojiExpressions(db: DataSource | EntityManager, ids: MiEmoji['id'][]): Promise<void> {
	if (ids.length === 0) return;
	await db.transaction(async em => {
		await em.delete(MiEmoji, { id: In(ids) });
		const referenced = new Set((await em.find(MiExpressionPackVersionItem, {
			select: { expressionId: true },
			where: { expressionId: In(ids) },
		})).map(x => x.expressionId));
		const unreferenced = ids.filter(id => !referenced.has(id));
		if (unreferenced.length > 0) await em.delete(MiExpression, { id: In(unreferenced) });
		if (referenced.size > 0) await em.update(MiExpression, { id: In([...referenced]), revokedAt: IsNull() }, { revokedAt: new Date() });
	});
}

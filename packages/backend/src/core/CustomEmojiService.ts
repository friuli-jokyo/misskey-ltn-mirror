/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import * as mfm from 'mfm-js';
import * as Redis from 'ioredis';
import { DataSource, In, IsNull } from 'typeorm';
import { EmojiEntityService } from '@/core/entities/EmojiEntityService.js';
import { GlobalEventService } from '@/core/GlobalEventService.js';
import { IdService } from '@/core/IdService.js';
import { ModerationLogService } from '@/core/ModerationLogService.js';
import { UtilityService } from '@/core/UtilityService.js';
import { bindThis } from '@/decorators.js';
import { DI } from '@/di-symbols.js';
import { MemoryKVCache, RedisKVCache, RedisSingleCache } from '@/misc/cache.js';
import { sqlLikeEscape } from '@/misc/sql-like-escape.js';
import { deleteEmojiExpressions, emojiPlacementsSql, fetchEmojiPlacements, insertEmojiExpression, isValidExpressionCode } from '@/misc/expression.js';
import { extractCustomEmojisFromMfm } from '@/misc/extract-custom-emojis-from-mfm.js';
import { MiEmoji } from '@/models/Emoji.js';
import { MiExpressionCode } from '@/models/ExpressionCode.js';
import { MiExpressionPack } from '@/models/ExpressionPack.js';
import { MiExpressionPackVersion } from '@/models/ExpressionPackVersion.js';
import { MiExpressionPackVersionEmoji } from '@/models/ExpressionPackVersionEmoji.js';
import { MiExpressionPackVersionItem } from '@/models/ExpressionPackVersionItem.js';
import type { ExpressionPackService } from '@/core/ExpressionPackService.js';
import type { ExpressionReviewService } from '@/core/ExpressionReviewService.js';
import type { EmojiPlacement } from '@/misc/expression.js';
import type { EmojisRepository, MiMeta, MiRole, MiUser } from '@/models/_.js';
import type { Serialized } from '@/types.js';
import type { EntityManager } from 'typeorm';

const parseEmojiStrRegexp = /^([-\w]+)(?:@([\w.-]+))?$/;

export type EmojiContent = {
	name: string;
	category: string | null;
	aliases: string[];
	license: string | null;
};

export type CustomEmojiContentError =
	| 'SAME_NAME_EMOJI_EXISTS'
	| 'INVALID_EXPRESSION_CODE'
	| 'EXPRESSION_CATEGORY_IS_PACK'
	| 'EXPRESSION_NOT_IN_CURRENT_VERSION';

export type CustomEmojiBulkEditError = Exclude<CustomEmojiContentError, 'SAME_NAME_EMOJI_EXISTS' | 'INVALID_EXPRESSION_CODE'>;

type EmojiContentEdit = {
	emoji: MiEmoji;
	placement: EmojiPlacement | null;
	before: EmojiContent;
	content: EmojiContent;
};

export const fetchEmojisHostTypes = [
	'local',
	'remote',
	'all',
] as const;
export type FetchEmojisHostTypes = typeof fetchEmojisHostTypes[number];
export const fetchEmojisSortKeys = [
	'+id',
	'-id',
	'+updatedAt',
	'-updatedAt',
	'+name',
	'-name',
	'+host',
	'-host',
	'+uri',
	'-uri',
	'+publicUrl',
	'-publicUrl',
	'+type',
	'-type',
	'+aliases',
	'-aliases',
	'+category',
	'-category',
	'+license',
	'-license',
	'+isSensitive',
	'-isSensitive',
	'+localOnly',
	'-localOnly',
	'+roleIdsThatCanBeUsedThisEmojiAsReaction',
	'-roleIdsThatCanBeUsedThisEmojiAsReaction',
] as const;
export type FetchEmojisSortKeys = typeof fetchEmojisSortKeys[number];

@Injectable()
export class CustomEmojiService implements OnApplicationShutdown {
	private emojisCache: MemoryKVCache<MiEmoji | null>;
	private emojisByIdCache: MemoryKVCache<MiEmoji | null>;
	public localEmojisCache: RedisSingleCache<Map<string, MiEmoji>>;
	private systemPackEmojiCodesCache: RedisSingleCache<Map<string, MiEmoji['id']>>;
	private userEmojiCodesCache: RedisKVCache<Map<string, MiEmoji['id']>>;

	constructor(
		@Inject(DI.db)
		private db: DataSource,
		@Inject(DI.meta)
		private meta: MiMeta,
		@Inject(DI.redis)
		private redisClient: Redis.Redis,
		@Inject(DI.emojisRepository)
		private emojisRepository: EmojisRepository,
		private utilityService: UtilityService,
		private idService: IdService,
		private emojiEntityService: EmojiEntityService,
		private moderationLogService: ModerationLogService,
		private globalEventService: GlobalEventService,
		private moduleRef: ModuleRef,
	) {
		this.emojisCache = new MemoryKVCache<MiEmoji | null>(1000 * 60 * 60 * 12); // 12h
		this.emojisByIdCache = new MemoryKVCache<MiEmoji | null>(1000 * 60 * 30);

		this.systemPackEmojiCodesCache = new RedisSingleCache<Map<string, MiEmoji['id']>>(this.redisClient, 'systemPackEmojiCodes', {
			lifetime: 1000 * 60 * 30,
			memoryCacheLifetime: 1000 * 60 * 3,
			fetcher: () => this.fetchSystemPackEmojiCodes(),
			toRedisConverter: (value) => JSON.stringify(Array.from(value.entries())),
			fromRedisConverter: (value) => new Map(JSON.parse(value)),
		});

		this.userEmojiCodesCache = new RedisKVCache<Map<string, MiEmoji['id']>>(this.redisClient, 'userEmojiCodes', {
			lifetime: 1000 * 60 * 30,
			memoryCacheLifetime: 1000 * 60,
			fetcher: (userId) => this.fetchUserEmojiCodes(userId),
			toRedisConverter: (value) => JSON.stringify(Array.from(value.entries())),
			fromRedisConverter: (value) => new Map(JSON.parse(value)),
		});

		this.localEmojisCache = new RedisSingleCache<Map<string, MiEmoji>>(this.redisClient, 'localEmojis', {
			lifetime: 1000 * 60 * 30, // 30m
			memoryCacheLifetime: 1000 * 60 * 3, // 3m
			fetcher: () => this.emojisRepository.find({ where: { host: IsNull() } }).then(emojis => new Map(emojis.map(emoji => [emoji.name, emoji]))),
			toRedisConverter: (value) => JSON.stringify(Array.from(value.values())),
			fromRedisConverter: (value) => {
				return new Map(JSON.parse(value).map((x: Serialized<MiEmoji>) => [x.name, {
					...x,
					updatedAt: x.updatedAt ? new Date(x.updatedAt) : null,
				}]));
			},
		});
	}

	private get expressionPackService(): ExpressionPackService {
		return this.moduleRef.get('ExpressionPackService', { strict: false });
	}

	private get expressionReviewService(): ExpressionReviewService {
		return this.moduleRef.get('ExpressionReviewService', { strict: false });
	}

	/**
	 * 管理画面で扱う名前・カテゴリ・エイリアス・ライセンス。利用者のパックに載っている絵文字は、パックの code・パック名・パック側の値になる
	 */
	@bindThis
	public contentOf(emoji: MiEmoji, placement: EmojiPlacement | null): EmojiContent {
		if (placement?.packUserId != null) {
			return { name: placement.code, category: placement.packName, aliases: placement.aliases, license: placement.license };
		}
		return { name: emoji.name, category: emoji.category, aliases: emoji.aliases, license: emoji.license };
	}

	@bindThis
	private async checkContent(edit: EmojiContentEdit): Promise<CustomEmojiContentError | null> {
		const { emoji, placement, before, content } = edit;
		const nameChanged = content.name !== before.name;
		const categoryChanged = (content.category ?? '') !== (before.category ?? '');
		const changed = nameChanged || categoryChanged || content.license !== before.license
			|| content.aliases.length !== before.aliases.length || content.aliases.some((x, i) => x !== before.aliases[i]);
		if (!changed) return null;

		if (placement?.packUserId != null) {
			if (categoryChanged) return 'EXPRESSION_CATEGORY_IS_PACK';
			if (!placement.isCurrent) return 'EXPRESSION_NOT_IN_CURRENT_VERSION';
			if (nameChanged) {
				if (!isValidExpressionCode(content.name)) return 'INVALID_EXPRESSION_CODE';
				if (await this.db.getRepository(MiExpressionPackVersionEmoji).existsBy({ versionId: placement.versionId, code: content.name })) return 'SAME_NAME_EMOJI_EXISTS';
			}
		} else if (emoji.host == null && nameChanged) {
			if (await this.checkDuplicate(content.name)) return 'SAME_NAME_EMOJI_EXISTS';
		}

		return null;
	}

	@bindThis
	private async writeContent(em: EntityManager, edit: EmojiContentEdit): Promise<void> {
		const { emoji, placement, before, content } = edit;

		if (placement?.packUserId != null) {
			await em.update(MiExpressionPackVersionEmoji, { versionId: placement.versionId, emojiId: emoji.id }, { code: content.name, aliases: content.aliases });
			await em.update(MiExpressionPackVersionItem, { versionId: placement.versionId, expressionId: emoji.id }, { license: content.license });
			if (content.name !== before.name) await em.delete(MiExpressionCode, { packId: placement.packId, packCode: before.name });
			await em.update(MiEmoji, emoji.id, { updatedAt: new Date(), license: content.license });
			return;
		}

		await em.update(MiEmoji, emoji.id, { updatedAt: new Date(), ...content });
		if (emoji.host == null && placement?.isCurrent) {
			await this.placeInSystemPack(em, emoji.id, content, placement);
		}
	}

	@bindThis
	private async afterContentsWritten(edits: EmojiContentEdit[]): Promise<void> {
		for (const { emoji } of edits) this.emojisByIdCache.delete(emoji.id);
		this.refreshLocalEmojiCaches();

		const recodedPackIds = new Set<string>();
		for (const { placement, before, content } of edits) {
			if (placement?.packUserId != null && content.name !== before.name) recodedPackIds.add(placement.packId);
		}
		for (const packId of recodedPackIds) {
			await this.expressionPackService.assignCodesForSubscribers(packId);
		}
	}

	/**
	 * システムのパックのうち、カテゴリと同じ名前のパックの現在の版に載せる。版が無ければ作る
	 */
	@bindThis
	private async placeInSystemPack(em: EntityManager, emojiId: MiEmoji['id'], content: EmojiContent, from: EmojiPlacement | null): Promise<void> {
		const packName = content.category ?? '';
		const versionId = from != null && from.packName === packName ? from.versionId : await this.systemPackVersionFor(em, packName);

		const item = from != null ? await em.findOneBy(MiExpressionPackVersionItem, { versionId: from.versionId, expressionId: emojiId }) : null;
		if (from != null && from.versionId !== versionId) {
			await em.delete(MiExpressionPackVersionEmoji, { versionId: from.versionId, emojiId });
			await em.delete(MiExpressionPackVersionItem, { versionId: from.versionId, expressionId: emojiId });
		}

		// 表示を止めた絵文字の code は空ける
		await em.query(`
			DELETE FROM "expression_pack_version_emoji" "ve" USING "expression" "x"
			WHERE "ve"."versionId" = $1 AND "ve"."code" = $2 AND "ve"."emojiId" <> $3 AND "x"."id" = "ve"."emojiId" AND "x"."revokedAt" IS NOT NULL
		`, [versionId, content.name, emojiId]);

		await em.upsert(MiExpressionPackVersionItem, { versionId, expressionId: emojiId, name: content.name, description: item?.description ?? null, license: content.license }, ['versionId', 'expressionId']);
		await em.upsert(MiExpressionPackVersionEmoji, { versionId, emojiId, code: content.name, aliases: content.aliases }, ['versionId', 'emojiId']);
	}

	@bindThis
	private async systemPackVersionFor(em: EntityManager, name: string): Promise<MiExpressionPackVersion['id']> {
		await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`expression_system_pack:${name}`]);

		const pack = await em.findOne(MiExpressionPack, {
			where: { userId: IsNull(), autoSubscribe: true, name },
			order: { currentVersionId: { direction: 'ASC', nulls: 'LAST' }, id: 'ASC' },
		});
		if (pack?.currentVersionId != null) return pack.currentVersionId;

		const now = new Date();
		const packId = pack?.id ?? this.idService.gen();
		if (pack == null) {
			await em.insert(MiExpressionPack, { id: packId, updatedAt: now, userId: null, name, description: null, currentVersionId: null, autoSubscribe: true });
		}

		const [{ max }]: { max: number | null }[] = await em.query('SELECT max("number") AS "max" FROM "expression_pack_version" WHERE "packId" = $1', [packId]);
		const versionId = this.idService.gen();
		await em.insert(MiExpressionPackVersion, { id: versionId, packId, number: (max ?? 0) + 1, status: 'approved', statusChangedAt: now, updatedAt: now, approvedAt: now, nominatorId: null });
		await em.update(MiExpressionPack, packId, { currentVersionId: versionId, updatedAt: now });
		return versionId;
	}

	@bindThis
	private async editContents(ids: MiEmoji['id'][], change: (content: EmojiContent) => Partial<Omit<EmojiContent, 'name'>>): Promise<CustomEmojiBulkEditError | null> {
		const emojis = await this.emojisRepository.findBy({ id: In(ids) });
		const placements = await fetchEmojiPlacements(this.db, emojis.filter(x => x.host == null).map(x => x.id));
		const edits = emojis.map(emoji => {
			const placement = placements.get(emoji.id) ?? null;
			const before = this.contentOf(emoji, placement);
			return { emoji, placement, before, content: { ...before, ...change(before) } };
		});

		for (const edit of edits) {
			const error = await this.checkContent(edit);
			if (error === 'SAME_NAME_EMOJI_EXISTS' || error === 'INVALID_EXPRESSION_CODE') throw new Error('bulk edits never rename emojis');
			if (error != null) return error;
		}

		await this.db.transaction(async em => {
			for (const edit of edits) await this.writeContent(em, edit);
		});
		await this.afterContentsWritten(edits);

		this.globalEventService.publishBroadcastStream('emojiUpdated', {
			emojis: await this.emojiEntityService.packDetailedMany(await this.emojisRepository.findBy({
				id: In(ids),
				hidden: false,
			})),
		});

		return null;
	}

	@bindThis
	public async add(data: {
		originalUrl: string;
		publicUrl: string;
		fileType: string;
		name: string;
		category: string | null;
		aliases: string[];
		host: string | null;
		license: string | null;
		isSensitive: boolean;
		localOnly: boolean;
		hidden: boolean;
		conspicuousScale: number;
		roleIdsThatCanBeUsedThisEmojiAsReaction: MiRole['id'][];
	}, moderator?: MiUser): Promise<MiEmoji> {
		const emoji = await this.db.transaction(async em => {
			const emoji = await insertEmojiExpression(em, {
				id: this.idService.gen(),
				updatedAt: new Date(),
				name: data.name,
				category: data.category,
				host: data.host,
				aliases: data.aliases,
				originalUrl: data.originalUrl,
				publicUrl: data.publicUrl,
				type: data.fileType,
				license: data.license,
				isSensitive: data.isSensitive,
				localOnly: data.localOnly,
				hidden: data.hidden,
				conspicuousScale: data.conspicuousScale,
				roleIdsThatCanBeUsedThisEmojiAsReaction: data.roleIdsThatCanBeUsedThisEmojiAsReaction,
			}, data.host == null);

			if (data.host == null) {
				await this.placeInSystemPack(em, emoji.id, { name: data.name, category: data.category, aliases: data.aliases, license: data.license }, null);
			}

			return emoji;
		});

		if (data.host == null) {
			this.refreshLocalEmojiCaches();

			if (!data.hidden) {
				this.globalEventService.publishBroadcastStream('emojiAdded', {
					emoji: await this.emojiEntityService.packDetailed(emoji.id),
				});
			}

			if (moderator) {
				this.moderationLogService.log(moderator, 'addCustomEmoji', {
					emojiId: emoji.id,
					emoji: emoji,
				});
			}
		}

		return emoji;
	}

	@bindThis
	public async update(data: (
		{ id: MiEmoji['id'], name?: string; } | { name: string; id?: MiEmoji['id'], }
		) & {
		originalUrl?: string;
		publicUrl?: string;
		fileType?: string;
		category?: string | null;
		aliases?: string[];
		license?: string | null;
		isSensitive?: boolean;
		localOnly?: boolean;
		hidden?: boolean;
		conspicuousScale?: number;
		roleIdsThatCanBeUsedThisEmojiAsReaction?: MiRole['id'][];
	}, moderator?: MiUser): Promise<
		null
		| 'NO_SUCH_EMOJI'
		| CustomEmojiContentError
	> {
		const emoji = data.id
			? await this.getEmojiById(data.id)
			: await this.getEmojiByName(data.name!);
		if (emoji === null) return 'NO_SUCH_EMOJI';
		const id = emoji.id;

		const placement = emoji.host == null ? (await fetchEmojiPlacements(this.db, [emoji.id])).get(emoji.id) ?? null : null;
		const before = this.contentOf(emoji, placement);
		const edit: EmojiContentEdit = {
			emoji,
			placement,
			before,
			content: {
				// IDと絵文字名が両方指定されている場合は絵文字名の変更を行う
				name: data.id && data.name ? data.name : before.name,
				category: data.category !== undefined ? data.category : before.category,
				aliases: data.aliases ?? before.aliases,
				license: data.license !== undefined ? data.license : before.license,
			},
		};

		const error = await this.checkContent(edit);
		if (error != null) return error;

		await this.db.transaction(async em => {
			await this.writeContent(em, edit);
			await em.update(MiEmoji, emoji.id, {
				updatedAt: new Date(),
				isSensitive: data.isSensitive,
				localOnly: data.localOnly,
				hidden: data.hidden,
				conspicuousScale: data.conspicuousScale,
				originalUrl: data.originalUrl,
				publicUrl: data.publicUrl,
				type: data.fileType,
				roleIdsThatCanBeUsedThisEmojiAsReaction: data.roleIdsThatCanBeUsedThisEmojiAsReaction ?? undefined,
			});
		});

		await this.afterContentsWritten([edit]);

		const packed = await this.emojiEntityService.packDetailed(emoji.id);

		if (emoji.name === data.name && !emoji.hidden && !data.hidden) {
			this.globalEventService.publishBroadcastStream('emojiUpdated', {
				emojis: [packed],
			});
		} else {
			if (!emoji.hidden) {
				this.globalEventService.publishBroadcastStream('emojiDeleted', {
					emojis: [await this.emojiEntityService.packDetailed(emoji)],
				});
			}
			if (!data.hidden) {
				this.globalEventService.publishBroadcastStream('emojiAdded', {
					emoji: packed,
				});
			}
		}

		if (moderator) {
			const updated = await this.emojisRepository.findOneByOrFail({ id: id });
			const inUserPack = placement?.packUserId != null;
			this.moderationLogService.log(moderator, 'updateCustomEmoji', {
				emojiId: emoji.id,
				before: inUserPack ? { ...emoji, expression: before } : emoji,
				after: inUserPack ? { ...updated, expression: edit.content } : updated,
			});
		}
		return null;
	}

	@bindThis
	public async addAliasesBulk(ids: MiEmoji['id'][], aliases: string[]): Promise<CustomEmojiBulkEditError | null> {
		return await this.editContents(ids, content => ({ aliases: [...new Set(content.aliases.concat(aliases))] }));
	}

	@bindThis
	public async setAliasesBulk(ids: MiEmoji['id'][], aliases: string[]): Promise<CustomEmojiBulkEditError | null> {
		return await this.editContents(ids, () => ({ aliases }));
	}

	@bindThis
	public async removeAliasesBulk(ids: MiEmoji['id'][], aliases: string[]): Promise<CustomEmojiBulkEditError | null> {
		return await this.editContents(ids, content => ({ aliases: content.aliases.filter(x => !aliases.includes(x)) }));
	}

	@bindThis
	public async setCategoryBulk(ids: MiEmoji['id'][], category: string | null): Promise<CustomEmojiBulkEditError | null> {
		return await this.editContents(ids, () => ({ category }));
	}

	@bindThis
	public async setLicenseBulk(ids: MiEmoji['id'][], license: string | null): Promise<CustomEmojiBulkEditError | null> {
		return await this.editContents(ids, () => ({ license }));
	}

	/**
	 * 利用者のパックに載ったことのある絵文字は、審査の手続きを通して版を差し戻してから消す
	 */
	@bindThis
	private async deleteOne(emoji: MiEmoji, placement: EmojiPlacement | null, moderator?: MiUser): Promise<void> {
		if (placement?.packUserId != null) {
			if (moderator == null) throw new Error('a moderator is required to delete an expression in a user pack');
			await this.expressionReviewService.delete(moderator, emoji.id);
		} else {
			await deleteEmojiExpressions(this.db, [emoji.id]);
		}
		this.emojisByIdCache.delete(emoji.id);
	}

	@bindThis
	public async delete(id: MiEmoji['id'], moderator?: MiUser) {
		const emoji = await this.emojisRepository.findOneByOrFail({ id: id });
		const placement = (await fetchEmojiPlacements(this.db, [emoji.id])).get(emoji.id) ?? null;

		await this.deleteOne(emoji, placement, moderator);

		this.refreshLocalEmojiCaches();

		if (!emoji.hidden) {
			this.globalEventService.publishBroadcastStream('emojiDeleted', {
				emojis: [await this.emojiEntityService.packDetailed(emoji)],
			});
		}

		if (moderator) {
			this.moderationLogService.log(moderator, 'deleteCustomEmoji', {
				emojiId: emoji.id,
				emoji: emoji,
			});
		}
	}

	@bindThis
	public async deleteBulk(ids: MiEmoji['id'][], moderator?: MiUser) {
		const emojis = await this.emojisRepository.findBy({
			id: In(ids),
		});
		const placements = await fetchEmojiPlacements(this.db, emojis.map(x => x.id));

		for (const emoji of emojis) {
			await this.deleteOne(emoji, placements.get(emoji.id) ?? null, moderator);

			if (moderator) {
				this.moderationLogService.log(moderator, 'deleteCustomEmoji', {
					emojiId: emoji.id,
					emoji: emoji,
				});
			}
		}

		this.refreshLocalEmojiCaches();

		this.globalEventService.publishBroadcastStream('emojiDeleted', {
			emojis: await this.emojiEntityService.packDetailedMany(emojis.filter(x => !x.hidden)),
		});
	}

	@bindThis
	private refreshLocalEmojiCaches(): void {
		this.localEmojisCache.refresh();
		this.systemPackEmojiCodesCache.refresh();
	}

	@bindThis
	private async fetchSystemPackEmojiCodes(): Promise<Map<string, MiEmoji['id']>> {
		const rows: { code: string; emojiId: string }[] = await this.db.query(`
			SELECT "ve"."code", "ve"."emojiId"
			FROM "expression_pack" "p"
			JOIN "expression_pack_version_emoji" "ve" ON "ve"."versionId" = "p"."currentVersionId"
			JOIN "expression" "x" ON "x"."id" = "ve"."emojiId"
			WHERE "p"."autoSubscribe" AND "x"."revokedAt" IS NULL
			ORDER BY "p"."id"
		`);
		const map = new Map<string, MiEmoji['id']>();
		for (const row of rows) {
			if (!map.has(row.code)) map.set(row.code, row.emojiId);
		}

		if (this.meta.legacyEmojisWithdrawn) return map;

		const legacy: { name: string; id: string }[] = await this.db.query(`
			SELECT "e"."name", "e"."id"
			FROM "emoji" "e"
			JOIN "expression" "x" ON "x"."id" = "e"."id"
			WHERE "e"."host" IS NULL AND "x"."revokedAt" IS NULL
				AND NOT EXISTS (SELECT 1 FROM "expression_pack_version_item" "i" WHERE "i"."expressionId" = "e"."id")
			ORDER BY "e"."id"
		`);
		for (const row of legacy) {
			if (!map.has(row.name)) map.set(row.name, row.id);
		}

		return map;
	}

	@bindThis
	private async fetchUserEmojiCodes(userId: MiUser['id']): Promise<Map<string, MiEmoji['id']>> {
		const rows: { userCode: string; emojiId: string }[] = await this.db.query(`
			SELECT "c"."userCode", "ve"."emojiId"
			FROM "expression_code" "c"
			JOIN "expression_pack_subscription" "s" ON "s"."userId" = "c"."userId" AND "s"."packId" = "c"."packId"
			JOIN "expression_pack" "p" ON "p"."id" = "c"."packId"
			JOIN "expression_pack_version_emoji" "ve" ON "ve"."versionId" = "p"."currentVersionId" AND "ve"."code" = "c"."packCode"
			JOIN "expression" "x" ON "x"."id" = "ve"."emojiId"
			WHERE "c"."userId" = $1 AND "x"."revokedAt" IS NULL
		`, [userId]);
		return new Map(rows.map(row => [row.userCode, row.emojiId]));
	}

	@bindThis
	public forgetEmoji(emojiId: MiEmoji['id']): void {
		this.emojisByIdCache.delete(emojiId);
		this.systemPackEmojiCodesCache.refresh();
	}

	@bindThis
	public async refreshAutoSubscribedEmojiCodes(): Promise<void> {
		await this.systemPackEmojiCodesCache.refresh();
	}

	@bindThis
	public async refreshUserEmojiCodes(userId: MiUser['id']): Promise<void> {
		await this.userEmojiCodesCache.delete(userId);
	}

	@bindThis
	public async getAutoSubscribedEmojiCodes(): Promise<Map<string, MiEmoji['id']>> {
		return new Map(await this.systemPackEmojiCodesCache.fetch());
	}

	@bindThis
	public async getUsableEmojiCodes(userId: MiUser['id'] | null): Promise<Map<string, MiEmoji['id']>> {
		const map = await this.getAutoSubscribedEmojiCodes();
		if (userId == null) return map;

		for (const [code, id] of await this.userEmojiCodesCache.fetch(userId)) {
			map.set(code, id);
		}

		return map;
	}

	@bindThis
	public async isInCurrentVersion(emojiId: MiEmoji['id']): Promise<boolean> {
		const [row]: { current: boolean; packed: boolean }[] = await this.db.query(`
			SELECT
				EXISTS (SELECT 1 FROM "expression_pack" "p" JOIN "expression_pack_version_item" "i" ON "i"."versionId" = "p"."currentVersionId" WHERE "i"."expressionId" = $1) AS "current",
				EXISTS (SELECT 1 FROM "expression_pack_version_item" "i" WHERE "i"."expressionId" = $1) AS "packed"
		`, [emojiId]);
		if (row.current) return true;
		if (row.packed || this.meta.legacyEmojisWithdrawn) return false;
		return Array.from((await this.localEmojisCache.fetch()).values()).some(x => x.id === emojiId);
	}

	@bindThis
	public async resolveEmojiCodes(userId: MiUser['id'] | null, codes: string[]): Promise<Record<string, MiEmoji['id']>> {
		const res: Record<string, MiEmoji['id']> = {};
		if (codes.length === 0) return res;

		const usable = await this.getUsableEmojiCodes(userId);
		const usableIds = new Set(usable.values());

		for (const code of codes) {
			const id = usable.get(code) ?? (code.startsWith('_') && usableIds.has(code.slice(1)) ? code.slice(1) : undefined);
			if (id != null) res[code] = id;
		}

		return res;
	}

	@bindThis
	public async resolveTextEmojiIds(userId: MiUser['id'] | null, texts: (string | null | undefined)[]): Promise<Record<string, MiEmoji['id']>> {
		const codes = new Set<string>();
		for (const text of texts) {
			if (text == null || text === '') continue;
			for (const code of extractCustomEmojisFromMfm(mfm.parse(text))) codes.add(code);
		}
		return await this.resolveEmojiCodes(userId, [...codes]);
	}

	@bindThis
	public async packEmojiIds(emojiIds: Record<string, MiEmoji['id']> | null): Promise<Record<string, string> | undefined> {
		if (emojiIds == null) return undefined;
		return await this.populateEmojiIds(emojiIds);
	}

	@bindThis
	public async populateEmojiIds(emojiIds: Record<string, MiEmoji['id']>): Promise<Record<string, string>> {
		const emojis = await this.getEmojisByIds(Object.values(emojiIds));
		const res: Record<string, string> = {};
		for (const [code, id] of Object.entries(emojiIds)) {
			const emoji = emojis.get(id);
			const url = emoji != null ? this.absoluteEmojiUrl(emoji) : null;
			if (url != null) res[code] = url;
		}
		return res;
	}

	@bindThis
	private absoluteEmojiUrl(emoji: MiEmoji): string | null {
		const url = emoji.publicUrl || emoji.originalUrl;
		return /^https?:\/\//i.test(url) ? url : null;
	}

	@bindThis
	public async populateTextEmojis(entity: { emojis: string[]; emojiIds: Record<string, MiEmoji['id']> | null }, host: string | null): Promise<Record<string, string> | undefined> {
		if (entity.emojiIds != null) return await this.populateEmojiIds(entity.emojiIds);
		if (host == null) return undefined;
		return await this.populateEmojis(entity.emojis, host);
	}

	@bindThis
	public async getTextEmojis(entity: { emojis: string[]; emojiIds: Record<string, MiEmoji['id']> | null }): Promise<[string, MiEmoji][]> {
		if (entity.emojiIds != null) {
			const emojis = await this.getEmojisByIds(Object.values(entity.emojiIds));
			return Object.entries(entity.emojiIds).flatMap(([code, id]) => {
				const emoji = emojis.get(id);
				return emoji != null ? [[code, emoji] as [string, MiEmoji]] : [];
			});
		}

		if (entity.emojis.length === 0) return [];
		const allEmojis = await this.localEmojisCache.fetch();
		return entity.emojis.flatMap(name => {
			const emoji = allEmojis.get(name);
			return emoji != null ? [[name, emoji] as [string, MiEmoji]] : [];
		});
	}

	@bindThis
	public async getEmojisByIds(ids: MiEmoji['id'][]): Promise<Map<MiEmoji['id'], MiEmoji>> {
		const res = new Map<MiEmoji['id'], MiEmoji>();
		const missing: MiEmoji['id'][] = [];
		for (const id of new Set(ids)) {
			const cached = this.emojisByIdCache.get(id);
			if (cached === undefined) missing.push(id);
			else if (cached != null) res.set(id, cached);
		}

		if (missing.length > 0) {
			const found = await this.emojisRepository.createQueryBuilder('emoji')
				.innerJoin('emoji.expression', 'expression')
				.where('emoji.id IN (:...ids)', { ids: missing })
				.andWhere('expression.revokedAt IS NULL')
				.getMany();
			const byId = new Map(found.map(x => [x.id, x]));
			for (const id of missing) {
				const emoji = byId.get(id) ?? null;
				this.emojisByIdCache.set(id, emoji);
				if (emoji != null) res.set(id, emoji);
			}
		}

		return res;
	}

	@bindThis
	private normalizeHost(src: string | undefined, noteUserHost: string | null): string | null {
		// クエリに使うホスト
		let host = src === '.' ? null	// .はローカルホスト (ここがマッチするのはリアクションのみ)
			: src === undefined ? noteUserHost	// ノートなどでホスト省略表記の場合はローカルホスト (ここがリアクションにマッチすることはない)
			: this.utilityService.isSelfHost(src) ? null	// 自ホスト指定
			: (src || noteUserHost);	// 指定されたホスト || ノートなどの所有者のホスト (こっちがリアクションにマッチすることはない)

		host = this.utilityService.toPunyNullable(host);

		return host;
	}

	@bindThis
	public parseEmojiStr(emojiName: string, noteUserHost: string | null) {
		const match = emojiName.match(parseEmojiStrRegexp);
		if (!match) return { name: null, host: null };

		const name = match[1];

		// ホスト正規化
		const host = this.utilityService.toPunyNullable(this.normalizeHost(match[2], noteUserHost));

		return { name, host };
	}

	/**
	 * 添付用(リモート)カスタム絵文字URLを解決する
	 * @param emojiName ノートやユーザープロフィールに添付された、またはリアクションのカスタム絵文字名 (:は含めない, リアクションでローカルホストの場合は@.を付ける (これはdecodeReactionで可能))
	 * @param noteUserHost ノートやユーザープロフィールの所有者のホスト
	 * @returns URL, nullは未マッチを意味する
	 */
	@bindThis
	public async populateEmoji(emojiName: string, noteUserHost: string | null): Promise<string | null> {
		const { name, host } = this.parseEmojiStr(emojiName, noteUserHost);
		if (name == null) return null;

		if (name.startsWith('_')) {
			const byId = (await this.getEmojisByIds([name.slice(1)])).get(name.slice(1));
			if (byId != null && byId.host === host) return this.absoluteEmojiUrl(byId);
		}

		if (host == null) return null;

		const queryOrNull = async () => (await this.emojisRepository.findOne({
			where: { name, host },
			order: { id: 'DESC' },
		})) ?? null;

		const emoji = await this.emojisCache.fetch(`${name} ${host}`, queryOrNull);

		if (emoji == null) return null;
		const url = emoji.publicUrl || emoji.originalUrl; // || emoji.originalUrl してるのは後方互換性のため（publicUrlはstringなので??はだめ）
		// 過去に保存された相対URLなどはクライアントで自サーバーのパスとして解釈されてしまうため返さない
		if (!/^https?:\/\//i.test(url)) return null;
		return url;
	}

	@bindThis
	public async getEmojiByNameCached(name: string, host: string | null): Promise<MiEmoji | null> {
		if (host == null) return (await this.localEmojisCache.fetch()).get(name) ?? null;
		return await this.emojisCache.fetch(`${name} ${host}`, async () => (await this.emojisRepository.findOne({
			where: { name, host },
			order: { id: 'DESC' },
		})) ?? null);
	}

	/**
	 * 複数の添付用(リモート)カスタム絵文字URLを解決する (キャシュ付き, 存在しないものは結果から除外される)
	 */
	@bindThis
	public async populateEmojis(emojiNames: string[], noteUserHost: string | null): Promise<Record<string, string>> {
		const emojis = await Promise.all(emojiNames.map(x => this.populateEmoji(x, noteUserHost)));
		const res = {} as Record<string, string>;
		for (let i = 0; i < emojiNames.length; i++) {
			const resolvedEmoji = emojis[i];
			if (resolvedEmoji != null) {
				res[emojiNames[i]] = resolvedEmoji;
			}
		}
		return res;
	}

	/**
	 * 与えられた絵文字のリストをデータベースから取得し、キャッシュに追加します
	 */
	@bindThis
	public async prefetchEmojis(emojis: { name: string; host: string | null; }[]): Promise<void> {
		const notCachedEmojis = emojis.filter(emoji => this.emojisCache.get(`${emoji.name} ${emoji.host}`) == null);
		const emojisQuery: any[] = [];
		const hosts = new Set(notCachedEmojis.map(e => e.host));
		for (const host of hosts) {
			if (host == null) continue;
			emojisQuery.push({
				name: In(notCachedEmojis.filter(e => e.host === host).map(e => e.name)),
				host: host,
			});
		}
		const _emojis = emojisQuery.length > 0 ? await this.emojisRepository.find({
			where: emojisQuery,
			select: {
				name: true,
				host: true,
				originalUrl: true,
				publicUrl: true,
			},
			order: { id: 'ASC' },
		}) : [];
		for (const emoji of _emojis) {
			this.emojisCache.set(`${emoji.name} ${emoji.host}`, emoji);
		}
	}

	/**
	 * ローカル内の絵文字に重複がないかチェックします
	 * @param name 絵文字名
	 */
	@bindThis
	public checkDuplicate(name: string): Promise<boolean> {
		return this.emojisRepository.exists({ where: { name, host: IsNull() } });
	}

	@bindThis
	public getEmojiById(id: string): Promise<MiEmoji | null> {
		return this.emojisRepository.findOneBy({ id });
	}

	@bindThis
	public getEmojiByName(name: string): Promise<MiEmoji | null> {
		return this.emojisRepository.findOneBy({ name, host: IsNull() });
	}

	@bindThis
	public async fetchEmojis(
		params?: {
			query?: {
				updatedAtFrom?: string;
				updatedAtTo?: string;
				name?: string;
				host?: string;
				uri?: string;
				publicUrl?: string;
				type?: string;
				aliases?: string;
				category?: string;
				license?: string;
				isSensitive?: boolean;
				localOnly?: boolean;
				hostType?: FetchEmojisHostTypes;
				roleIds?: string[];
			},
			sinceId?: string;
			untilId?: string;
		},
		opts?: {
			limit?: number;
			page?: number;
			sortKeys?: FetchEmojisSortKeys[]
		},
	) {
		function multipleWordsToQuery(words: string) {
			return words.split(/\s/).filter(x => x.length > 0).map(x => `%${sqlLikeEscape(x)}%`);
		}

		// 利用者のパックに載っている絵文字は、名前・カテゴリ・エイリアス・ライセンスをパック側の値で扱う
		const builder = this.emojisRepository.createQueryBuilder('emoji')
			.leftJoin(`(${emojiPlacementsSql('"p"."userId" IS NOT NULL')})`, 'up', '"up"."emojiId" = "emoji"."id"');
		const contentSql = {
			name: 'coalesce("up"."code", "emoji"."name")',
			category: 'coalesce("up"."packName", "emoji"."category")',
			aliases: 'coalesce("up"."aliases", "emoji"."aliases")',
			license: 'CASE WHEN "up"."emojiId" IS NULL THEN "emoji"."license" ELSE "up"."license" END',
		};
		if (params?.query) {
			const q = params.query;
			if (q.updatedAtFrom) {
				// noIndexScan
				builder.andWhere('CAST(emoji.updatedAt AS DATE) >= :updateAtFrom', { updateAtFrom: q.updatedAtFrom });
			}
			if (q.updatedAtTo) {
				// noIndexScan
				builder.andWhere('CAST(emoji.updatedAt AS DATE) <= :updateAtTo', { updateAtTo: q.updatedAtTo });
			}
			if (q.name) {
				builder.andWhere(`${contentSql.name} ~~ ANY(ARRAY[:...name])`, { name: multipleWordsToQuery(q.name) });
			}

			switch (true) {
				case q.hostType === 'local': {
					builder.andWhere('emoji.host IS NULL');
					break;
				}
				case q.hostType === 'remote': {
					if (q.host) {
						// noIndexScan
						builder.andWhere('emoji.host ~~ ANY(ARRAY[:...host])', { host: multipleWordsToQuery(q.host) });
					} else {
						builder.andWhere('emoji.host IS NOT NULL');
					}
					break;
				}
			}

			if (q.uri) {
				// noIndexScan
				builder.andWhere('emoji.uri ~~ ANY(ARRAY[:...uri])', { uri: multipleWordsToQuery(q.uri) });
			}
			if (q.publicUrl) {
				// noIndexScan
				builder.andWhere('emoji.publicUrl ~~ ANY(ARRAY[:...publicUrl])', { publicUrl: multipleWordsToQuery(q.publicUrl) });
			}
			if (q.type) {
				// noIndexScan
				builder.andWhere('emoji.type ~~ ANY(ARRAY[:...type])', { type: multipleWordsToQuery(q.type) });
			}
			if (q.aliases) {
				// noIndexScan
				builder.andWhere(`EXISTS (SELECT 1 FROM unnest(${contentSql.aliases}) AS "alias" WHERE "alias" ~~ ANY(ARRAY[:...aliases]))`, { aliases: multipleWordsToQuery(q.aliases) });
			}
			if (q.category) {
				builder.andWhere(`${contentSql.category} ~~ ANY(ARRAY[:...category])`, { category: multipleWordsToQuery(q.category) });
			}
			if (q.license) {
				// noIndexScan
				builder.andWhere(`${contentSql.license} ~~ ANY(ARRAY[:...license])`, { license: multipleWordsToQuery(q.license) });
			}
			if (q.isSensitive != null) {
				// noIndexScan
				builder.andWhere('emoji.isSensitive = :isSensitive', { isSensitive: q.isSensitive });
			}
			if (q.localOnly != null) {
				// noIndexScan
				builder.andWhere('emoji.localOnly = :localOnly', { localOnly: q.localOnly });
			}
			if (q.roleIds && q.roleIds.length > 0) {
				builder.andWhere('emoji.roleIdsThatCanBeUsedThisEmojiAsReaction && ARRAY[:...roleIds]::VARCHAR[]', { roleIds: q.roleIds });
			}
		}

		if (params?.sinceId) {
			builder.andWhere('emoji.id > :sinceId', { sinceId: params.sinceId });
		}
		if (params?.untilId) {
			builder.andWhere('emoji.id < :untilId', { untilId: params.untilId });
		}

		if (opts?.sortKeys && opts.sortKeys.length > 0) {
			for (const sortKey of opts.sortKeys) {
				const direction = sortKey.startsWith('-') ? 'DESC' : 'ASC';
				const key = sortKey.replace(/^[+-]/, '');
				builder.addOrderBy(key in contentSql ? contentSql[key as keyof typeof contentSql] : `emoji.${key}`, direction);
			}
		} else {
			builder.addOrderBy('emoji.id', 'DESC');
		}

		// 結合した表は絵文字ごとに高々 1 行なので、skip/take ではなく offset/limit で足りる
		const limit = opts?.limit ?? 10;
		if (opts?.page) {
			builder.offset((opts.page - 1) * limit);
		}

		builder.limit(limit);

		const [emojis, count] = await builder.getManyAndCount();

		return {
			emojis,
			count: (count > limit ? emojis.length : count),
			allCount: count,
			allPages: Math.ceil(count / limit),
		};
	}

	@bindThis
	public dispose(): void {
		this.emojisCache.dispose();
	}

	@bindThis
	public onApplicationShutdown(signal?: string | undefined): void {
		this.dispose();
	}
}

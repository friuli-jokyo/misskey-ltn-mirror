/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { DI } from '@/di-symbols.js';
import { bindThis } from '@/decorators.js';
import { IdService } from '@/core/IdService.js';
import { UserEntityService } from '@/core/entities/UserEntityService.js';
import type { Packed } from '@/misc/json-schema.js';
import { RoleService } from '@/core/RoleService.js';
import { MiExpressionChecklistVersion } from '@/models/ExpressionChecklistVersion.js';
import { MiExpressionRequestRegulation, MiExpressionRequestRegulationVersion } from '@/models/ExpressionRequest.js';
import { ExpressionDiscussionService } from '@/core/ExpressionDiscussionService.js';
import type { ExpressionPacksRepository, ExpressionPackSubscriptionsRepository, ExpressionPackVersionsRepository, MiExpressionPack, MiExpressionPackVersion, MiMeta, MiUser } from '@/models/_.js';

@Injectable()
export class ExpressionPackEntityService {
	constructor(
		@Inject(DI.db)
		private db: DataSource,

		@Inject(DI.meta)
		private meta: MiMeta,

		@Inject(DI.expressionPacksRepository)
		private expressionPacksRepository: ExpressionPacksRepository,

		@Inject(DI.expressionPackVersionsRepository)
		private expressionPackVersionsRepository: ExpressionPackVersionsRepository,

		@Inject(DI.expressionPackSubscriptionsRepository)
		private expressionPackSubscriptionsRepository: ExpressionPackSubscriptionsRepository,

		private idService: IdService,
		private userEntityService: UserEntityService,
		private roleService: RoleService,
		private expressionDiscussionService: ExpressionDiscussionService,
	) {
	}

	@bindThis
	private async packVersionEmojis(versions: { id: MiExpressionPackVersion['id']; autoSubscribe: boolean }[], me: { id: MiUser['id'] } | null | undefined): Promise<Map<MiExpressionPackVersion['id'], Packed<'ExpressionPackEmoji'>[]>> {
		const rows: {
			versionId: string; id: string; code: string; aliases: string[]; name: string; description: string | null; license: string | null;
			publicUrl: string; originalUrl: string; isSensitive: boolean; localOnly: boolean; conspicuousScale: number; roleIds: string[]; userCode: string | null;
		}[] = await this.db.query(`
			SELECT "ve"."versionId", "ve"."emojiId" AS "id", "ve"."code", "ve"."aliases", "i"."name", "i"."description", "i"."license",
				"e"."publicUrl", "e"."originalUrl", "e"."isSensitive", "e"."localOnly", "e"."conspicuousScale", "e"."roleIdsThatCanBeUsedThisEmojiAsReaction" AS "roleIds",
				"c"."userCode"
			FROM "expression_pack_version_emoji" "ve"
			JOIN "expression_pack_version" "v" ON "v"."id" = "ve"."versionId"
			JOIN "expression_pack_version_item" "i" ON "i"."versionId" = "ve"."versionId" AND "i"."expressionId" = "ve"."emojiId"
			JOIN "expression" "x" ON "x"."id" = "ve"."emojiId"
			JOIN "emoji" "e" ON "e"."id" = "ve"."emojiId"
			LEFT JOIN "expression_code" "c" ON "c"."userId" = $2 AND "c"."packId" = "v"."packId" AND "c"."packCode" = "ve"."code"
			WHERE "ve"."versionId" = ANY($1) AND "x"."revokedAt" IS NULL AND NOT "e"."hidden"
			ORDER BY "ve"."code"
		`, [versions.map(version => version.id), me?.id ?? null]);

		const autoSubscribes = new Map(versions.map(version => [version.id, version.autoSubscribe]));
		const emojis = new Map(versions.map(version => [version.id, [] as Packed<'ExpressionPackEmoji'>[]]));
		for (const row of rows) {
			emojis.get(row.versionId)?.push({
				id: row.id,
				code: row.code,
				userCode: row.userCode ?? (autoSubscribes.get(row.versionId) ? row.code : undefined),
				name: row.name,
				description: row.description,
				license: row.license,
				aliases: row.aliases,
				url: row.publicUrl || row.originalUrl,
				isSensitive: row.isSensitive,
				localOnly: row.localOnly,
				conspicuousScale: row.conspicuousScale,
				roleIdsThatCanBeUsedThisEmojiAsReaction: row.roleIds,
			});
		}
		return emojis;
	}

	@bindThis
	public async pack(
		src: MiExpressionPack['id'] | MiExpressionPack,
		me?: { id: MiUser['id'] } | null | undefined,
		options?: { detail?: boolean },
	): Promise<Packed<'ExpressionPack'>> {
		const pack = typeof src === 'object' ? src : await this.expressionPacksRepository.findOneByOrFail({ id: src });
		const [packed] = await this.packMany([pack], me, options);
		return packed;
	}

	@bindThis
	public async isReviewer(me: { id: MiUser['id'] } | null | undefined): Promise<boolean> {
		return await this.expressionDiscussionService.isReviewer(me);
	}

	@bindThis
	public async isDiscussionViewer(me: { id: MiUser['id'] } | null | undefined): Promise<boolean> {
		return await this.expressionDiscussionService.isDiscussionViewer(me);
	}

	@bindThis
	public async canViewDiscussion(pack: MiExpressionPack, me: { id: MiUser['id'] } | null | undefined): Promise<boolean> {
		return await this.expressionDiscussionService.canViewDiscussion(pack, me);
	}

	@bindThis
	public async isVersionVisible(version: MiExpressionPackVersion, pack: MiExpressionPack, me: { id: MiUser['id'] } | null | undefined): Promise<boolean> {
		if (version.status === 'approved') return true;
		return await this.canViewDiscussion(pack, me);
	}

	@bindThis
	public async packVersion(
		version: MiExpressionPackVersion,
		me?: { id: MiUser['id'] } | null | undefined,
		options?: { detail?: boolean },
	): Promise<Packed<'ExpressionPackVersion'>> {
		const pack = await this.expressionPacksRepository.findOneByOrFail({ id: version.packId });
		const checklist = await this.db.getRepository(MiExpressionChecklistVersion).findOne({ where: {}, order: { id: 'DESC' } });
		const hearts = await this.expressionDiscussionService.hearts(this.db, { versionId: version.id }, checklist?.id ?? null, [pack.userId]);

		return {
			id: version.id,
			createdAt: this.idService.parse(version.id).date.toISOString(),
			packId: version.packId,
			number: version.number,
			status: version.status,
			statusChangedAt: version.statusChangedAt.toISOString(),
			approvedAt: version.approvedAt?.toISOString() ?? null,
			nominatorId: version.nominatorId,
			heartCount: hearts.length,
			requiredHeartCount: this.meta.expressionRequiredHeartCount,
			isHearted: me != null ? hearts.includes(me.id) : undefined,
			emojis: options?.detail ? (await this.packVersionEmojis([{ id: version.id, autoSubscribe: pack.autoSubscribe }], me)).get(version.id) : undefined,
		};
	}

	@bindThis
	public packChecklist(checklist: MiExpressionChecklistVersion): Packed<'ExpressionChecklist'> {
		return {
			id: checklist.id,
			createdAt: this.idService.parse(checklist.id).date.toISOString(),
			items: checklist.items,
		};
	}

	@bindThis
	public async packRequestRegulation(regulation: MiExpressionRequestRegulation): Promise<Packed<'ExpressionRequestRegulation'>> {
		const version = await this.db.getRepository(MiExpressionRequestRegulationVersion).findOneByOrFail({ id: regulation.currentVersionId! });
		return {
			id: regulation.id,
			createdAt: this.idService.parse(regulation.id).date.toISOString(),
			userId: regulation.userId,
			name: regulation.name,
			currentVersion: {
				id: version.id,
				number: version.number,
				items: version.items,
				reviewMode: version.reviewMode,
				abandonPeriodDays: version.abandonPeriodDays,
			},
		};
	}

	@bindThis
	public async packMany(
		packs: MiExpressionPack[],
		me?: { id: MiUser['id'] } | null | undefined,
		options?: { detail?: boolean },
	): Promise<Packed<'ExpressionPack'>[]> {
		if (packs.length === 0) return [];

		const versionIds = packs.map(pack => pack.currentVersionId).filter(id => id != null);
		const userIds = [...new Set(packs.map(pack => pack.userId).filter(id => id != null))];
		const subscribablePackIds = packs.filter(pack => !pack.autoSubscribe).map(pack => pack.id);

		const versions = new Map((versionIds.length > 0 ? await this.expressionPackVersionsRepository.findBy({ id: In(versionIds) }) : []).map(version => [version.id, version]));
		const latestVersions: { packId: MiExpressionPack['id']; status: MiExpressionPackVersion['status'] }[] = await this.db.query(`
			SELECT DISTINCT ON ("packId") "packId", "status"
			FROM "expression_pack_version"
			WHERE "packId" = ANY($1)
			ORDER BY "packId", "number" DESC
		`, [packs.map(pack => pack.id)]);
		const latestStatuses = new Map(latestVersions.map(version => [version.packId, version.status]));
		const users = new Map((userIds.length > 0 ? await this.userEntityService.packMany(userIds, me) : []).map(user => [user.id, user]));
		const subscribedPackIds = new Set(me != null && subscribablePackIds.length > 0
			? (await this.expressionPackSubscriptionsRepository.findBy({ userId: me.id, packId: In(subscribablePackIds) })).map(subscription => subscription.packId)
			: []);
		const emojis = options?.detail
			? await this.packVersionEmojis(packs.flatMap(pack => {
				const version = pack.currentVersionId != null ? versions.get(pack.currentVersionId) : null;
				return version != null ? [{ id: version.id, autoSubscribe: pack.autoSubscribe }] : [];
			}), me)
			: null;

		return packs.map(pack => {
			const version = pack.currentVersionId != null ? versions.get(pack.currentVersionId) ?? null : null;

			return {
				id: pack.id,
				createdAt: this.idService.parse(pack.id).date.toISOString(),
				updatedAt: pack.updatedAt?.toISOString() ?? null,
				userId: pack.userId,
				user: pack.userId != null ? users.get(pack.userId) ?? null : null,
				name: pack.name,
				description: pack.description,
				autoFollow: pack.autoSubscribe,
				requestRegulationId: pack.requestRegulationId,
				status: latestStatuses.get(pack.id) ?? null,
				currentVersion: version != null ? {
					id: version.id,
					number: version.number,
					approvedAt: version.approvedAt?.toISOString() ?? null,
				} : null,
				isFollowing: me != null
					? pack.autoSubscribe || subscribedPackIds.has(pack.id)
					: undefined,
				emojis: version != null ? emojis?.get(version.id) : undefined,
			};
		});
	}

	@bindThis
	public async findUsablePacks(me: { id: MiUser['id'] } | null | undefined): Promise<MiExpressionPack[]> {
		const query = this.expressionPacksRepository.createQueryBuilder('pack')
			.where('pack.currentVersionId IS NOT NULL')
			.orderBy('pack.id', 'ASC');
		if (me != null) {
			query.andWhere('(pack.autoSubscribe OR pack.id IN (SELECT "s"."packId" FROM "expression_pack_subscription" "s" WHERE "s"."userId" = :meId))', { meId: me.id });
		} else {
			query.andWhere('pack.autoSubscribe');
		}
		return await query.getMany();
	}
}

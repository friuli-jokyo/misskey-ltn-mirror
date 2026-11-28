/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { DI } from '@/di-symbols.js';
import { bindThis } from '@/decorators.js';
import { IdService } from '@/core/IdService.js';
import { RoleService } from '@/core/RoleService.js';
import type { RolePolicies } from '@/core/RoleService.js';
import { UserEntityService } from '@/core/entities/UserEntityService.js';
import { GlobalEventService } from '@/core/GlobalEventService.js';
import { MiExpressionPack } from '@/models/ExpressionPack.js';
import { MiExpressionPackVersion } from '@/models/ExpressionPackVersion.js';
import { MiExpressionDiscussionPost } from '@/models/ExpressionDiscussion.js';
import { MiExpressionChecklistVersion } from '@/models/ExpressionChecklistVersion.js';
import { MiExpressionRequestRegulationVersion } from '@/models/ExpressionRequest.js';
import type { ExpressionDiscussionEventType, ExpressionReviewJudgement } from '@/models/ExpressionDiscussion.js';
import type { Packed } from '@/misc/json-schema.js';
import type { MiUser } from '@/models/_.js';
import type { EntityManager } from 'typeorm';

const resetEventTypes: ExpressionDiscussionEventType[] = ['unsubmitted', 'heartsReset', 'revertedByChecklist', 'updated'];
const hiddenEventTypes: ExpressionDiscussionEventType[] = ['judged'];

export type ExpressionReviewScope = { versionId: MiExpressionPackVersion['id'] } | { parentId: MiExpressionDiscussionPost['id'] };

export function isAllMet(judgements: ExpressionReviewJudgement[]): boolean {
	return judgements.every(judgement => judgement.met);
}

@Injectable()
export class ExpressionDiscussionService {
	public static NoSuchPackError = class extends Error {};
	public static InvalidParentError = class extends Error {};
	public static NoSuchPostError = class extends Error {};

	constructor(
		@Inject(DI.db)
		private db: DataSource,

		private idService: IdService,
		private roleService: RoleService,
		private userEntityService: UserEntityService,
		private globalEventService: GlobalEventService,
	) {
	}

	@bindThis
	public async isModerator(user: { id: MiUser['id'] }): Promise<boolean> {
		return await this.roleService.isModerator(user);
	}

	@bindThis
	public async policiesOf(user: { id: MiUser['id'] }): Promise<RolePolicies> {
		const policies = await this.roleService.getUserPolicies(user.id);
		if (!await this.isModerator(user)) return policies;
		return {
			...policies,
			canCreateExpressionPack: true,
			expressionPackDraftLimit: Number.POSITIVE_INFINITY,
			emojiEachExpressionPackVersionsLimit: Number.POSITIVE_INFINITY,
			canReviewExpressionPack: true,
			canNominateExpressionPack: true,
			canRequestExpressionPack: true,
			expressionPackRequestLimit: Number.POSITIVE_INFINITY,
			canCreateExpressionPackRequestRegulation: true,
		};
	}

	@bindThis
	public async canActAs(actor: { id: MiUser['id'] }, userId: MiUser['id'] | null): Promise<boolean> {
		return actor.id === userId || await this.isModerator(actor);
	}

	@bindThis
	public async hasUnreadExpressionPack(userId: MiUser['id']): Promise<boolean> {
		const policies = await this.policiesOf({ id: userId });
		if (!policies.canReviewExpressionPack && !policies.canNominateExpressionPack) return false;
		const [{ unread }]: { unread: boolean }[] = await this.db.query(`
			SELECT EXISTS (
				SELECT 1 FROM "expression_pack_version" "v"
				JOIN "expression_pack" "p" ON "p"."id" = "v"."packId"
				LEFT JOIN "expression_pack_version_read" "r" ON "r"."versionId" = "v"."id" AND "r"."userId" = $1
				WHERE "v"."status" = 'pending' AND "p"."userId" IS DISTINCT FROM $1 AND ("r"."readAt" IS NULL OR "r"."readAt" < "v"."statusChangedAt")
			) AS "unread"
		`, [userId]);
		return unread;
	}

	@bindThis
	public async readVersion(userId: MiUser['id'], versionId: MiExpressionPackVersion['id']): Promise<void> {
		await this.db.query(`
			INSERT INTO "expression_pack_version_read" ("userId", "versionId", "readAt") VALUES ($1, $2, $3)
			ON CONFLICT ("userId", "versionId") DO UPDATE SET "readAt" = EXCLUDED."readAt"
		`, [userId, versionId, new Date()]);
		if (!await this.hasUnreadExpressionPack(userId)) {
			this.globalEventService.publishMainStream(userId, 'readAllExpressionPacks');
		}
	}

	@bindThis
	public async isReviewer(me: { id: MiUser['id'] } | null | undefined): Promise<boolean> {
		if (me == null) return false;
		const policies = await this.roleService.getUserPolicies(me.id);
		return policies.canReviewExpressionPack || policies.canNominateExpressionPack || await this.roleService.isModerator(me);
	}

	@bindThis
	public async isDiscussionViewer(me: { id: MiUser['id'] } | null | undefined): Promise<boolean> {
		if (me == null) return false;
		const policies = await this.roleService.getUserPolicies(me.id);
		return policies.canRequestExpressionPack || await this.isReviewer(me);
	}

	@bindThis
	public async canViewDiscussion(pack: MiExpressionPack, me: { id: MiUser['id'] } | null | undefined): Promise<boolean> {
		if (me == null) return false;
		return pack.userId === me.id || await this.isDiscussionViewer(me);
	}

	@bindThis
	public async getViewablePack(packId: MiExpressionPack['id'], me: { id: MiUser['id'] }): Promise<MiExpressionPack> {
		const pack = await this.db.getRepository(MiExpressionPack).findOneBy({ id: packId });
		if (pack == null || !await this.canViewDiscussion(pack, me)) throw new ExpressionDiscussionService.NoSuchPackError();
		return pack;
	}

	@bindThis
	public async insertEvent(em: EntityManager, packId: MiExpressionPack['id'], target: { versionId?: MiExpressionPackVersion['id']; parentId?: MiExpressionDiscussionPost['id'] }, userId: MiUser['id'] | null, event: ExpressionDiscussionEventType, data: Record<string, unknown> = {}): Promise<void> {
		await em.insert(MiExpressionDiscussionPost, {
			id: this.idService.gen(),
			packId,
			userId,
			parentId: target.parentId ?? null,
			kind: 'event',
			versionId: target.versionId ?? null,
			event,
			data: data as never,
		});
	}

	@bindThis
	public async insertReview(em: EntityManager, packId: MiExpressionPack['id'], target: { versionId?: MiExpressionPackVersion['id']; parentId?: MiExpressionDiscussionPost['id'] }, userId: MiUser['id'], listVersionId: string, judgements: ExpressionReviewJudgement[], text: string | null): Promise<MiExpressionDiscussionPost['id']> {
		const id = this.idService.gen();
		await em.insert(MiExpressionDiscussionPost, {
			id,
			packId,
			userId,
			parentId: target.parentId ?? null,
			kind: 'review',
			versionId: target.versionId ?? null,
			listVersionId,
			judgements: judgements as never,
			text,
		});
		return id;
	}

	/**
	 * Each reviewer's latest review after the last reset, against the given checklist (regulation) version.
	 */
	@bindThis
	public async stances(em: EntityManager | DataSource, scope: ExpressionReviewScope, listVersionId: string): Promise<Map<MiUser['id'], ExpressionReviewJudgement[]>> {
		const [column, value] = 'versionId' in scope ? ['versionId', scope.versionId] : ['parentId', scope.parentId];
		const rows: { userId: string; judgements: ExpressionReviewJudgement[] }[] = await em.query(`
			SELECT DISTINCT ON ("p"."userId") "p"."userId", "p"."judgements"
			FROM "expression_discussion_post" "p"
			WHERE "p"."${column}" = $1 AND "p"."kind" = 'review' AND "p"."listVersionId" = $2 AND "p"."deletedAt" IS NULL
				AND "p"."id" > COALESCE((
					SELECT max("r"."id") FROM "expression_discussion_post" "r"
					WHERE "r"."${column}" = $1 AND "r"."kind" = 'event' AND "r"."event" = ANY($3)
				), '')
			ORDER BY "p"."userId", "p"."id" DESC
		`, [value, listVersionId, resetEventTypes]);
		return new Map(rows.map(row => [row.userId, row.judgements]));
	}

	@bindThis
	public async hearts(em: EntityManager | DataSource, scope: ExpressionReviewScope, listVersionId: string | null, excludedUserIds: (string | null)[]): Promise<MiUser['id'][]> {
		if (listVersionId == null) return [];
		const stances = await this.stances(em, scope, listVersionId);
		return [...stances].filter(([userId, judgements]) => !excludedUserIds.includes(userId) && isAllMet(judgements)).map(([userId]) => userId);
	}

	@bindThis
	public async comment(me: MiUser, packId: MiExpressionPack['id'], text: string, parentId: MiExpressionDiscussionPost['id'] | null): Promise<MiExpressionDiscussionPost> {
		const pack = await this.getViewablePack(packId, me);

		if (parentId != null) {
			const parent = await this.db.getRepository(MiExpressionDiscussionPost).findOneBy({ id: parentId });
			if (parent == null || parent.packId !== pack.id) throw new ExpressionDiscussionService.InvalidParentError();
		}

		const post = {
			id: this.idService.gen(),
			packId: pack.id,
			userId: me.id,
			parentId,
			kind: 'comment',
			text,
		} satisfies Partial<MiExpressionDiscussionPost>;
		await this.db.getRepository(MiExpressionDiscussionPost).insert(post);
		return await this.db.getRepository(MiExpressionDiscussionPost).findOneByOrFail({ id: post.id });
	}

	@bindThis
	public async delete(postId: MiExpressionDiscussionPost['id']): Promise<void> {
		await this.db.transaction(async em => {
			const post = await em.findOne(MiExpressionDiscussionPost, { where: { id: postId }, lock: { mode: 'pessimistic_write' } });
			if (post == null || post.kind === 'event' || post.deletedAt != null) throw new ExpressionDiscussionService.NoSuchPostError();
			const closesRequest = post.kind === 'request' && (post.requestStatus === 'pending' || post.requestStatus === 'qualified');
			await em.update(MiExpressionDiscussionPost, post.id, {
				text: null,
				judgements: null,
				deletedAt: new Date(),
				...(closesRequest ? { requestStatus: 'graveyard' as const, updatedAt: new Date() } : {}),
			});
		});
	}

	@bindThis
	public async timeline(me: MiUser, packId: MiExpressionPack['id'], range: { sinceId?: string; untilId?: string; limit: number }): Promise<Packed<'ExpressionDiscussionPost'>[]> {
		const pack = await this.getViewablePack(packId, me);

		const roots = await this.db.getRepository(MiExpressionDiscussionPost).createQueryBuilder('p')
			.where('p.packId = :packId', { packId: pack.id })
			.andWhere('p.parentId IS NULL')
			.andWhere('(p.event IS NULL OR p.event NOT IN (:...hidden))', { hidden: hiddenEventTypes })
			.andWhere(range.sinceId != null ? 'p.id > :sinceId' : '1 = 1', { sinceId: range.sinceId })
			.andWhere(range.untilId != null ? 'p.id < :untilId' : '1 = 1', { untilId: range.untilId })
			.orderBy('p.id', range.sinceId != null && range.untilId == null ? 'ASC' : 'DESC')
			.limit(range.limit)
			.getMany();

		const descendantIds: { id: string }[] = roots.length === 0 ? [] : await this.db.query(`
			WITH RECURSIVE "tree" AS (
				SELECT "p"."id" FROM "expression_discussion_post" "p" WHERE "p"."parentId" = ANY($1)
				UNION ALL
				SELECT "c"."id" FROM "expression_discussion_post" "c" JOIN "tree" "t" ON "c"."parentId" = "t"."id"
			)
			SELECT "id" FROM "tree"
		`, [roots.map(x => x.id)]);
		const descendants = descendantIds.length === 0 ? [] : await this.db.getRepository(MiExpressionDiscussionPost).find({
			where: { id: In(descendantIds.map(x => x.id)) },
			order: { id: 'ASC' },
		});

		return await this.packMany([...roots, ...descendants], me);
	}

	@bindThis
	public async packMany(posts: MiExpressionDiscussionPost[], me: { id: MiUser['id'] } | null | undefined): Promise<Packed<'ExpressionDiscussionPost'>[]> {
		const userIds = [...new Set(posts.map(x => x.userId).filter((x): x is string => x != null))];
		const users = new Map((await this.userEntityService.packMany(userIds, me)).map(x => [x.id, x]));
		const packIds = [...new Set(posts.filter(x => x.kind === 'request').map(x => x.packId))];
		const packs = new Map((packIds.length > 0 ? await this.db.getRepository(MiExpressionPack).findBy({ id: In(packIds) }) : []).map(x => [x.id, x]));
		const listVersionIds = [...new Set(posts.map(x => x.listVersionId).filter((x): x is string => x != null))];
		const lists = new Map<string, { id: string; text: string }[]>(listVersionIds.length > 0 ? [
			...(await this.db.getRepository(MiExpressionChecklistVersion).findBy({ id: In(listVersionIds) })).map(x => [x.id, x.items.map(item => ({ id: item.id, text: item.text }))] as const),
			...(await this.db.getRepository(MiExpressionRequestRegulationVersion).findBy({ id: In(listVersionIds) })).map(x => [x.id, x.items.map(item => ({ id: item.id, text: item.text }))] as const),
		] : []);

		return await Promise.all(posts.map(async post => {
			const hearts = post.kind === 'request'
				? await this.hearts(this.db, { parentId: post.id }, post.listVersionId, [packs.get(post.packId)?.userId ?? null])
				: undefined;
			return {
				id: post.id,
				createdAt: this.idService.parse(post.id).date.toISOString(),
				packId: post.packId,
				parentId: post.parentId,
				kind: post.kind,
				userId: post.userId,
				user: post.userId != null ? users.get(post.userId) ?? null : null,
				versionId: post.versionId,
				event: post.event,
				data: post.data,
				listVersionId: post.listVersionId,
				listItems: post.listVersionId != null ? lists.get(post.listVersionId) ?? [] : null,
				judgements: post.judgements,
				text: post.text,
				isDeleted: post.deletedAt != null,
				requestStatus: post.requestStatus,
				updatedAt: post.updatedAt?.toISOString() ?? null,
				heartCount: hearts?.length,
				isHearted: hearts != null && me != null ? hearts.includes(me.id) : undefined,
			};
		}));
	}
}

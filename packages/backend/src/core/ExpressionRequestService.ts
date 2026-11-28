/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { DI } from '@/di-symbols.js';
import { bindThis } from '@/decorators.js';
import { IdService } from '@/core/IdService.js';
import { NotificationService } from '@/core/NotificationService.js';
import { MiExpressionPack } from '@/models/ExpressionPack.js';
import { MiExpressionRequestRegulation, MiExpressionRequestRegulationVersion } from '@/models/ExpressionRequest.js';
import { MiExpressionDiscussionPost } from '@/models/ExpressionDiscussion.js';
import { ExpressionDiscussionService, isAllMet } from '@/core/ExpressionDiscussionService.js';
import type { ExpressionRequestRegulationItem, ExpressionRequestReviewMode } from '@/models/ExpressionRequest.js';
import type { ExpressionDiscussionEventType, ExpressionRequestStatus, ExpressionReviewJudgement } from '@/models/ExpressionDiscussion.js';
import type { ExpressionRequestNotificationEvent } from '@/models/Notification.js';
import type { MiUser } from '@/models/_.js';
import type { EntityManager } from 'typeorm';

const unfinishedStatuses: ExpressionRequestStatus[] = ['pending', 'qualified'];

@Injectable()
export class ExpressionRequestService {
	public static NoSuchPackError = class extends Error {};
	public static NotOwnerError = class extends Error {};
	public static NotPermittedError = class extends Error {};
	public static TooManyRequestsError = class extends Error {};
	public static InvalidRequestError = class extends Error {};

	constructor(
		@Inject(DI.db)
		private db: DataSource,

		private idService: IdService,
		private notificationService: NotificationService,
		private expressionDiscussionService: ExpressionDiscussionService,
	) {
	}

	@bindThis
	public async createRegulation(creator: MiUser, values: { name: string; items: ExpressionRequestRegulationItem[]; reviewMode: ExpressionRequestReviewMode; abandonPeriodDays: number | null }): Promise<MiExpressionRequestRegulation> {
		const policies = await this.expressionDiscussionService.policiesOf(creator);
		if (!policies.canCreateExpressionPackRequestRegulation) throw new ExpressionRequestService.NotPermittedError();
		this.assertItems(values.items);

		const id = await this.db.transaction(async em => {
			const regulation = { id: this.idService.gen(), userId: creator.id, name: values.name, currentVersionId: null };
			await em.insert(MiExpressionRequestRegulation, regulation);
			const version = { id: this.idService.gen(), regulationId: regulation.id, number: 1, items: values.items, reviewMode: values.reviewMode, abandonPeriodDays: values.abandonPeriodDays };
			await em.insert(MiExpressionRequestRegulationVersion, version);
			await em.update(MiExpressionRequestRegulation, regulation.id, { currentVersionId: version.id });
			return regulation.id;
		});
		return await this.db.getRepository(MiExpressionRequestRegulation).findOneByOrFail({ id });
	}

	@bindThis
	public async updateRegulation(creator: MiUser, regulationId: MiExpressionRequestRegulation['id'], values: { name?: string; items?: ExpressionRequestRegulationItem[]; reviewMode?: ExpressionRequestReviewMode; abandonPeriodDays?: number | null }): Promise<void> {
		if (values.items != null) this.assertItems(values.items);

		await this.db.transaction(async em => {
			const regulation = await em.findOne(MiExpressionRequestRegulation, { where: { id: regulationId }, lock: { mode: 'pessimistic_write' } });
			if (regulation == null) throw new ExpressionRequestService.InvalidRequestError();
			if (!await this.expressionDiscussionService.canActAs(creator, regulation.userId)) throw new ExpressionRequestService.NotOwnerError();
			if (values.name != null) await em.update(MiExpressionRequestRegulation, regulation.id, { name: values.name });
			if (values.items == null && values.reviewMode == null && values.abandonPeriodDays === undefined) return;

			const current = await em.findOneByOrFail(MiExpressionRequestRegulationVersion, { id: regulation.currentVersionId! });
			const version = {
				id: this.idService.gen(),
				regulationId: regulation.id,
				number: current.number + 1,
				items: values.items ?? current.items,
				reviewMode: values.reviewMode ?? current.reviewMode,
				abandonPeriodDays: values.abandonPeriodDays !== undefined ? values.abandonPeriodDays : current.abandonPeriodDays,
			};
			await em.insert(MiExpressionRequestRegulationVersion, version);
			await em.update(MiExpressionRequestRegulation, regulation.id, { currentVersionId: version.id });

			const requests = await em.createQueryBuilder(MiExpressionDiscussionPost, 'r')
				.innerJoin(MiExpressionPack, 'p', 'p.id = r.packId')
				.where('p.requestRegulationId = :regulationId', { regulationId: regulation.id })
				.andWhere('r.kind = \'request\'')
				.andWhere('r.requestStatus = :status', { status: 'pending' })
				.setLock('pessimistic_write')
				.getMany();
			for (const request of requests) {
				await em.update(MiExpressionDiscussionPost, request.id, { listVersionId: version.id });
				await this.recordEvent(em, request, creator.id, 'heartsReset', { regulationId: regulation.id });
			}
		});
	}

	@bindThis
	public async setPackRegulation(owner: MiUser, packId: MiExpressionPack['id'], regulationId: MiExpressionRequestRegulation['id'] | null): Promise<void> {
		const pack = await this.db.getRepository(MiExpressionPack).findOneBy({ id: packId });
		if (pack == null) throw new ExpressionRequestService.NoSuchPackError();
		if (!await this.expressionDiscussionService.canActAs(owner, pack.userId)) throw new ExpressionRequestService.NotOwnerError();
		if (regulationId != null && !await this.db.getRepository(MiExpressionRequestRegulation).existsBy({ id: regulationId })) throw new ExpressionRequestService.InvalidRequestError();

		await this.db.getRepository(MiExpressionPack).update(pack.id, { requestRegulationId: regulationId, updatedAt: new Date() });
	}

	@bindThis
	public async create(requester: MiUser, packId: MiExpressionPack['id'], text: string): Promise<MiExpressionDiscussionPost> {
		const policies = await this.expressionDiscussionService.policiesOf(requester);
		if (!policies.canRequestExpressionPack) throw new ExpressionRequestService.NotPermittedError();

		const { request, pack } = await this.db.transaction(async em => {
			const pack = await em.findOneBy(MiExpressionPack, { id: packId });
			if (pack == null) throw new ExpressionRequestService.NoSuchPackError();
			if (pack.requestRegulationId == null) throw new ExpressionRequestService.InvalidRequestError();
			const regulation = await em.findOneByOrFail(MiExpressionRequestRegulation, { id: pack.requestRegulationId });

			await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`expression_request:${requester.id}`]);
			const unfinished = await em.countBy(MiExpressionDiscussionPost, { userId: requester.id, kind: 'request', requestStatus: In(unfinishedStatuses) });
			if (unfinished >= policies.expressionPackRequestLimit) throw new ExpressionRequestService.TooManyRequestsError();

			const request = {
				id: this.idService.gen(),
				packId: pack.id,
				userId: requester.id,
				parentId: null,
				kind: 'request' as const,
				listVersionId: regulation.currentVersionId!,
				requestStatus: 'pending' as const,
				updatedAt: new Date(),
				text,
			};
			await em.insert(MiExpressionDiscussionPost, request);
			return { request, pack };
		});

		if (pack.userId != null) this.notify(pack.userId, request, 'created', requester.id);
		return await this.db.getRepository(MiExpressionDiscussionPost).findOneByOrFail({ id: request.id });
	}

	@bindThis
	public async update(requester: MiUser, requestId: MiExpressionDiscussionPost['id'], text: string): Promise<void> {
		await this.db.transaction(async em => {
			const request = await this.lockRequest(em, requestId, ['pending']);
			if (!await this.expressionDiscussionService.canActAs(requester, request.userId)) throw new ExpressionRequestService.NotOwnerError();
			await em.update(MiExpressionDiscussionPost, request.id, { text, updatedAt: new Date() });
			await this.recordEvent(em, request, requester.id, 'updated');
		});
	}

	@bindThis
	public async withdraw(requester: MiUser, requestId: MiExpressionDiscussionPost['id']): Promise<void> {
		await this.db.transaction(async em => {
			const request = await this.lockRequest(em, requestId, unfinishedStatuses);
			if (!await this.expressionDiscussionService.canActAs(requester, request.userId)) throw new ExpressionRequestService.NotOwnerError();
			await em.update(MiExpressionDiscussionPost, request.id, { requestStatus: 'graveyard', updatedAt: new Date() });
			await this.recordEvent(em, request, requester.id, 'withdrawn');
		});
	}

	@bindThis
	public async complete(owner: MiUser, requestId: MiExpressionDiscussionPost['id']): Promise<void> {
		await this.ownerTransition(owner, requestId, unfinishedStatuses, 'approved', 'approved');
	}

	@bindThis
	public async reject(owner: MiUser, requestId: MiExpressionDiscussionPost['id']): Promise<void> {
		await this.ownerTransition(owner, requestId, unfinishedStatuses, 'graveyard', 'rejected');
	}

	@bindThis
	private async ownerTransition(owner: MiUser, requestId: MiExpressionDiscussionPost['id'], from: ExpressionRequestStatus[], to: ExpressionRequestStatus, event: ExpressionDiscussionEventType & ExpressionRequestNotificationEvent): Promise<void> {
		const request = await this.db.transaction(async em => {
			const request = await this.lockRequest(em, requestId, from);
			await this.assertPackOwner(em, request, owner);
			await em.update(MiExpressionDiscussionPost, request.id, { requestStatus: to, updatedAt: new Date() });
			await this.recordEvent(em, request, owner.id, event);
			return request;
		});
		this.notify(request.userId!, request, event, owner.id);
	}

	@bindThis
	public async review(reviewer: MiUser, requestId: MiExpressionDiscussionPost['id'], judgements: ExpressionReviewJudgement[], text: string | null): Promise<void> {
		const allMet = isAllMet(judgements);

		const { request, event } = await this.db.transaction(async em => {
			const request = await this.lockRequest(em, requestId, ['pending']);
			const pack = await this.assertReviewer(em, request, reviewer);
			const version = await em.findOneByOrFail(MiExpressionRequestRegulationVersion, { id: request.listVersionId! });
			if (judgements.length !== version.items.length) throw new ExpressionRequestService.InvalidRequestError();
			const judged = new Set<string>();
			for (const judgement of judgements) {
				if (!version.items.some(item => item.id === judgement.itemId) || judged.has(judgement.itemId) || judgement.expressionIds.length > 0) throw new ExpressionRequestService.InvalidRequestError();
				judged.add(judgement.itemId);
			}

			const reviewId = await this.expressionDiscussionService.insertReview(em, request.packId, { parentId: request.id }, reviewer.id, version.id, judgements, text);

			if (allMet && await this.expressionDiscussionService.canActAs(reviewer, pack.userId)) {
				await em.update(MiExpressionDiscussionPost, request.id, { requestStatus: 'qualified', updatedAt: new Date() });
				await this.recordEvent(em, request, reviewer.id, 'platinumHearted', { reviewId });
				return { request, event: 'platinumHearted' as const };
			}
			return { request, event: allMet ? 'hearted' as const : 'issued' as const };
		});

		this.notify(request.userId!, request, event, reviewer.id);
	}

	@bindThis
	public async tick(now = new Date()): Promise<void> {
		const requests: { id: string }[] = await this.db.query(`
			SELECT "r"."id" FROM "expression_discussion_post" "r"
			JOIN "expression_request_regulation_version" "v" ON "v"."id" = "r"."listVersionId"
			WHERE "r"."kind" = 'request' AND "r"."requestStatus" = 'pending' AND "v"."abandonPeriodDays" IS NOT NULL
				AND "r"."updatedAt" <= $1::timestamptz - make_interval(days => "v"."abandonPeriodDays")
		`, [now]);
		for (const { id } of requests) {
			await this.db.transaction(async em => {
				const request = await em.findOne(MiExpressionDiscussionPost, { where: { id }, lock: { mode: 'pessimistic_write' } });
				if (request == null || request.requestStatus !== 'pending') return;
				await em.update(MiExpressionDiscussionPost, request.id, { requestStatus: 'graveyard', updatedAt: new Date() });
				await this.recordEvent(em, request, null, 'abandoned');
			});
		}
	}

	@bindThis
	private assertItems(items: ExpressionRequestRegulationItem[]): void {
		if (new Set(items.map(item => item.id)).size !== items.length) throw new ExpressionRequestService.InvalidRequestError();
	}

	@bindThis
	private async lockRequest(em: EntityManager, requestId: MiExpressionDiscussionPost['id'], statuses: ExpressionRequestStatus[]): Promise<MiExpressionDiscussionPost> {
		const request = await em.findOne(MiExpressionDiscussionPost, { where: { id: requestId, kind: 'request' }, lock: { mode: 'pessimistic_write' } });
		if (request == null || request.requestStatus == null || !statuses.includes(request.requestStatus)) throw new ExpressionRequestService.InvalidRequestError();
		return request;
	}

	@bindThis
	private async assertPackOwner(em: EntityManager, request: MiExpressionDiscussionPost, owner: MiUser): Promise<MiExpressionPack> {
		const pack = await em.findOneByOrFail(MiExpressionPack, { id: request.packId });
		if (!await this.expressionDiscussionService.canActAs(owner, pack.userId)) throw new ExpressionRequestService.NotOwnerError();
		return pack;
	}

	@bindThis
	private async assertReviewer(em: EntityManager, request: MiExpressionDiscussionPost, reviewer: MiUser): Promise<MiExpressionPack> {
		const version = await em.findOneByOrFail(MiExpressionRequestRegulationVersion, { id: request.listVersionId! });
		const pack = await em.findOneByOrFail(MiExpressionPack, { id: request.packId });
		if (version.reviewMode === 'owner') {
			if (!await this.expressionDiscussionService.canActAs(reviewer, pack.userId)) throw new ExpressionRequestService.NotOwnerError();
			return pack;
		}
		if (pack.userId === reviewer.id) return pack;
		const policies = await this.expressionDiscussionService.policiesOf(reviewer);
		if (!policies.canReviewExpressionPack && !policies.canNominateExpressionPack) throw new ExpressionRequestService.NotPermittedError();
		return pack;
	}

	@bindThis
	private async recordEvent(em: EntityManager, request: { id: string; packId: string }, userId: MiUser['id'] | null, type: ExpressionDiscussionEventType, data: Record<string, unknown> = {}): Promise<void> {
		await this.expressionDiscussionService.insertEvent(em, request.packId, { parentId: request.id }, userId, type, data);
	}

	@bindThis
	private notify(notifieeId: MiUser['id'], request: { id: string; packId: string }, event: ExpressionRequestNotificationEvent, notifierId: MiUser['id'] | null): void {
		this.notificationService.createNotification(notifieeId, 'expressionRequest', {
			packId: request.packId,
			requestId: request.id,
			event,
		}, notifierId);
	}
}

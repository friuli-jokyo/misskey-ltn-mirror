/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { DataSource, In, IsNull, Not } from 'typeorm';
import { DI } from '@/di-symbols.js';
import { bindThis } from '@/decorators.js';
import { IdService } from '@/core/IdService.js';
import { NotificationService } from '@/core/NotificationService.js';
import { CustomEmojiService } from '@/core/CustomEmojiService.js';
import { ExpressionPackService } from '@/core/ExpressionPackService.js';
import { deleteEmojiExpressions, insertEmojiExpression, isValidExpressionCode } from '@/misc/expression.js';
import { DriveService } from '@/core/DriveService.js';
import { FILE_TYPE_IMAGE } from '@/const.js';
import { MiDriveFile } from '@/models/DriveFile.js';
import { MiEmoji } from '@/models/Emoji.js';
import { MiExpression } from '@/models/Expression.js';
import { MiExpressionChecklistVersion } from '@/models/ExpressionChecklistVersion.js';
import { MiExpressionPack } from '@/models/ExpressionPack.js';
import { MiExpressionPackVersion } from '@/models/ExpressionPackVersion.js';
import { MiExpressionPackVersionEmoji } from '@/models/ExpressionPackVersionEmoji.js';
import { MiExpressionPackVersionItem } from '@/models/ExpressionPackVersionItem.js';
import { MiExpressionReviewerRecord } from '@/models/ExpressionReview.js';
import { ExpressionDiscussionService, isAllMet } from '@/core/ExpressionDiscussionService.js';
import { pushReviewHistory } from '@/misc/review-kappa.js';
import type { ExpressionChecklistItem } from '@/models/ExpressionChecklistVersion.js';
import type { ExpressionPackVersionStatus } from '@/models/ExpressionPackVersion.js';
import type { ExpressionDiscussionEventType, ExpressionReviewJudgement } from '@/models/ExpressionDiscussion.js';
import type { ExpressionReviewNotificationEvent } from '@/models/Notification.js';
import { MetaService } from '@/core/MetaService.js';
import { GlobalEventService } from '@/core/GlobalEventService.js';
import type { MiMeta, MiUser } from '@/models/_.js';
import type { EntityManager } from 'typeorm';

export { isValidExpressionCode };

export type ExpressionDraftItem = {
	expressionId?: MiExpression['id'];
	fileId?: MiDriveFile['id'];
	code: string;
	name: string;
	description?: string | null;
	license?: string | null;
	aliases?: string[];
};

const draftStatuses: ExpressionPackVersionStatus[] = ['wip', 'pending'];
const inFlightStatuses: ExpressionPackVersionStatus[] = ['wip', 'pending', 'qualified'];
const reviewableStatuses: ExpressionPackVersionStatus[] = ['pending', 'qualified'];

@Injectable()
export class ExpressionReviewService {
	public static NoSuchPackError = class extends Error {};
	public static NoSuchVersionError = class extends Error {};
	public static NotOwnerError = class extends Error {};
	public static NotPermittedError = class extends Error {};
	public static TooManyDraftsError = class extends Error {};
	public static TooManyEmojisError = class extends Error {};
	public static InvalidItemError = class extends Error {};
	public static NoSuchFileError = class extends Error {};
	public static NotAnImageError = class extends Error {};

	public static InvalidStatusError = class extends Error {};
	public static NoChecklistError = class extends Error {};
	public static NotEnoughHeartsError = class extends Error {};

	constructor(
		@Inject(DI.db)
		private db: DataSource,

		@Inject(DI.meta)
		private meta: MiMeta,

		private idService: IdService,
		private notificationService: NotificationService,
		private customEmojiService: CustomEmojiService,
		private expressionPackService: ExpressionPackService,
		private metaService: MetaService,
		private driveService: DriveService,
		private expressionDiscussionService: ExpressionDiscussionService,
		private globalEventService: GlobalEventService,
	) {
	}

	@bindThis
	public async createPack(owner: MiUser, values: { name: string; description: string | null }): Promise<MiExpressionPack> {
		const policies = await this.expressionDiscussionService.policiesOf(owner);
		if (!policies.canCreateExpressionPack) throw new ExpressionReviewService.NotPermittedError();
		await this.assertEnabled();

		const pack = {
			id: this.idService.gen(),
			updatedAt: new Date(),
			userId: owner.id,
			name: values.name,
			description: values.description,
			currentVersionId: null,
			autoSubscribe: false,
		} satisfies Partial<MiExpressionPack>;
		await this.db.getRepository(MiExpressionPack).insert(pack);
		return await this.db.getRepository(MiExpressionPack).findOneByOrFail({ id: pack.id });
	}

	@bindThis
	public async updatePack(owner: MiUser, packId: MiExpressionPack['id'], values: { name?: string; description?: string | null }): Promise<void> {
		const pack = await this.db.getRepository(MiExpressionPack).findOneBy({ id: packId });
		if (pack == null) throw new ExpressionReviewService.NoSuchPackError();
		if (!await this.expressionDiscussionService.canActAs(owner, pack.userId)) throw new ExpressionReviewService.NotOwnerError();

		await this.db.getRepository(MiExpressionPack).update(pack.id, { ...values, updatedAt: new Date() });
	}

	@bindThis
	public async createDraft(owner: MiUser, packId: MiExpressionPack['id'], items: ExpressionDraftItem[]): Promise<MiExpressionPackVersion> {
		const policies = await this.expressionDiscussionService.policiesOf(owner);
		if (!policies.canCreateExpressionPack) throw new ExpressionReviewService.NotPermittedError();
		await this.assertEnabled();
		if (items.length === 0) throw new ExpressionReviewService.InvalidItemError();
		if (items.length > policies.emojiEachExpressionPackVersionsLimit) throw new ExpressionReviewService.TooManyEmojisError();

		const codes = new Set<string>();
		for (const item of items) {
			if (!isValidExpressionCode(item.code)) throw new ExpressionReviewService.InvalidItemError();
			if (codes.has(item.code)) throw new ExpressionReviewService.InvalidItemError();
			codes.add(item.code);
			if ((item.expressionId == null) === (item.fileId == null)) throw new ExpressionReviewService.InvalidItemError();
		}

		const created = await this.db.transaction(async em => {
			const pack = await em.findOne(MiExpressionPack, { where: { id: packId }, lock: { mode: 'pessimistic_write' } });
			if (pack == null) throw new ExpressionReviewService.NoSuchPackError();
			if (!await this.expressionDiscussionService.canActAs(owner, pack.userId)) throw new ExpressionReviewService.NotOwnerError();

			const drafts: { packId: string }[] = await em.query(`
				SELECT "v"."packId" FROM "expression_pack_version" "v" JOIN "expression_pack" "p" ON "p"."id" = "v"."packId"
				WHERE "p"."userId" = $1 AND "v"."status" = ANY($2)
			`, [owner.id, draftStatuses]);
			if (drafts.filter(x => x.packId !== pack.id).length >= policies.expressionPackDraftLimit) throw new ExpressionReviewService.TooManyDraftsError();

			const carriedIds = items.map(x => x.expressionId).filter(x => x != null);
			if (carriedIds.length > 0) {
				const carried: { id: string }[] = await em.query(`
					SELECT DISTINCT "i"."expressionId" AS "id"
					FROM "expression_pack_version_item" "i"
					JOIN "expression_pack_version" "v" ON "v"."id" = "i"."versionId"
					JOIN "expression" "x" ON "x"."id" = "i"."expressionId"
					WHERE "v"."packId" = $1 AND "i"."expressionId" = ANY($2) AND "x"."revokedAt" IS NULL
				`, [pack.id, carriedIds]);
				if (carried.length !== new Set(carriedIds).size) throw new ExpressionReviewService.InvalidItemError();
			}

			const fileIds = items.map(x => x.fileId).filter(x => x != null);
			const files = fileIds.length > 0 ? await em.findBy(MiDriveFile, { id: In(fileIds), userId: owner.id }) : [];
			const filesById = new Map(files.map(file => [file.id, file]));
			for (const fileId of fileIds) {
				const file = filesById.get(fileId);
				if (file == null) throw new ExpressionReviewService.NoSuchFileError();
				if (!FILE_TYPE_IMAGE.includes(file.type)) throw new ExpressionReviewService.NotAnImageError();
			}

			const inFlight = await em.find(MiExpressionPackVersion, { where: { packId: pack.id, status: In(inFlightStatuses) }, lock: { mode: 'pessimistic_write' } });
			const wip = inFlight.find(x => x.status === 'wip');
			let version: { id: MiExpressionPackVersion['id']; packId: MiExpressionPack['id'] };
			let droppedIds: MiExpression['id'][] = [];
			if (wip != null) {
				const kept = new Set(carriedIds);
				droppedIds = (await em.findBy(MiExpressionPackVersionItem, { versionId: wip.id })).map(x => x.expressionId).filter(id => !kept.has(id));
				await em.delete(MiExpressionPackVersionEmoji, { versionId: wip.id });
				await em.delete(MiExpressionPackVersionItem, { versionId: wip.id });
				await em.update(MiExpressionPackVersion, wip.id, { updatedAt: new Date() });
				version = wip;
			} else {
				for (const replaced of inFlight) {
					await em.update(MiExpressionPackVersion, replaced.id, { status: 'graveyard', statusChangedAt: new Date() });
					await this.recordEvent(em, replaced, owner.id, 'replaced');
				}

				const [{ max }]: { max: number | null }[] = await em.query('SELECT max("number") AS "max" FROM "expression_pack_version" WHERE "packId" = $1', [pack.id]);
				const now = new Date();
				const created = {
					id: this.idService.gen(),
					packId: pack.id,
					number: (max ?? 0) + 1,
					status: 'wip',
					statusChangedAt: now,
					updatedAt: now,
					approvedAt: null,
					nominatorId: null,
				} satisfies Partial<MiExpressionPackVersion>;
				await em.insert(MiExpressionPackVersion, created);
				await this.recordEvent(em, created, owner.id, 'created');
				version = created;
			}

			for (const item of items) {
				let expressionId = item.expressionId;
				if (expressionId == null) {
					const file = filesById.get(item.fileId!)!;
					const id = this.idService.gen();
					await insertEmojiExpression(em, {
						id,
						name: `_${id}`,
						host: null,
						updatedAt: new Date(),
						originalUrl: file.url,
						publicUrl: file.webpublicUrl ?? file.url,
						type: file.webpublicType ?? file.type,
						fileId: file.id,
						license: item.license ?? null,
					});
					expressionId = id;
				}

				await em.insert(MiExpressionPackVersionItem, {
					versionId: version.id,
					expressionId,
					name: item.name,
					description: item.description ?? null,
					license: item.license ?? null,
				});
				await em.insert(MiExpressionPackVersionEmoji, {
					versionId: version.id,
					emojiId: expressionId,
					code: item.code,
					aliases: item.aliases ?? [],
				});
			}

			if (droppedIds.length > 0) {
				const placed = new Set((await em.findBy(MiExpressionPackVersionItem, { expressionId: In(droppedIds) })).map(x => x.expressionId));
				await deleteEmojiExpressions(em, droppedIds.filter(id => !placed.has(id)));
			}

			return version;
		});

		return await this.db.getRepository(MiExpressionPackVersion).findOneByOrFail({ id: created.id });
	}

	@bindThis
	public async submit(owner: MiUser, versionId: MiExpressionPackVersion['id']): Promise<void> {
		await this.assertEnabled();
		const { pack, version } = await this.db.transaction(async em => {
			const version = await this.lockVersion(em, versionId, ['wip']);
			await this.assertOwner(em, version, owner);
			await em.update(MiExpressionPackVersion, version.id, { status: 'pending', statusChangedAt: new Date() });
			await this.recordEvent(em, version, owner.id, 'submitted');
			return { pack: await em.findOneByOrFail(MiExpressionPack, { id: version.packId }), version };
		});
		this.announcePending(pack, version);
	}

	@bindThis
	public async unsubmit(owner: MiUser, versionId: MiExpressionPackVersion['id']): Promise<void> {
		await this.db.transaction(async em => {
			const version = await this.lockVersion(em, versionId, ['pending']);
			await this.assertOwner(em, version, owner);
			await em.update(MiExpressionPackVersion, version.id, { status: 'wip', statusChangedAt: new Date() });
			await this.recordEvent(em, version, owner.id, 'unsubmitted');
		});
	}

	@bindThis
	public async getCurrentChecklist(): Promise<MiExpressionChecklistVersion | null> {
		return await this.db.getRepository(MiExpressionChecklistVersion).findOne({ where: {}, order: { id: 'DESC' } });
	}

	@bindThis
	public async review(reviewer: MiUser, versionId: MiExpressionPackVersion['id'], judgements: ExpressionReviewJudgement[], text: string | null): Promise<void> {
		const policies = await this.assertReviewer(reviewer);
		const checklist = await this.getCurrentChecklist();
		if (checklist == null) throw new ExpressionReviewService.NoChecklistError();
		const byNominator = policies.canNominateExpressionPack;
		const byModerator = await this.expressionDiscussionService.isModerator(reviewer);
		const allMet = isAllMet(judgements);

		const result = await this.db.transaction(async em => {
			const version = await this.lockVersion(em, versionId, reviewableStatuses);
			const pack = await em.findOneByOrFail(MiExpressionPack, { id: version.packId });
			await this.assertJudgements(em, version, checklist, judgements);

			if (byNominator && !byModerator && allMet && version.status === 'pending') {
				const hearts = await this.expressionDiscussionService.hearts(em, { versionId: version.id }, checklist.id, [pack.userId, reviewer.id]);
				if (hearts.length < this.meta.expressionRequiredHeartCount) throw new ExpressionReviewService.NotEnoughHeartsError();
			}

			if (byNominator) await this.judgeReviewers(em, version, pack, checklist.id, reviewer.id, !allMet);
			const reviewId = await this.expressionDiscussionService.insertReview(em, pack.id, { versionId: version.id }, reviewer.id, checklist.id, judgements, text);

			if (byNominator && allMet && version.status === 'pending') {
				await em.update(MiExpressionPackVersion, version.id, { status: 'qualified', statusChangedAt: new Date(), nominatorId: reviewer.id });
				await this.recordEvent(em, version, reviewer.id, 'platinumHearted', { reviewId });
				return { version, pack, event: 'platinumHearted' as const };
			}

			if (byNominator && !allMet) {
				await this.recordEvent(em, version, reviewer.id, 'heartsReset', { reviewId });
				if (version.status === 'qualified') {
					await em.update(MiExpressionPackVersion, version.id, { status: 'pending', statusChangedAt: new Date(), nominatorId: null });
					await this.recordEvent(em, version, reviewer.id, 'disqualified', { reviewId });
					return { version, pack, event: 'disqualified' as const };
				}
			}

			return { version, pack, event: allMet ? 'hearted' as const : 'issued' as const };
		});

		this.notifyOwner(result.pack, result.version, result.event, reviewer.id);
		if (result.event === 'disqualified') this.announcePending(result.pack, result.version);
	}

	@bindThis
	public async reviseChecklist(moderator: MiUser, items: ExpressionChecklistItem[]): Promise<MiExpressionChecklistVersion> {
		const ids = new Set<string>();
		for (const item of items) {
			if (ids.has(item.id)) throw new ExpressionReviewService.InvalidItemError();
			ids.add(item.id);
		}

		const reverted: { pack: MiExpressionPack; version: MiExpressionPackVersion }[] = [];
		const checklist = await this.db.transaction(async em => {
			const checklist = { id: this.idService.gen(), items };
			await em.insert(MiExpressionChecklistVersion, checklist);

			const versions = await em.find(MiExpressionPackVersion, { where: { status: In(reviewableStatuses) }, lock: { mode: 'pessimistic_write' } });
			for (const version of versions) {
				if (version.status === 'qualified') {
					await em.update(MiExpressionPackVersion, version.id, { status: 'pending', statusChangedAt: new Date(), nominatorId: null });
				}
				await this.recordEvent(em, version, moderator.id, 'revertedByChecklist', { checklistVersionId: checklist.id, fromQualified: version.status === 'qualified' });
				reverted.push({ version, pack: await em.findOneByOrFail(MiExpressionPack, { id: version.packId }) });
			}

			return checklist;
		});

		for (const { pack, version } of reverted) {
			this.notifyOwner(pack, version, 'revertedByChecklist', null);
			if (version.status === 'qualified') this.announcePending(pack, version);
		}

		return await this.db.getRepository(MiExpressionChecklistVersion).findOneByOrFail({ id: checklist.id });
	}

	@bindThis
	public async tick(now = new Date()): Promise<void> {
		const qualifyDeadline = new Date(now.getTime() - this.meta.expressionQualifyPeriodHours * 60 * 60 * 1000);
		const due = await this.db.getRepository(MiExpressionPackVersion).createQueryBuilder('v')
			.where('v.status = :status', { status: 'qualified' })
			.andWhere('v.statusChangedAt <= :deadline', { deadline: qualifyDeadline })
			.getMany();
		for (const version of due) {
			await this.approve(version.id);
		}

		const graveyardDeadline = now.getTime() - this.meta.expressionGraveyardPeriodDays * 24 * 60 * 60 * 1000;
		const drafts = await this.db.getRepository(MiExpressionPackVersion).findBy({ status: In(draftStatuses) });
		for (const draft of drafts.filter(x => x.updatedAt.getTime() <= graveyardDeadline)) {
			await this.graveyard(draft.id);
		}
	}

	@bindThis
	public async withdraw(moderator: MiUser, versionId: MiExpressionPackVersion['id']): Promise<void> {
		const { version, pack } = await this.db.transaction(async em => {
			const version = await this.lockVersion(em, versionId, ['approved']);
			await em.update(MiExpressionPackVersion, version.id, { status: 'graveyard', statusChangedAt: new Date() });
			await this.recordEvent(em, version, moderator.id, 'withdrawn');
			const pack = await this.refreshCurrentVersion(em, version.packId);
			return { version, pack };
		});

		await this.afterCurrentVersionChanged(pack);
		this.notifyOwner(pack, version, 'withdrawn', null);
	}

	@bindThis
	public async revoke(moderator: MiUser, expressionId: MiExpression['id']): Promise<void> {
		const affected = await this.db.transaction(async em => {
			const expression = await em.findOne(MiExpression, { where: { id: expressionId }, lock: { mode: 'pessimistic_write' } });
			if (expression == null) throw new ExpressionReviewService.InvalidItemError();
			if (expression.revokedAt == null) await em.update(MiExpression, expression.id, { revokedAt: new Date() });

			const versions = await em.createQueryBuilder(MiExpressionPackVersion, 'v')
				.innerJoin(MiExpressionPackVersionItem, 'i', 'i.versionId = v.id')
				.where('i.expressionId = :expressionId', { expressionId })
				.andWhere('v.status IN (:...statuses)', { statuses: ['approved', ...inFlightStatuses] })
				.setLock('pessimistic_write')
				.getMany();

			const affected: { pack: MiExpressionPack; version: MiExpressionPackVersion }[] = [];
			for (const version of versions) {
				await em.update(MiExpressionPackVersion, version.id, { status: 'graveyard', statusChangedAt: new Date() });
				const emoji = await em.findOneBy(MiExpressionPackVersionEmoji, { versionId: version.id, emojiId: expressionId });
				await this.recordEvent(em, version, moderator.id, version.status === 'approved' ? 'revoked' : 'graveyarded', { cause: 'revoke', expressionId, code: emoji?.code ?? null });
				affected.push({ version, pack: await this.refreshCurrentVersion(em, version.packId) });
			}
			return affected;
		});

		this.customEmojiService.forgetEmoji(expressionId);
		for (const { pack, version } of affected) {
			await this.afterCurrentVersionChanged(pack);
			this.notifyOwner(pack, version, version.status === 'approved' ? 'revoked' : 'graveyarded', null);
		}
	}

	@bindThis
	public async delete(moderator: MiUser, expressionId: MiExpression['id']): Promise<void> {
		await this.revoke(moderator, expressionId);
		const emoji = await this.db.getRepository(MiEmoji).findOneBy({ id: expressionId });
		await deleteEmojiExpressions(this.db, [expressionId]);
		this.customEmojiService.forgetEmoji(expressionId);
		if (emoji?.fileId != null) {
			const file = await this.db.getRepository(MiDriveFile).findOneBy({ id: emoji.fileId });
			if (file != null) await this.driveService.deleteFileSync(file, false, moderator);
		}
	}

	@bindThis
	public async withdrawLegacy(moderator: MiUser): Promise<void> {
		const versions: { id: string }[] = await this.db.query(`
			SELECT DISTINCT "v"."id" FROM "expression_pack_version" "v"
			JOIN "expression_pack_version_item" "i" ON "i"."versionId" = "v"."id"
			JOIN "expression" "x" ON "x"."id" = "i"."expressionId"
			WHERE "x"."isLegacy" AND "v"."status" = 'approved'
		`);
		for (const { id } of versions) {
			await this.withdraw(moderator, id);
		}
		await this.metaService.update({ legacyEmojisWithdrawn: true });
		await this.customEmojiService.refreshAutoSubscribedEmojiCodes();
	}

	@bindThis
	public async graveyardAllOf(owner: MiUser['id']): Promise<void> {
		await this.db.transaction(async em => {
			const versions = await em.createQueryBuilder(MiExpressionPackVersion, 'v')
				.innerJoin(MiExpressionPack, 'p', 'p.id = v.packId')
				.where('p.userId = :owner', { owner })
				.andWhere('v.status IN (:...statuses)', { statuses: inFlightStatuses })
				.setLock('pessimistic_write')
				.getMany();
			for (const version of versions) {
				await em.update(MiExpressionPackVersion, version.id, { status: 'graveyard', statusChangedAt: new Date() });
				await this.recordEvent(em, version, null, 'graveyarded', { cause: 'accountDeletion' });
			}
		});
	}

	@bindThis
	private async refreshCurrentVersion(em: EntityManager, packId: MiExpressionPack['id']): Promise<MiExpressionPack> {
		const latest = await em.findOne(MiExpressionPackVersion, { where: { packId, status: 'approved' }, order: { number: 'DESC' } });
		await em.update(MiExpressionPack, packId, { currentVersionId: latest?.id ?? null, updatedAt: new Date() });
		return await em.findOneByOrFail(MiExpressionPack, { id: packId });
	}

	@bindThis
	private async afterCurrentVersionChanged(pack: MiExpressionPack): Promise<void> {
		if (pack.autoSubscribe) {
			await this.customEmojiService.refreshAutoSubscribedEmojiCodes();
		} else {
			await this.expressionPackService.assignCodesForSubscribers(pack.id);
		}
	}

	@bindThis
	public async approve(versionId: MiExpressionPackVersion['id']): Promise<void> {
		const result = await this.db.transaction(async em => {
			const version = await em.findOne(MiExpressionPackVersion, { where: { id: versionId }, lock: { mode: 'pessimistic_write' } });
			if (version == null || version.status !== 'qualified') return null;
			const pack = await em.findOneByOrFail(MiExpressionPack, { id: version.packId });

			const now = new Date();
			await em.update(MiExpressionPackVersion, version.id, { status: 'approved', statusChangedAt: now, approvedAt: now });
			await em.update(MiExpressionPack, pack.id, { currentVersionId: version.id, updatedAt: now });
			await this.releaseFiles(em, version);

			await this.recordEvent(em, version, null, 'approved');
			return { version, pack };
		});
		if (result == null) return;

		await this.expressionPackService.assignCodesForSubscribers(result.pack.id);
		if (result.pack.autoSubscribe) await this.customEmojiService.refreshAutoSubscribedEmojiCodes();
		this.notifyOwner(result.pack, result.version, 'approved', null);
	}

	@bindThis
	public async changeStatus(moderator: MiUser, versionId: MiExpressionPackVersion['id'], status: ExpressionPackVersionStatus): Promise<void> {
		const result = await this.db.transaction(async em => {
			const version = await em.findOne(MiExpressionPackVersion, { where: { id: versionId }, lock: { mode: 'pessimistic_write' } });
			if (version == null) throw new ExpressionReviewService.NoSuchVersionError();
			if (version.status === status) return null;
			const pack = await em.findOne(MiExpressionPack, { where: { id: version.packId }, lock: { mode: 'pessimistic_write' } });
			if (pack == null) throw new ExpressionReviewService.NoSuchPackError();

			const now = new Date();
			await em.update(MiExpressionPackVersion, version.id, {
				status,
				statusChangedAt: now,
				...(draftStatuses.includes(status) ? { updatedAt: now } : {}),
				...(status === 'approved' && version.approvedAt == null ? { approvedAt: now } : {}),
				...(status === 'qualified' ? { nominatorId: moderator.id } : version.status === 'qualified' && status !== 'approved' ? { nominatorId: null } : {}),
			});
			if (status === 'approved') await this.releaseFiles(em, version);
			await this.recordEvent(em, version, moderator.id, 'statusChanged', { from: version.status, to: status });

			const refreshed = await this.refreshCurrentVersion(em, pack.id);
			return { version, pack: refreshed, currentChanged: refreshed.currentVersionId !== pack.currentVersionId };
		});
		if (result == null) return;

		if (result.currentChanged) await this.afterCurrentVersionChanged(result.pack);
		this.notifyOwner(result.pack, result.version, 'statusChanged', null, status);
		if (status === 'pending') this.announcePending(result.pack, result.version);
	}

	@bindThis
	private announcePending(pack: MiExpressionPack, version: { id: MiExpressionPackVersion['id'] }): void {
		this.globalEventService.publishBroadcastStream('expressionPackPending', { packId: pack.id, versionId: version.id, userId: pack.userId });
	}

	@bindThis
	private async releaseFiles(em: EntityManager, version: MiExpressionPackVersion): Promise<void> {
		const emojis = await em.createQueryBuilder(MiEmoji, 'e')
			.innerJoin(MiExpressionPackVersionItem, 'i', 'i.expressionId = e.id')
			.where('i.versionId = :versionId', { versionId: version.id })
			.andWhere('e.fileId IS NOT NULL')
			.getMany();
		const fileIds = emojis.map(x => x.fileId).filter(x => x != null);
		if (fileIds.length > 0) {
			await em.update(MiDriveFile, { id: In(fileIds), userId: Not(IsNull()) }, { userId: null, userHost: null, folderId: null });
		}
	}

	@bindThis
	public async graveyard(versionId: MiExpressionPackVersion['id']): Promise<void> {
		const result = await this.db.transaction(async em => {
			const version = await em.findOne(MiExpressionPackVersion, { where: { id: versionId }, lock: { mode: 'pessimistic_write' } });
			if (version == null || !draftStatuses.includes(version.status)) return null;
			await em.update(MiExpressionPackVersion, version.id, { status: 'graveyard', statusChangedAt: new Date() });
			await this.recordEvent(em, version, null, 'graveyarded', { cause: 'period' });
			return { version, pack: await em.findOneByOrFail(MiExpressionPack, { id: version.packId }) };
		});
		if (result == null) return;

		this.notifyOwner(result.pack, result.version, 'graveyarded', null);
	}

	@bindThis
	private async assertEnabled(): Promise<void> {
		if (await this.getCurrentChecklist() == null) throw new ExpressionReviewService.NoChecklistError();
	}

	@bindThis
	private async assertOwner(em: EntityManager, version: MiExpressionPackVersion, owner: MiUser): Promise<void> {
		const pack = await em.findOneByOrFail(MiExpressionPack, { id: version.packId });
		if (!await this.expressionDiscussionService.canActAs(owner, pack.userId)) throw new ExpressionReviewService.NotOwnerError();
	}

	@bindThis
	private async assertReviewer(reviewer: MiUser) {
		const policies = await this.expressionDiscussionService.policiesOf(reviewer);
		if (!policies.canReviewExpressionPack && !policies.canNominateExpressionPack) throw new ExpressionReviewService.NotPermittedError();
		return policies;
	}

	@bindThis
	private async assertJudgements(em: EntityManager, version: MiExpressionPackVersion, checklist: MiExpressionChecklistVersion, judgements: ExpressionReviewJudgement[]): Promise<void> {
		if (judgements.length !== checklist.items.length) throw new ExpressionReviewService.InvalidItemError();
		const items = await em.find(MiExpressionPackVersionItem, { where: { versionId: version.id }, relations: { expression: true } });
		const kindsById = new Map(items.map(x => [x.expressionId, x.expression!.kind]));
		const judged = new Set<string>();
		for (const judgement of judgements) {
			const item = checklist.items.find(x => x.id === judgement.itemId);
			if (item == null || judged.has(item.id)) throw new ExpressionReviewService.InvalidItemError();
			judged.add(item.id);
			if (judgement.met && judgement.expressionIds.length > 0) throw new ExpressionReviewService.InvalidItemError();
			if (new Set(judgement.expressionIds).size !== judgement.expressionIds.length) throw new ExpressionReviewService.InvalidItemError();
			for (const expressionId of judgement.expressionIds) {
				const kind = kindsById.get(expressionId);
				if (kind == null || !item.kinds.includes(kind)) throw new ExpressionReviewService.InvalidItemError();
			}
		}
	}

	@bindThis
	private async lockVersion(em: EntityManager, versionId: MiExpressionPackVersion['id'], statuses: ExpressionPackVersionStatus[]): Promise<MiExpressionPackVersion> {
		const version = await em.findOne(MiExpressionPackVersion, { where: { id: versionId }, lock: { mode: 'pessimistic_write' } });
		if (version == null) throw new ExpressionReviewService.NoSuchVersionError();
		if (!statuses.includes(version.status)) throw new ExpressionReviewService.InvalidStatusError();
		return version;
	}

	@bindThis
	private async judgeReviewers(em: EntityManager, version: MiExpressionPackVersion, pack: MiExpressionPack, checklistVersionId: string, nominatorId: MiUser['id'], nominatorNonCompliant: boolean): Promise<void> {
		const judged: { userId: string }[] = await em.query('SELECT "userId" FROM "expression_discussion_post" WHERE "versionId" = $1 AND "kind" = \'event\' AND "event" = \'judged\'', [version.id]);
		const judgedIds = new Set(judged.map(x => x.userId));
		const stances = await this.expressionDiscussionService.stances(em, { versionId: version.id }, checklistVersionId);

		for (const [userId, judgements] of stances) {
			if (userId === nominatorId || userId === pack.userId || judgedIds.has(userId)) continue;
			const reviewerNonCompliant = !isAllMet(judgements);
			await em.query('INSERT INTO "expression_reviewer_record" ("userId") VALUES ($1) ON CONFLICT DO NOTHING', [userId]);
			const record = await em.findOneOrFail(MiExpressionReviewerRecord, { where: { userId }, lock: { mode: 'pessimistic_write' } });
			await em.update(MiExpressionReviewerRecord, userId, {
				history: pushReviewHistory(record.history, { reviewerNonCompliant, nominatorNonCompliant }),
				count: record.count + 1,
			});
			await this.recordEvent(em, version, userId, 'judged', { reviewerNonCompliant, nominatorNonCompliant, nominatorId });
		}
	}

	@bindThis
	private async recordEvent(em: EntityManager, version: { id: MiExpressionPackVersion['id']; packId: MiExpressionPack['id'] }, userId: MiUser['id'] | null, type: ExpressionDiscussionEventType, data: Record<string, unknown> = {}): Promise<void> {
		await this.expressionDiscussionService.insertEvent(em, version.packId, { versionId: version.id }, userId, type, data);
	}

	@bindThis
	private notifyOwner(pack: MiExpressionPack, version: MiExpressionPackVersion, event: ExpressionReviewNotificationEvent, notifierId: MiUser['id'] | null, status?: ExpressionPackVersionStatus): void {
		if (pack.userId == null) return;
		this.notificationService.createNotification(pack.userId, 'expressionReview', {
			packId: pack.id,
			versionId: version.id,
			event,
			...(status != null ? { status } : {}),
		}, notifierId);
	}
}

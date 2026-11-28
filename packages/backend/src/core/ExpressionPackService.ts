/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DI } from '@/di-symbols.js';
import { bindThis } from '@/decorators.js';
import { IdService } from '@/core/IdService.js';
import { CustomEmojiService } from '@/core/CustomEmojiService.js';
import { MiExpressionCode } from '@/models/ExpressionCode.js';
import { MiExpressionPack } from '@/models/ExpressionPack.js';
import { MiExpressionPackSubscription } from '@/models/ExpressionPackSubscription.js';
import { MiExpressionPackVersionRead } from '@/models/ExpressionPackVersionRead.js';
import { MiExpressionPackVersionEmoji } from '@/models/ExpressionPackVersionEmoji.js';
import { MiExpressionReviewerRecord } from '@/models/ExpressionReview.js';
import type { ExpressionPackSubscriptionsRepository, MiUser } from '@/models/_.js';
import type { EntityManager } from 'typeorm';

export function nextFreeCode(code: string, taken: ReadonlySet<string>): string {
	if (!taken.has(code)) return code;
	for (let n = 2; ; n++) {
		const candidate = `${code}_${n}`;
		if (!taken.has(candidate)) return candidate;
	}
}

@Injectable()
export class ExpressionPackService {
	public static NoSuchPackError = class extends Error {};
	public static NotApprovedError = class extends Error {};
	public static AlreadySubscribedError = class extends Error {};
	public static NotSubscribedError = class extends Error {};

	constructor(
		@Inject(DI.db)
		private db: DataSource,

		@Inject(DI.expressionPackSubscriptionsRepository)
		private expressionPackSubscriptionsRepository: ExpressionPackSubscriptionsRepository,

		private idService: IdService,
		private customEmojiService: CustomEmojiService,
	) {
	}

	@bindThis
	public async subscribe(userId: MiUser['id'], packId: MiExpressionPack['id']): Promise<void> {
		await this.db.transaction(async em => {
			const pack = await em.findOneBy(MiExpressionPack, { id: packId });
			if (pack == null) throw new ExpressionPackService.NoSuchPackError();
			if (pack.currentVersionId == null) throw new ExpressionPackService.NotApprovedError();
			if (pack.autoSubscribe) throw new ExpressionPackService.AlreadySubscribedError();

			if (await em.existsBy(MiExpressionPackSubscription, { userId, packId })) throw new ExpressionPackService.AlreadySubscribedError();
			await em.insert(MiExpressionPackSubscription, { id: this.idService.gen(), userId, packId });

			await this.assignCodesIn(em, userId, pack);
		});

		await this.customEmojiService.refreshUserEmojiCodes(userId);
	}

	@bindThis
	public async unsubscribe(userId: MiUser['id'], packId: MiExpressionPack['id']): Promise<void> {
		await this.db.transaction(async em => {
			const deleted = await em.delete(MiExpressionPackSubscription, { userId, packId });
			if (deleted.affected === 0) throw new ExpressionPackService.NotSubscribedError();
			await em.delete(MiExpressionCode, { userId, packId });
		});

		await this.customEmojiService.refreshUserEmojiCodes(userId);
	}

	@bindThis
	public async assignCodesForSubscribers(packId: MiExpressionPack['id']): Promise<void> {
		const pack = await this.db.getRepository(MiExpressionPack).findOneBy({ id: packId });
		if (pack == null || pack.currentVersionId == null || pack.autoSubscribe) return;

		let cursor: MiExpressionPackSubscription['id'] | null = null;
		while (true) {
			const query = this.expressionPackSubscriptionsRepository.createQueryBuilder('s')
				.where('s.packId = :packId', { packId })
				.orderBy('s.id', 'ASC')
				.limit(100);
			if (cursor != null) query.andWhere('s.id > :cursor', { cursor });
			const subscriptions = await query.getMany();
			if (subscriptions.length === 0) break;
			cursor = subscriptions.at(-1)!.id;

			for (const subscription of subscriptions) {
				await this.db.transaction(async em => {
					await this.assignCodesIn(em, subscription.userId, pack);
				});
				await this.customEmojiService.refreshUserEmojiCodes(subscription.userId);
			}
		}
	}

	@bindThis
	private async assignCodesIn(em: EntityManager, userId: MiUser['id'], pack: MiExpressionPack): Promise<void> {
		if (pack.currentVersionId == null) return;

		await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`expression_code:${userId}`]);

		const packCodes = (await em.find(MiExpressionPackVersionEmoji, {
			select: { code: true },
			where: { versionId: pack.currentVersionId },
			order: { code: 'ASC' },
		})).map(x => x.code);

		const existing = await em.find(MiExpressionCode, { where: { userId } });
		const assigned = new Set(existing.filter(x => x.packId === pack.id).map(x => x.packCode));
		const taken = new Set([
			...(await this.customEmojiService.getAutoSubscribedEmojiCodes()).keys(),
			...existing.map(x => x.userCode),
		]);

		const rows: MiExpressionCode[] = [];
		for (const packCode of packCodes) {
			if (assigned.has(packCode)) continue;
			const userCode = nextFreeCode(packCode, taken);
			taken.add(userCode);
			rows.push({ userId, userCode, packId: pack.id, packCode } as MiExpressionCode);
		}

		if (rows.length > 0) await em.insert(MiExpressionCode, rows);
	}

	@bindThis
	public async deleteUserDataOf(userId: MiUser['id']): Promise<void> {
		await this.db.transaction(async em => {
			await em.delete(MiExpressionCode, { userId });
			await em.delete(MiExpressionPackSubscription, { userId });
			await em.delete(MiExpressionPackVersionRead, { userId });
			await em.delete(MiExpressionReviewerRecord, { userId });
		});
		await this.customEmojiService.refreshUserEmojiCodes(userId);
	}
}


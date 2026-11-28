/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import type { ExpressionPacksRepository } from '@/models/_.js';
import { ExpressionPackEntityService } from '@/core/entities/ExpressionPackEntityService.js';
import { QueryService } from '@/core/QueryService.js';
import { DI } from '@/di-symbols.js';
import { expressionPackVersionStatuses } from '@/models/ExpressionPackVersion.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: false,

	kind: 'read:account',

	res: {
		type: 'array',
		optional: false, nullable: false,
		items: {
			type: 'object',
			optional: false, nullable: false,
			ref: 'ExpressionPack',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		userId: { type: 'string', format: 'misskey:id', nullable: true },
		status: { type: 'string', enum: [...expressionPackVersionStatuses, 'alumni'] },
		limit: { type: 'integer', minimum: 1, maximum: 100, default: 10 },
		sinceId: { type: 'string', format: 'misskey:id' },
		untilId: { type: 'string', format: 'misskey:id' },
	},
	required: [],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.expressionPacksRepository)
		private expressionPacksRepository: ExpressionPacksRepository,

		private expressionPackEntityService: ExpressionPackEntityService,
		private queryService: QueryService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const query = this.queryService.makePaginationQuery(this.expressionPacksRepository.createQueryBuilder('pack'), ps.sinceId, ps.untilId);

			if (!await this.expressionPackEntityService.isDiscussionViewer(me)) {
				if (me != null) {
					query.andWhere('(pack.currentVersionId IS NOT NULL OR pack.userId = :meId)', { meId: me.id });
				} else {
					query.andWhere('pack.currentVersionId IS NOT NULL');
				}
			}

			if (ps.userId === null) {
				query.andWhere('pack.userId IS NULL');
			} else if (ps.userId !== undefined) {
				query.andWhere('pack.userId = :userId', { userId: ps.userId });
			}

			if (ps.status != null) {
				query.andWhere('(SELECT "v"."status" FROM "expression_pack_version" "v" WHERE "v"."packId" = "pack"."id" ORDER BY "v"."number" DESC LIMIT 1) = :status', { status: ps.status === 'alumni' ? 'approved' : ps.status });
				if (ps.status === 'alumni') query.andWhere('pack.userId IS NULL');
				if (ps.status === 'approved') query.andWhere('pack.userId IS NOT NULL');
			}

			const packs = await query.limit(ps.limit).getMany();

			return await this.expressionPackEntityService.packMany(packs, me, { detail: true });
		});
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ExpressionPackEntityService } from '@/core/entities/ExpressionPackEntityService.js';
import { QueryService } from '@/core/QueryService.js';
import { expressionPackVersionStatuses } from '@/models/ExpressionPackVersion.js';
import type { ExpressionPackVersionsRepository } from '@/models/_.js';
import { DI } from '@/di-symbols.js';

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
			ref: 'ExpressionPackVersion',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		packId: { type: 'string', format: 'misskey:id' },
		status: { type: 'string', enum: expressionPackVersionStatuses },
		limit: { type: 'integer', minimum: 1, maximum: 100, default: 10 },
		sinceId: { type: 'string', format: 'misskey:id' },
		untilId: { type: 'string', format: 'misskey:id' },
	},
	required: [],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.expressionPackVersionsRepository)
		private expressionPackVersionsRepository: ExpressionPackVersionsRepository,

		private expressionPackEntityService: ExpressionPackEntityService,
		private queryService: QueryService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const query = this.queryService.makePaginationQuery(this.expressionPackVersionsRepository.createQueryBuilder('version'), ps.sinceId, ps.untilId)
				.innerJoin('version.pack', 'pack');

			if (ps.packId != null) query.andWhere('version.packId = :packId', { packId: ps.packId });
			if (ps.status != null) query.andWhere('version.status = :status', { status: ps.status });

			if (!await this.expressionPackEntityService.isDiscussionViewer(me)) {
				if (me != null) {
					query.andWhere('(version.status IN (:...public) OR pack.userId = :meId)', { public: ['approved'], meId: me.id });
				} else {
					query.andWhere('version.status IN (:...public)', { public: ['approved'] });
				}
			}

			const versions = await query.limit(ps.limit).getMany();

			return await Promise.all(versions.map(version => this.expressionPackEntityService.packVersion(version, me)));
		});
	}
}

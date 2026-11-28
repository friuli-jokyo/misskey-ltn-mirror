/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import type { ExpressionPacksRepository } from '@/models/_.js';
import { ExpressionPackEntityService } from '@/core/entities/ExpressionPackEntityService.js';
import { DI } from '@/di-symbols.js';
import { ApiError } from '../../../error.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: false,

	kind: 'read:account',

	errors: {
		noSuchPack: {
			message: 'No such expression pack.',
			code: 'NO_SUCH_PACK',
			id: 'd2dc1ff7-ebf9-4c42-8a05-a7edf6029ef2',
		},
	},

	res: {
		type: 'object',
		optional: false, nullable: false,
		ref: 'ExpressionPack',
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		packId: { type: 'string', format: 'misskey:id' },
	},
	required: ['packId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.expressionPacksRepository)
		private expressionPacksRepository: ExpressionPacksRepository,

		private expressionPackEntityService: ExpressionPackEntityService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const pack = await this.expressionPacksRepository.findOneBy({ id: ps.packId });

			if (pack == null || (pack.currentVersionId == null && !await this.expressionPackEntityService.canViewDiscussion(pack, me))) {
				throw new ApiError(meta.errors.noSuchPack);
			}

			return await this.expressionPackEntityService.pack(pack, me, { detail: true });
		});
	}
}

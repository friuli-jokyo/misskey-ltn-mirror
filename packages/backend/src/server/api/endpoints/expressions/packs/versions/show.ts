/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { expressionErrors } from '@/server/api/expression-errors.js';
import { ExpressionPackEntityService } from '@/core/entities/ExpressionPackEntityService.js';
import type { ExpressionPacksRepository, ExpressionPackVersionsRepository } from '@/models/_.js';
import { DI } from '@/di-symbols.js';
import { ApiError } from '../../../../error.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: false,

	kind: 'read:account',

	errors: {
		invalidParam: expressionErrors.invalidParam,
	},

	res: {
		type: 'object',
		optional: false, nullable: false,
		ref: 'ExpressionPackVersion',
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		versionId: { type: 'string', format: 'misskey:id' },
	},
	required: ['versionId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.expressionPacksRepository)
		private expressionPacksRepository: ExpressionPacksRepository,

		@Inject(DI.expressionPackVersionsRepository)
		private expressionPackVersionsRepository: ExpressionPackVersionsRepository,

		private expressionPackEntityService: ExpressionPackEntityService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const version = await this.expressionPackVersionsRepository.findOneBy({ id: ps.versionId });
			if (version == null) throw new ApiError(meta.errors.invalidParam);
			const pack = await this.expressionPacksRepository.findOneByOrFail({ id: version.packId });
			if (!await this.expressionPackEntityService.isVersionVisible(version, pack, me)) throw new ApiError(meta.errors.invalidParam);

			return await this.expressionPackEntityService.packVersion(version, me, { detail: true });
		});
	}
}

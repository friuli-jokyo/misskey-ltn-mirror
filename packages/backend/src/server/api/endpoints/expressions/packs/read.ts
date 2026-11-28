/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { expressionErrors } from '@/server/api/expression-errors.js';
import { ApiError } from '@/server/api/error.js';
import { ExpressionDiscussionService } from '@/core/ExpressionDiscussionService.js';
import type { ExpressionPackVersionsRepository } from '@/models/_.js';
import { DI } from '@/di-symbols.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: true,

	kind: 'write:account',

	errors: {
		invalidParam: expressionErrors.invalidParam,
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
		@Inject(DI.expressionPackVersionsRepository)
		private expressionPackVersionsRepository: ExpressionPackVersionsRepository,

		private expressionDiscussionService: ExpressionDiscussionService,
	) {
		super(meta, paramDef, async (ps, me) => {
			if (!await this.expressionPackVersionsRepository.existsBy({ id: ps.versionId })) throw new ApiError(expressionErrors.invalidParam);
			await this.expressionDiscussionService.readVersion(me.id, ps.versionId);
		});
	}
}

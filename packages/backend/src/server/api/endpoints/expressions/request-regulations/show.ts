/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable, Inject } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { expressionErrors, toExpressionApiError } from '@/server/api/expression-errors.js';
import { ExpressionPackEntityService } from '@/core/entities/ExpressionPackEntityService.js';
import { DI } from '@/di-symbols.js';
import type { ExpressionRequestRegulationsRepository } from '@/models/_.js';
import { ApiError } from '@/server/api/error.js';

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
		ref: 'ExpressionRequestRegulation',
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		regulationId: { type: 'string', format: 'misskey:id' },
	},
	required: ['regulationId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.expressionRequestRegulationsRepository)
		private expressionRequestRegulationsRepository: ExpressionRequestRegulationsRepository,

		private expressionPackEntityService: ExpressionPackEntityService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				const regulation = await this.expressionRequestRegulationsRepository.findOneBy({ id: ps.regulationId });
				if (regulation == null) throw new ApiError(expressionErrors.invalidParam);
				return await this.expressionPackEntityService.packRequestRegulation(regulation);
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

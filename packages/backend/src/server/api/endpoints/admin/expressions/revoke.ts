/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { expressionErrors, toExpressionApiError } from '@/server/api/expression-errors.js';
import { ExpressionReviewService } from '@/core/ExpressionReviewService.js';

export const meta = {
	tags: ['admin', 'expressions'],

	requireCredential: true,
	requireModerator: true,

	kind: 'write:admin:emoji',

	errors: {
		invalidParam: expressionErrors.invalidParam,
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		expressionId: { type: 'string', format: 'misskey:id' },
	},
	required: ['expressionId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionReviewService: ExpressionReviewService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				await this.expressionReviewService.revoke(me, ps.expressionId);
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

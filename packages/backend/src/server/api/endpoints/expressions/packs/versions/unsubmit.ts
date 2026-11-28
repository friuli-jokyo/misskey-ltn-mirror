/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { expressionErrors, toExpressionApiError } from '@/server/api/expression-errors.js';
import { ExpressionReviewService } from '@/core/ExpressionReviewService.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: true,

	kind: 'write:account',

	errors: {
		invalidParam: expressionErrors.invalidParam,
		accessDenied: expressionErrors.accessDenied,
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
		private expressionReviewService: ExpressionReviewService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				await this.expressionReviewService.unsubmit(me, ps.versionId);
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

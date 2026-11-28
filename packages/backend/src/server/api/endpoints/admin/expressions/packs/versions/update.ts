/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { expressionErrors, toExpressionApiError } from '@/server/api/expression-errors.js';
import { ExpressionReviewService } from '@/core/ExpressionReviewService.js';
import { expressionPackVersionStatuses } from '@/models/ExpressionPackVersion.js';

export const meta = {
	tags: ['admin', 'expressions'],

	requireCredential: true,
	requireModerator: true,

	kind: 'write:admin:emoji',

	errors: {
		invalidParam: expressionErrors.invalidParam,
		noSuchPack: expressionErrors.noSuchPack,
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		versionId: { type: 'string', format: 'misskey:id' },
		status: { type: 'string', enum: expressionPackVersionStatuses },
	},
	required: ['versionId', 'status'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionReviewService: ExpressionReviewService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				await this.expressionReviewService.changeStatus(me, ps.versionId, ps.status);
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

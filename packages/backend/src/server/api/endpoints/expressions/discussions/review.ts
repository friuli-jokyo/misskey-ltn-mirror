/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { expressionErrors, toExpressionApiError } from '@/server/api/expression-errors.js';
import { ExpressionReviewService } from '@/core/ExpressionReviewService.js';
import { ExpressionRequestService } from '@/core/ExpressionRequestService.js';
import { ApiError } from '@/server/api/error.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: true,

	kind: 'write:account',

	errors: {
		invalidParam: expressionErrors.invalidParam,
		rolePermissionDenied: expressionErrors.rolePermissionDenied,
		accessDenied: expressionErrors.accessDenied,
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		versionId: { type: 'string', format: 'misskey:id', nullable: true },
		requestId: { type: 'string', format: 'misskey:id', nullable: true },
		judgements: {
			type: 'array',
			minItems: 1,
			items: {
				type: 'object',
				properties: {
					itemId: { type: 'string', minLength: 1, maxLength: 64 },
					met: { type: 'boolean' },
					expressionIds: { type: 'array', uniqueItems: true, items: { type: 'string', format: 'misskey:id' } },
				},
				required: ['itemId', 'met'],
			},
		},
		text: { type: 'string', nullable: true, maxLength: 2048 },
	},
	required: ['judgements'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionReviewService: ExpressionReviewService,
		private expressionRequestService: ExpressionRequestService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				if ((ps.versionId == null) === (ps.requestId == null)) throw new ApiError(expressionErrors.invalidParam);
				const judgements = ps.judgements.map(x => ({ itemId: x.itemId, met: x.met, expressionIds: x.expressionIds ?? [] }));
				if (ps.versionId != null) {
					await this.expressionReviewService.review(me, ps.versionId, judgements, ps.text ?? null);
				} else {
					await this.expressionRequestService.review(me, ps.requestId!, judgements, ps.text ?? null);
				}
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

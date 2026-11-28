/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { expressionErrors, toExpressionApiError } from '@/server/api/expression-errors.js';
import { ExpressionReviewService } from '@/core/ExpressionReviewService.js';
import { ExpressionRequestService } from '@/core/ExpressionRequestService.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: true,

	kind: 'write:account',

	errors: {
		noSuchPack: expressionErrors.noSuchPack,
		accessDenied: expressionErrors.accessDenied,
		invalidParam: expressionErrors.invalidParam,
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		packId: { type: 'string', format: 'misskey:id' },
		name: { type: 'string', minLength: 1, maxLength: 128 },
		description: { type: 'string', nullable: true, maxLength: 2048 },
		requestRegulationId: { type: 'string', format: 'misskey:id', nullable: true },
	},
	required: ['packId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionReviewService: ExpressionReviewService,
		private expressionRequestService: ExpressionRequestService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				await this.expressionReviewService.updatePack(me, ps.packId, { name: ps.name, description: ps.description });
				if (ps.requestRegulationId !== undefined) await this.expressionRequestService.setPackRegulation(me, ps.packId, ps.requestRegulationId);
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

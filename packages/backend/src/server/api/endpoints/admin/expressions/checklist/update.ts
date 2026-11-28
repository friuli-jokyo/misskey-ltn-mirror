/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { expressionErrors, toExpressionApiError } from '@/server/api/expression-errors.js';
import { ExpressionReviewService } from '@/core/ExpressionReviewService.js';
import { ExpressionPackEntityService } from '@/core/entities/ExpressionPackEntityService.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: true,
	requireAdmin: true,

	kind: 'write:admin:meta',

	errors: {
		invalidParam: expressionErrors.invalidParam,
	},

	res: {
		type: 'object',
		optional: false, nullable: false,
		ref: 'ExpressionChecklist',
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		items: {
			type: 'array',
			items: {
				type: 'object',
				properties: {
					id: { type: 'string', minLength: 1, maxLength: 64 },
					text: { type: 'string', minLength: 1, maxLength: 2048 },
					kinds: { type: 'array', minItems: 1, items: { type: 'string', enum: ['emoji'] } },
				},
				required: ['id', 'text', 'kinds'],
			},
		},
	},
	required: ['items'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionReviewService: ExpressionReviewService,
		private expressionPackEntityService: ExpressionPackEntityService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				const checklist = await this.expressionReviewService.reviseChecklist(me, ps.items);
				return this.expressionPackEntityService.packChecklist(checklist);
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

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

	kind: 'write:account',

	requiredRolePolicy: 'canCreateExpressionPack',

	errors: {
		invalidParam: expressionErrors.invalidParam,
		rolePermissionDenied: expressionErrors.rolePermissionDenied,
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
		name: { type: 'string', minLength: 1, maxLength: 128 },
		description: { type: 'string', nullable: true, maxLength: 2048 },
	},
	required: ['name'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionReviewService: ExpressionReviewService,
		private expressionPackEntityService: ExpressionPackEntityService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				const pack = await this.expressionReviewService.createPack(me, { name: ps.name, description: ps.description ?? null });
				return await this.expressionPackEntityService.pack(pack, me, { detail: true });
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

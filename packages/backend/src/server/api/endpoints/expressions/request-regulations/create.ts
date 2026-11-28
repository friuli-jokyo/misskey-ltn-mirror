/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { expressionErrors, toExpressionApiError } from '@/server/api/expression-errors.js';
import { ExpressionRequestService } from '@/core/ExpressionRequestService.js';
import { ExpressionPackEntityService } from '@/core/entities/ExpressionPackEntityService.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: true,

	kind: 'write:account',

	requiredRolePolicy: 'canCreateExpressionPackRequestRegulation',

	errors: {
		invalidParam: expressionErrors.invalidParam,
		rolePermissionDenied: expressionErrors.rolePermissionDenied,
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
		name: { type: 'string', minLength: 1, maxLength: 128 },
		items: {
			type: 'array',
			items: {
				type: 'object',
				properties: {
					id: { type: 'string', minLength: 1, maxLength: 64 },
					text: { type: 'string', minLength: 1, maxLength: 2048 },
				},
				required: ['id', 'text'],
			},
		},
		reviewMode: { type: 'string', enum: ['public', 'owner'] },
		abandonPeriodDays: { type: 'integer', minimum: 1, nullable: true },
	},
	required: ['name', 'items', 'reviewMode'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionRequestService: ExpressionRequestService,
		private expressionPackEntityService: ExpressionPackEntityService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				const regulation = await this.expressionRequestService.createRegulation(me, { name: ps.name, items: ps.items, reviewMode: ps.reviewMode, abandonPeriodDays: ps.abandonPeriodDays ?? null });
				return await this.expressionPackEntityService.packRequestRegulation(regulation);
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { expressionErrors, toExpressionApiError } from '@/server/api/expression-errors.js';
import { ExpressionRequestService } from '@/core/ExpressionRequestService.js';
import { ExpressionDiscussionService } from '@/core/ExpressionDiscussionService.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: true,

	kind: 'write:account',

	requiredRolePolicy: 'canRequestExpressionPack',

	errors: {
		invalidParam: expressionErrors.invalidParam,
		rolePermissionDenied: expressionErrors.rolePermissionDenied,
		noSuchPack: expressionErrors.noSuchPack,
		tooManyRequests: expressionErrors.tooManyRequests,
	},

	res: {
		type: 'object',
		optional: false, nullable: false,
		ref: 'ExpressionDiscussionPost',
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		packId: { type: 'string', format: 'misskey:id' },
		text: { type: 'string', minLength: 1, maxLength: 2048 },
	},
	required: ['packId', 'text'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionRequestService: ExpressionRequestService,
		private expressionDiscussionService: ExpressionDiscussionService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				const request = await this.expressionRequestService.create(me, ps.packId, ps.text);
				return (await this.expressionDiscussionService.packMany([request], me))[0];
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

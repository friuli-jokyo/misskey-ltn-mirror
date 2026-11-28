/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { expressionErrors, toExpressionApiError } from '@/server/api/expression-errors.js';
import { ExpressionDiscussionService } from '@/core/ExpressionDiscussionService.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: true,

	kind: 'read:account',

	errors: {
		noSuchPack: expressionErrors.noSuchPack,
	},

	res: {
		type: 'array',
		optional: false, nullable: false,
		items: {
			type: 'object',
			optional: false, nullable: false,
			ref: 'ExpressionDiscussionPost',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		packId: { type: 'string', format: 'misskey:id' },
		sinceId: { type: 'string', format: 'misskey:id' },
		untilId: { type: 'string', format: 'misskey:id' },
		limit: { type: 'integer', minimum: 1, maximum: 100, default: 30 },
	},
	required: ['packId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionDiscussionService: ExpressionDiscussionService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				return await this.expressionDiscussionService.timeline(me, ps.packId, { sinceId: ps.sinceId, untilId: ps.untilId, limit: ps.limit });
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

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

	kind: 'write:account',

	errors: {
		invalidParam: expressionErrors.invalidParam,
		noSuchPack: expressionErrors.noSuchPack,
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		packId: { type: 'string', format: 'misskey:id' },
		text: { type: 'string', minLength: 1, maxLength: 2048 },
		parentId: { type: 'string', format: 'misskey:id', nullable: true },
	},
	required: ['packId', 'text'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionDiscussionService: ExpressionDiscussionService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				await this.expressionDiscussionService.comment(me, ps.packId, ps.text, ps.parentId ?? null);
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

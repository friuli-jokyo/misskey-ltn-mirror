/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { expressionErrors, toExpressionApiError } from '@/server/api/expression-errors.js';
import { ExpressionDiscussionService } from '@/core/ExpressionDiscussionService.js';

export const meta = {
	tags: ['admin', 'expressions'],

	requireCredential: true,
	requireModerator: true,

	kind: 'write:admin:emoji',

	errors: {
		invalidParam: expressionErrors.invalidParam,
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		postId: { type: 'string', format: 'misskey:id' },
	},
	required: ['postId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionDiscussionService: ExpressionDiscussionService,
	) {
		super(meta, paramDef, async (ps) => {
			try {
				await this.expressionDiscussionService.delete(ps.postId);
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

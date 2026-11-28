/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { expressionErrors, toExpressionApiError } from '@/server/api/expression-errors.js';
import { ExpressionRequestService } from '@/core/ExpressionRequestService.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: true,

	kind: 'write:account',

	errors: {
		invalidParam: expressionErrors.invalidParam,
		accessDenied: expressionErrors.accessDenied,
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		requestId: { type: 'string', format: 'misskey:id' },
		text: { type: 'string', minLength: 1, maxLength: 2048 },
	},
	required: ['requestId', 'text'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionRequestService: ExpressionRequestService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				await this.expressionRequestService.update(me, ps.requestId, ps.text);
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

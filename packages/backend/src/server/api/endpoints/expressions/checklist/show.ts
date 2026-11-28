/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ExpressionReviewService } from '@/core/ExpressionReviewService.js';
import { ExpressionPackEntityService } from '@/core/entities/ExpressionPackEntityService.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: false,

	kind: 'read:account',

	res: {
		type: 'object',
		optional: false, nullable: true,
		ref: 'ExpressionChecklist',
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {},
	required: [],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionReviewService: ExpressionReviewService,
		private expressionPackEntityService: ExpressionPackEntityService,
	) {
		super(meta, paramDef, async () => {
			const checklist = await this.expressionReviewService.getCurrentChecklist();
			return checklist != null ? this.expressionPackEntityService.packChecklist(checklist) : null;
		});
	}
}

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
		noSuchPack: expressionErrors.noSuchPack,
		accessDenied: expressionErrors.accessDenied,
		noSuchFile: expressionErrors.noSuchFile,
		notAnImage: expressionErrors.notAnImage,
		tooManyDrafts: expressionErrors.tooManyDrafts,
		tooManyEmojis: expressionErrors.tooManyEmojis,
	},

	res: {
		type: 'object',
		optional: false, nullable: false,
		ref: 'ExpressionPackVersion',
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		packId: { type: 'string', format: 'misskey:id' },
		items: {
			type: 'array',
			minItems: 1,
			items: {
				type: 'object',
				properties: {
					expressionId: { type: 'string', format: 'misskey:id' },
					fileId: { type: 'string', format: 'misskey:id' },
					code: { type: 'string', minLength: 1, maxLength: 128 },
					name: { type: 'string', minLength: 1, maxLength: 128 },
					description: { type: 'string', nullable: true, maxLength: 2048 },
					license: { type: 'string', nullable: true, maxLength: 1024 },
					aliases: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 128 } },
				},
				required: ['code', 'name'],
			},
		},
	},
	required: ['packId', 'items'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionReviewService: ExpressionReviewService,
		private expressionPackEntityService: ExpressionPackEntityService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				const version = await this.expressionReviewService.createDraft(me, ps.packId, ps.items);
				return await this.expressionPackEntityService.packVersion(version, me, { detail: true });
			} catch (e) {
				throw toExpressionApiError(e) ?? e;
			}
		});
	}
}

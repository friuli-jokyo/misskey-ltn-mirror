/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { CustomEmojiService } from '@/core/CustomEmojiService.js';
import { ApiError } from '../../../error.js';

export const meta = {
	tags: ['admin'],

	requireCredential: true,
	requiredRolePolicy: 'canManageCustomEmojis',
	kind: 'write:admin:emoji',

	errors: {
		expressionCategoryIsPack: {
			message: 'The category of an emoji in a user pack is the pack itself and cannot be changed.',
			code: 'EXPRESSION_CATEGORY_IS_PACK',
			id: '329fca44-dcb3-4dcc-b01d-6ea53fe48c65',
		},
		expressionNotInCurrentVersion: {
			message: 'The emoji is not in the current version of its pack.',
			code: 'EXPRESSION_NOT_IN_CURRENT_VERSION',
			id: '7cdda2af-c4e4-444d-a747-6ca5438d1709',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		ids: { type: 'array', items: {
			type: 'string', format: 'misskey:id',
		} },
		category: {
			type: 'string',
			nullable: true,
			description: 'Use `null` to reset the category.',
		},
	},
	required: ['ids'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private customEmojiService: CustomEmojiService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const error = await this.customEmojiService.setCategoryBulk(ps.ids, ps.category ?? null);
			switch (error) {
				case null: return;
				case 'EXPRESSION_CATEGORY_IS_PACK': throw new ApiError(meta.errors.expressionCategoryIsPack);
				case 'EXPRESSION_NOT_IN_CURRENT_VERSION': throw new ApiError(meta.errors.expressionNotInCurrentVersion);
			}
		});
	}
}

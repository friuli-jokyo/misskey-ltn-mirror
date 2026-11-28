/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ExpressionPackEntityService } from '@/core/entities/ExpressionPackEntityService.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: false,

	kind: 'read:account',

	res: {
		type: 'array',
		optional: false, nullable: false,
		items: {
			type: 'object',
			optional: false, nullable: false,
			ref: 'ExpressionPack',
		},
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
		private expressionPackEntityService: ExpressionPackEntityService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const packs = await this.expressionPackEntityService.findUsablePacks(me);
			return await this.expressionPackEntityService.packMany(packs, me, { detail: true });
		});
	}
}

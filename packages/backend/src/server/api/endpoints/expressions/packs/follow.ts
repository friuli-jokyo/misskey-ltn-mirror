/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ExpressionPackService } from '@/core/ExpressionPackService.js';
import { ApiError } from '../../../error.js';

export const meta = {
	tags: ['expressions'],

	requireCredential: true,

	kind: 'write:account',

	errors: {
		noSuchPack: {
			message: 'No such expression pack.',
			code: 'NO_SUCH_PACK',
			id: '1d9848c8-b374-4c08-8c43-97d96d9026de',
		},
		alreadyFollowing: {
			message: 'You are already following that expression pack.',
			code: 'ALREADY_FOLLOWING',
			id: 'f1174986-0656-4800-85ac-21af52bc6fea',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		packId: { type: 'string', format: 'misskey:id' },
	},
	required: ['packId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private expressionPackService: ExpressionPackService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				await this.expressionPackService.subscribe(me.id, ps.packId);
			} catch (e) {
				if (e instanceof ExpressionPackService.NoSuchPackError) throw new ApiError(meta.errors.noSuchPack);
				if (e instanceof ExpressionPackService.NotApprovedError) throw new ApiError(meta.errors.noSuchPack);
				if (e instanceof ExpressionPackService.AlreadySubscribedError) throw new ApiError(meta.errors.alreadyFollowing);
				throw e;
			}
		});
	}
}

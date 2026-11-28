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
		notFollowing: {
			message: 'You are not following that expression pack.',
			code: 'NOT_FOLLOWING',
			id: 'a7729840-2318-4db9-8b8a-7ad981753a71',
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
				await this.expressionPackService.unsubscribe(me.id, ps.packId);
			} catch (e) {
				if (e instanceof ExpressionPackService.NotSubscribedError) throw new ApiError(meta.errors.notFollowing);
				throw e;
			}
		});
	}
}

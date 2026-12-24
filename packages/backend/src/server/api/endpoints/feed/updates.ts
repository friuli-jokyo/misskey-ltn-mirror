/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { FeedService, feedTimelines } from '@/core/FeedService.js';
import { UserEntityService } from '@/core/entities/UserEntityService.js';
import { ApiError } from '@/server/api/error.js';

export const meta = {
	requireCredential: true,

	kind: 'read:account',

	errors: {
		ltlDisabled: {
			message: 'Local timeline has been disabled.',
			code: 'LTL_DISABLED',
			id: '89e09464-b2ea-4a21-a0bc-f593a0a1866e',
		},

		gtlDisabled: {
			message: 'Global timeline has been disabled.',
			code: 'GTL_DISABLED',
			id: 'eff4284c-4d1f-44d8-b1dd-d803433dd536',
		},

		noSuchList: {
			message: 'No such list.',
			code: 'NO_SUCH_LIST',
			id: '0ef5ea58-88ed-4578-b1c3-1823b3d82343',
		},
	},

	res: {
		type: 'array',
		optional: false, nullable: false,
		items: {
			type: 'object',
			optional: false, nullable: false,
			properties: {
				type: { type: 'string', optional: false, nullable: false, enum: ['clip', 'flash', 'page'] },
				id: { type: 'string', optional: false, nullable: false, format: 'id' },
				title: { type: 'string', optional: false, nullable: false },
				name: { type: 'string', optional: false, nullable: true },
				updatedAt: { type: 'string', optional: false, nullable: false, format: 'date-time' },
				user: { type: 'object', optional: false, nullable: false, ref: 'UserLite' },
			},
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		timeline: { type: 'string', enum: feedTimelines },
		listId: { type: 'string', format: 'misskey:id' },
		limit: { type: 'integer', minimum: 1, maximum: 100, default: 10 },
		untilDate: { type: 'integer' },
		untilId: { type: 'string', format: 'misskey:id' },
	},
	required: ['timeline'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private feedService: FeedService,
		private userEntityService: UserEntityService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const population = await this.feedService.population(me.id, ps.timeline, ps.listId ?? null);
			if (typeof population === 'string' && population !== 'everyone') throw new ApiError(meta.errors[population]);
			const updates = await this.feedService.updates(me.id, population, ps.limit, ps.untilDate != null ? { updatedAt: new Date(ps.untilDate), id: ps.untilId ?? '' } : null);
			const users = new Map((await this.userEntityService.packMany([...new Set(updates.map(update => update.userId))], me)).map(user => [user.id, user]));
			return updates.flatMap(({ type, id, title, name, updatedAt, userId }) => {
				const user = users.get(userId);
				return user != null ? [{ type, id, title, name, updatedAt: updatedAt.toISOString(), user }] : [];
			});
		});
	}
}

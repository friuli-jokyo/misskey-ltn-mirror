/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { FeedService, feedTimelines } from '@/core/FeedService.js';
import { ApiError } from '@/server/api/error.js';
import { GAME_NAMES } from '@/games/names.js';
import { errors } from './api.js';

export const meta = {
	requireCredential: true,

	kind: 'read:account',

	errors: {
		unavailable: errors.unavailable,
	},

	res: {
		type: 'array',
		optional: false, nullable: false,
		items: {
			type: 'object',
			optional: false, nullable: false,
			properties: {
				id: { type: 'string', optional: false, nullable: false },
				game: { type: 'string', optional: false, nullable: false, enum: GAME_NAMES },
				size: { type: 'integer', optional: false, nullable: false },
				users: {
					type: 'array',
					optional: false, nullable: false,
					items: { type: 'object', optional: false, nullable: false, ref: 'UserLite' },
				},
				started: { type: 'boolean', optional: false, nullable: false },
				seated: { type: 'boolean', optional: false, nullable: false },
				invited: { type: 'boolean', optional: false, nullable: false },
				joinable: { type: 'boolean', optional: false, nullable: false },
			},
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		timeline: { type: 'string', enum: feedTimelines },
		listId: { type: 'string', format: 'misskey:id' },
	},
	required: [],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private feedService: FeedService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const rooms = await this.feedService.rooms(me.id, ps.timeline ?? null, ps.listId ?? null);
			if (rooms == null) throw new ApiError(meta.errors.unavailable);
			return rooms;
		});
	}
}

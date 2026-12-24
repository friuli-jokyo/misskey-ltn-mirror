/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import ms from 'ms';
import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { GamesService } from '@/core/GamesService.js';
import { errors, readResponse } from './api.js';

export const meta = {
	requireCredential: true,

	kind: 'write:account',

	limit: {
		duration: ms('1hour'),
		max: 600,
	},

	errors: {
		unavailable: errors.unavailable,
		noSuchRoom: errors.noSuchRoom,
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		roomId: { type: 'string', minLength: 1, maxLength: 64 },
		connection: { type: 'string', minLength: 1, maxLength: 64 },
	},
	required: ['roomId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private gamesService: GamesService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const target = { user: me.id, room: ps.roomId };
			readResponse(ps.connection != null
				? await this.gamesService.request({ type: 'arrive', ...target, connection: ps.connection })
				: await this.gamesService.request({ type: 'republish', ...target }));
		});
	}
}

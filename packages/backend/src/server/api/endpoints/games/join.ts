/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import ms from 'ms';
import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { GamesService } from '@/core/GamesService.js';
import { RoleService } from '@/core/RoleService.js';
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
		seatedElsewhere: errors.seatedElsewhere,
	},

	res: {
		type: 'object',
		optional: false, nullable: false,
		properties: {
			readUrl: { type: 'string', optional: false, nullable: false },
			writeUrl: { type: 'string', optional: false, nullable: true },
			room: { type: 'string', optional: false, nullable: false },
			connection: { type: 'string', optional: false, nullable: false },
			key: { type: 'string', optional: false, nullable: true },
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		roomId: { type: 'string', minLength: 1, maxLength: 64 },
		seat: { type: 'boolean', default: false },
		leaveOther: { type: 'boolean', default: false },
	},
	required: ['roomId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private gamesService: GamesService,
		private roleService: RoleService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const { canPlayGames } = await this.roleService.getUserPolicies(me.id);
			return readResponse(await this.gamesService.request({ type: 'join', user: me.id, room: ps.roomId, seat: ps.seat && canPlayGames, barred: !canPlayGames, leaveOther: ps.leaveOther })).admission;
		});
	}
}

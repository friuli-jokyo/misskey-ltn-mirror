/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import ms from 'ms';
import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { GamesService } from '@/core/GamesService.js';
import { RoleService } from '@/core/RoleService.js';
import { ApiError } from '@/server/api/error.js';
import { GAME_NAMES } from '@/games/names.js';
import { errors, readResponse } from './api.js';

export const meta = {
	requireCredential: true,

	kind: 'write:account',

	requiredRolePolicy: 'canCreateGameRoom',

	limit: {
		duration: ms('1hour'),
		max: 60,
	},

	errors: {
		unavailable: errors.unavailable,
		seatedElsewhere: errors.seatedElsewhere,
		rolePermissionDenied: errors.rolePermissionDenied,
	},

	res: {
		type: 'object',
		optional: false, nullable: false,
		properties: {
			room: { type: 'string', optional: false, nullable: false },
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		game: { type: 'string', enum: GAME_NAMES },
		leaveOther: { type: 'boolean', default: false },
	},
	required: ['game'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private gamesService: GamesService,
		private roleService: RoleService,
	) {
		super(meta, paramDef, async (ps, me) => {
			if (!(await this.roleService.getUserPolicies(me.id)).canPlayGames) throw new ApiError(meta.errors.rolePermissionDenied);
			const { room } = readResponse(await this.gamesService.request({ type: 'create', user: me.id, game: ps.game, leaveOther: ps.leaveOther }));
			return { room };
		});
	}
}

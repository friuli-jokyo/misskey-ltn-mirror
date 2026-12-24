/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import ms from 'ms';
import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { GetterService } from '@/server/api/GetterService.js';
import { ApiError } from '@/server/api/error.js';
import { GamesService } from '@/core/GamesService.js';
import { RoleService } from '@/core/RoleService.js';
import { NotificationService } from '@/core/NotificationService.js';
import { UserBlockingService } from '@/core/UserBlockingService.js';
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

		noSuchUser: {
			message: 'No such user.',
			code: 'NO_SUCH_USER',
			id: '7f1c2b0e-54d3-4a0b-8f5a-1e6b7a9c3d42',
		},

		inviteeCannotPlay: {
			message: 'The user is not assigned to a required role.',
			code: 'INVITEE_CANNOT_PLAY',
			id: 'a33f7c0f-ea34-48cd-a721-e453e9c10c26',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		roomId: { type: 'string', minLength: 1, maxLength: 64 },
		userId: { type: 'string', format: 'misskey:id' },
	},
	required: ['roomId', 'userId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private getterService: GetterService,
		private gamesService: GamesService,
		private roleService: RoleService,
		private userBlockingService: UserBlockingService,
		private notificationService: NotificationService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const user = await this.getterService.getUser(ps.userId).catch(err => {
				if (err.id === '15348ddd-432d-49c2-8a5a-8069753becff') throw new ApiError(meta.errors.noSuchUser);
				throw err;
			});
			if (user.host != null) throw new ApiError(meta.errors.noSuchUser);
			if (!(await this.roleService.getUserPolicies(user.id)).canPlayGames) throw new ApiError(meta.errors.inviteeCannotPlay);
			const response = readResponse(await this.gamesService.request({ type: 'invite', user: me.id, room: ps.roomId, invitee: user.id }));
			if (response.type !== 'invited' || await this.userBlockingService.checkBlocked(user.id, me.id)) return;
			this.notificationService.createNotification(user.id, 'gameInvitationReceived', { game: response.game, roomId: ps.roomId }, me.id);
		});
	}
}

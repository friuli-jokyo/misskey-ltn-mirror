/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { ApiError } from '@/server/api/error.js';
import type { ControlResponse, Refusal } from '@/games/control.js';

export const errors = {
	unavailable: {
		message: 'Games are not available on this server.',
		code: 'UNAVAILABLE',
		id: '5b0a6a5e-7e0e-4c8c-9a37-0d2f1c1c8f64',
		kind: 'server',
		httpStatusCode: 503,
	},

	rolePermissionDenied: {
		message: 'You are not assigned to a required role.',
		code: 'ROLE_PERMISSION_DENIED',
		id: 'b0e13d8f-4e88-4dc7-8c04-ab8a6887c4db',
		kind: 'permission',
	},

	noSuchRoom: {
		message: 'No such room.',
		code: 'NO_SUCH_ROOM',
		id: '0f4c5c0e-2e57-4a6b-8d0f-7e6a1b3f9a21',
	},

	matchStarted: {
		message: 'The match has already started.',
		code: 'MATCH_STARTED',
		id: '3e9b7d14-6a52-4f0c-b1c8-92d5e7a40f6b',
	},

	seatedElsewhere: {
		message: 'You are already seated in another room.',
		code: 'SEATED_ELSEWHERE',
		id: 'c1d6a5f7-3c1b-4b57-9d5a-64a7f0e2b8d3',
	},
} as const;

export function readResponse<T extends ControlResponse>(response: T | null): Exclude<T, Refusal> {
	switch (response?.type) {
		case undefined:
		case 'superseded': throw new ApiError(errors.unavailable);
		case 'unreachable': throw new ApiError(errors.unavailable, { retriable: true });
		case 'noSuchRoom': throw new ApiError(errors.noSuchRoom);
		case 'matchStarted': throw new ApiError(errors.matchStarted);
		case 'seatedElsewhere': throw new ApiError(errors.seatedElsewhere, { room: response.room });
		default: return response as Exclude<T, Refusal>;
	}
}

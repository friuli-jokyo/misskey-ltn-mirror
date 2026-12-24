/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import * as Misskey from 'misskey-js';

export type ListedRoom = Misskey.entities.GamesRoomsResponse[number];

export const ROOM_GROUPS = ['invited', 'own', 'recruiting', 'other'] as const;
export type RoomGroup = typeof ROOM_GROUPS[number];

export type RoomListing = { group: RoomGroup; state: 'playing' | 'recruiting' | 'watchable' };

export function classifyRoom({ started, seated, invited, joinable }: ListedRoom): RoomListing {
	if (started) return { group: seated ? 'own' : 'other', state: 'playing' };
	if (seated) return { group: 'own', state: 'recruiting' };
	const group = invited ? 'invited' : joinable ? 'recruiting' : 'other';
	return { group, state: joinable ? 'recruiting' : 'watchable' };
}

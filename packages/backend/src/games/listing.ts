/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { GameName } from './names.js';

export type RoomEntry = {
	id: string;
	game: GameName;
	size: number;
	users: string[];
	seated: string[];
	invited: string[];
	admitted: string[];
	started: boolean;
	connected: boolean;
	open: boolean;
	vacant: boolean;
};

export type Listing = { id: string; game: GameName; size: number; users: string[]; started: boolean; seated: boolean; invited: boolean; joinable: boolean };

export function listRoom({ id, game, size, users, started, connected, open, vacant, ...entry }: RoomEntry, user: string): Listing | null {
	const seated = entry.seated.includes(user);
	if (!seated && !connected) return null;
	return { id, game, size, users, started, seated, invited: entry.invited.includes(user), joinable: !seated && !started && vacant && (open || entry.admitted.includes(user)) };
}

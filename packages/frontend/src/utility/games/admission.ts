/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type * as Misskey from 'misskey-js';
import type { Admission } from 'misskey-games';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import { misskeyApi } from '@/utility/misskey-api.js';

export const errorCode = (error: unknown): unknown => typeof error === 'object' && error != null && 'code' in error ? error.code : null;

export const retriable = (error: unknown): boolean => typeof error === 'object' && error != null && 'info' in error && (error.info as { retriable?: boolean } | null)?.retriable === true;

async function askToLeave<T>(ask: (leaveOther: boolean) => Promise<T>, signal?: AbortSignal): Promise<T | 'declined'> {
	try {
		return await ask(false);
	} catch (error) {
		if (errorCode(error) !== 'SEATED_ELSEWHERE') throw error;
	}
	const { canceled } = await os.confirm({ type: 'warning', text: i18n.ts._games.leaveOtherConfirm });
	if (canceled) return 'declined';
	signal?.throwIfAborted();
	return await ask(true);
}

export const createRoom = (game: Misskey.entities.GamesCreateRequest['game']): Promise<{ room: string } | 'declined'> =>
	askToLeave(leaveOther => misskeyApi('games/create', { game, leaveOther }));

export const enterRoom = (request: { roomId: string; seat: boolean }, signal: AbortSignal): Promise<Admission | 'declined'> =>
	askToLeave(leaveOther => misskeyApi('games/join', { ...request, leaveOther }), signal);

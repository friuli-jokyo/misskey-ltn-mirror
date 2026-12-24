/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test, vi } from 'vitest';
import { HostedRoom } from '@/games/HostedRoom.js';
import { nerts } from '@/games/nerts/nerts.js';
import type { Session } from 'misskey-games';

describe('HostedRoom', () => {
	test.each(['before', 'after'])('withdraws its tracks once when it closes %s they are published', async time => {
		const withdraw = vi.fn();
		const accepted = Promise.withResolvers<() => void>();
		const session = { publish: () => accepted.promise } as unknown as Session;
		const hosted = new HostedRoom('room', nerts, 'u0', { session }, null, () => {});
		const publishing = hosted.publish(session);
		if (time === 'before') hosted.close();
		accepted.resolve(withdraw);
		await publishing;
		if (time === 'after') hosted.close();
		expect(withdraw).toHaveBeenCalledOnce();
	});

	test('withdraws the tracks of the newest session when it closes while they are published again', async () => {
		const withdrawals = [vi.fn(), vi.fn()];
		const accepted = Promise.withResolvers<void>();
		const answers = [Promise.resolve(), accepted.promise];
		const session = { publish: async () => {
			const index = 2 - answers.length;
			await answers.shift();
			return withdrawals[index];
		} } as unknown as Session;
		const hosted = new HostedRoom('room', nerts, 'u0', { session }, null, () => {});
		await hosted.publish(session);
		const publishing = hosted.publish(session);
		hosted.close();
		accepted.resolve();
		await publishing;
		expect(withdrawals[1]).toHaveBeenCalledOnce();
	});
});

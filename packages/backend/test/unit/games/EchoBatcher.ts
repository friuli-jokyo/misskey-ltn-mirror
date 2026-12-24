/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { decodeEchoes } from 'misskey-games';
import { ECHO_DELAY, EchoBatcher } from '@/games/EchoBatcher.js';
import type { Echo, Session } from 'misskey-games';

describe('EchoBatcher', () => {
	test('gathers the hands of a moment into one datagram and drops them without a subscriber', () => {
		vi.useFakeTimers({ toFake: ['setTimeout'] });
		onTestFinished(() => { vi.useRealTimers(); });
		const sent: { alias: number; group: number; echoes: Echo[] }[] = [];
		const session = { sendDatagram: (alias: number, group: number, payload: Uint8Array) => { sent.push({ alias, group, echoes: decodeEchoes(payload) }); } } as unknown as Session;
		const batcher = new EchoBatcher({ session }, { size: 2 });
		const flush = () => { vi.advanceTimersByTime(ECHO_DELAY + 1); };
		batcher.add(0, 1);
		flush();
		batcher.alias = 7;
		batcher.add(1, 2);
		batcher.add(0, 3);
		expect(sent).toEqual([]);
		flush();
		batcher.add(0, 4);
		flush();
		batcher.add(0, 5);
		batcher.alias = null;
		flush();
		expect(sent).toMatchObject([
			{ alias: 7, group: 0, echoes: [{ player: 0, time: 3 }, { player: 1, time: 2 }] },
			{ alias: 7, group: 1, echoes: [{ player: 0, time: 4 }] },
		]);
	});
});

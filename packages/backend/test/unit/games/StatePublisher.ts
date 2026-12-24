/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test, vi } from 'vitest';
import { decodeState } from 'misskey-games';
import { StatePublisher } from '@/games/StatePublisher.js';
import type { Session } from 'misskey-games';
import type { Snapshot, StateMessage } from 'misskey-games/nerts/index.js';

const snapshot: Snapshot = { type: 'snapshot', stage: { type: 'gathering' }, seats: [], answered: {}, sealed: {}, remaining: null, open: false, audience: [], results: [] };
const seats: StateMessage = { type: 'seats', seats: [] };

function openPublisher() {
	const log: string[] = [];
	const groups: number[] = [];
	const session = {
		openGroup: async (alias: number, group: number) => {
			const name = `${alias}:${groups.push(group)}`;
			log.push(`open ${name}`);
			return {
				send: async (payload: Uint8Array) => { log.push(`${decodeState(payload).type} ${name}`); },
				end: async () => { log.push(`end ${name}`); },
			};
		},
	} as unknown as Session;
	const link: { session: Session | null } = { session };
	return { publisher: new StatePublisher(link), link, log, groups };
}

describe('StatePublisher', () => {
	test('opens a group for each snapshot and sends what follows in it in order', async () => {
		const { publisher, log, groups } = openPublisher();
		publisher.alias = 7;
		for (const message of [seats, snapshot, seats, snapshot, seats]) publisher.send(message);
		await vi.waitFor(() => { expect(log).toEqual(['open 7:1', 'snapshot 7:1', 'seats 7:1', 'open 7:2', 'snapshot 7:2', 'end 7:1', 'seats 7:2']); });
		expect(groups[1]).toBe(groups[0] + 1);
	});

	test('tells when all it was given is written', async () => {
		const written = Promise.withResolvers<void>();
		const session = { openGroup: async () => ({ send: () => written.promise, end: async () => {} }) } as unknown as Session;
		const publisher = new StatePublisher({ session });
		await publisher.sent;
		publisher.alias = 7;
		publisher.send(snapshot);
		const sent = vi.fn();
		const waiting = publisher.sent.then(sent);
		await new Promise(resolve => { setImmediate(resolve); });
		expect(sent).not.toHaveBeenCalled();
		written.resolve();
		await waiting;
		expect(sent).toHaveBeenCalledOnce();
	});

	test('sends nothing without a subscriber or a session and goes on afterwards', async () => {
		const { publisher, link, log } = openPublisher();
		const { session } = link;
		const send = async () => {
			for (const message of [snapshot, seats]) publisher.send(message);
			await new Promise(resolve => { setImmediate(resolve); });
		};
		await send();
		publisher.alias = 7;
		link.session = null;
		await send();
		expect(log).toEqual([]);
		link.session = session;
		await send();
		expect(log).toEqual(['open 7:1', 'snapshot 7:1', 'seats 7:1']);
	});
});

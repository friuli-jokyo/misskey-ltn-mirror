/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { QueuePace, parseRedisServerInfo, parseVoluntarySwitches } from '@/queue/queue-pace.js';

describe('parseVoluntarySwitches', () => {
	test('reads the voluntary context switch count', () => {
		const text = 'Name:\tnode\nThreads:\t11\nvoluntary_ctxt_switches:\t52731\nnonvoluntary_ctxt_switches:\t904\n';
		expect(parseVoluntarySwitches(text)).toBe(52731);
	});

	test('returns null without the field', () => {
		expect(parseVoluntarySwitches('Name:\tnode\n')).toBeNull();
	});
});

describe('parseRedisServerInfo', () => {
	test('reads the process id and port', () => {
		const text = '# Server\r\nredis_version:8.10.2\r\nprocess_id:1234\r\ntcp_port:6379\r\n';
		expect(parseRedisServerInfo(text)).toEqual({ pid: 1234, port: 6379 });
	});

	test('returns null without them', () => {
		expect(parseRedisServerInfo('# Server\r\nredis_version:8.10.2\r\n')).toBeNull();
	});
});

describe('QueuePace', () => {
	function setup() {
		const state = { thread: 0 as number | null, redis: [0, 0] as (number | null)[], waiting: false };
		const pace = new QueuePace({
			threadSwitches: () => state.thread,
			redisSwitches: () => [...state.redis],
			connectionWaiting: () => state.waiting,
		});
		const take = () => {
			pace.mark();
			pace.hold();
		};
		return { state, pace, take };
	}

	test('takes a job when nothing is held', () => {
		const { state, pace } = setup();
		state.waiting = true;
		state.thread = null;
		expect(pace.canTake()).toBe(true);
	});

	test('takes another job after the thread and every Redis slept', () => {
		const { state, pace, take } = setup();
		take();
		state.thread = 1;
		state.redis = [1, 1];
		expect(pace.canTake()).toBe(true);
	});

	test('does not take while the thread has not slept', () => {
		const { state, pace, take } = setup();
		take();
		state.redis = [1, 1];
		expect(pace.canTake()).toBe(false);
	});

	test('does not take while a Redis has not slept', () => {
		const { state, pace, take } = setup();
		take();
		state.thread = 1;
		state.redis = [1, 0];
		expect(pace.canTake()).toBe(false);
	});

	test('does not take while a connection is awaited', () => {
		const { state, pace, take } = setup();
		take();
		state.thread = 1;
		state.redis = [1, 1];
		state.waiting = true;
		expect(pace.canTake()).toBe(false);
	});

	test('ignores a signal that cannot be read', () => {
		const { state, pace, take } = setup();
		take();
		state.thread = null;
		state.redis = [1, 1];
		expect(pace.canTake()).toBe(true);
		state.thread = 1;
		state.redis = [1, null];
		expect(pace.canTake()).toBe(true);
	});

	test('excludes the finishing job when replacing it', () => {
		const { pace, take } = setup();
		take();
		expect(pace.canTake()).toBe(false);
		expect(pace.canTake(1)).toBe(true);
	});

	test('wakes waiters on release and notify', async () => {
		const { pace, take } = setup();
		take();
		let woken = 0;
		void pace.changed().then(() => woken++);
		pace.release();
		await Promise.resolve();
		expect(woken).toBe(1);
		void pace.changed().then(() => woken++);
		pace.notify();
		await Promise.resolve();
		expect(woken).toBe(2);
	});
});

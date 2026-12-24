/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { Meter } from '@/utility/games/outgoing.js';

const INTERVAL = 16;

function exchange(meter: Meter, from: number, to: number, delay: number, lost: (index: number) => boolean = () => false) {
	const gauges = [];
	for (let index = from; index < to; index++) {
		const now = index * INTERVAL;
		const returned = index - delay;
		if (returned >= 0 && !lost(returned)) meter.receive(returned * INTERVAL, delay * INTERVAL);
		gauges.push(meter.read(now));
		meter.send(now);
	}
	return gauges;
}

describe('Meter', () => {
	test('measures nothing before the first echo', () => {
		const meter = new Meter();
		expect(exchange(meter, 0, 1000, Infinity).at(-1)).toEqual({ ping: NaN, jitter: NaN, loss: NaN });
	});

	test('measures the delay and the loss', () => {
		const meter = new Meter();
		expect(exchange(meter, 0, 1000, 5, index => index % 4 === 0).at(-1)).toMatchObject({ ping: 5 * INTERVAL, jitter: 0, loss: 24 });
	});

	test.each([['before the first echo', 0], ['after echoes', 200]])('keeps no more samples as an outage goes on %s', (_, start) => {
		const meter = new Meter();
		exchange(meter, 0, start, 5);
		exchange(meter, start, start + 1000, Infinity);
		const kept = meter['samples'].length;
		exchange(meter, start + 1000, start + 3000, Infinity);
		expect(meter['samples'].length).toBe(kept);
	});

	test('counts the ping of an outage from its first unanswered sample', () => {
		const meter = new Meter();
		exchange(meter, 0, 200, 5);
		const gauges = exchange(meter, 200, 2200, Infinity);
		expect(gauges.map(({ ping }) => ping)).toEqual(gauges.map((_, index) => Math.max(5, index + 5) * INTERVAL));
		expect(gauges.at(-1)).toMatchObject({ jitter: 0, loss: 0 });
	});

	test('reads the loss of an outage once echoes return', () => {
		const meter = new Meter();
		exchange(meter, 0, 200, 5);
		exchange(meter, 200, 2200, Infinity);
		meter.receive(2199 * INTERVAL, 0);
		expect(meter.read(2200 * INTERVAL)).toEqual({ ping: 0, jitter: 0, loss: 99 });
	});

	test('measures a delay longer than the samples it keeps', () => {
		const meter = new Meter();
		const gauges = exchange(meter, 0, 3000, 200, index => index % 50 === 0);
		expect(gauges.slice(1000).every(({ ping }) => ping >= 200 * INTERVAL && ping <= 201 * INTERVAL)).toBe(true);
	});

	test('counts an echo once', () => {
		const meter = new Meter();
		exchange(meter, 0, 500, 200);
		const before = meter['samples'].length;
		meter.receive(250 * INTERVAL, 9999);
		expect(meter['samples'].length).toBe(before);
	});
});

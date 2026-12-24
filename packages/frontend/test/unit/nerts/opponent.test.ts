/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { beforeEach, describe, expect, test } from 'vitest';
import type { Hand, Point } from 'misskey-games';
import type { StateMessage } from 'misskey-games/nerts/index.js';
import { Layout } from '@/utility/nerts/layout.js';
import { LocalMatch, OWN } from '@/utility/nerts/local-match.js';
import { Opponent } from '@/utility/nerts/opponent.js';

const layout = new Layout(2, OWN.player, { width: 1280, height: 2000 });
const STILL = { layout, moving: false };
const MOVING = { layout, moving: true };
const RESTING = { type: 'resting' };

let match: LocalMatch;
let opponent: Opponent;
let messages: StateMessage[];

const step = (table = STILL) => opponent.step(match, table, 1 / 60);

function reach(): Hand {
	const taken = step();
	if (taken.type !== 'reaching') throw new Error(taken.type);
	return taken.hand;
}

async function playAce(): Promise<void> {
	match.send({ type: 'center', card: 0, pile: 3, onto: null });
	await Promise.resolve();
}

function distance({ at }: Hand, corner: Point): number {
	const { x, y } = layout.toBoard(layout.cardMiddle(corner));
	return Math.hypot(at!.x - x, at!.y - y);
}

beforeEach(() => {
	messages = [];
	match = new LocalMatch('u0', message => { messages.push(message); });
	opponent = new Opponent();
	match.sendSnapshot();
});

describe('Opponent', () => {
	test('rests while nothing fits', () => {
		expect(step()).toEqual(RESTING);
	});

	test('takes its card from the nerts pile to the center', async () => {
		await playAce();
		expect(step(MOVING)).toEqual({ type: 'waiting' });
		const hands: Hand[] = [];
		let last = step();
		for (; last.type === 'reaching' && hands.length < 600; last = step(MOVING)) hands.push(last.hand);
		expect(last).toEqual({ type: 'playing', input: { type: 'center', card: 53, pile: 3, onto: 0 } });
		const picked = hands.findIndex(({ card }) => card === 53);
		expect(hands.map(({ card }) => card)).toEqual(hands.map((_, index) => index < picked ? null : 53));
		expect(distance(hands[picked], layout.nerts(1))).toBeLessThan(1 / 64);
		expect(distance(hands.at(-1)!, layout.pile(3))).toBeLessThan(1 / 16);
		expect(hands.every(({ time, inputs }, index) => inputs === 0 && time > (hands[index - 1]?.time ?? 0))).toBe(true);
		match.reply({ type: 'center', card: 53, pile: 3, onto: 0 });
		expect(messages.at(-1)).toMatchObject({ type: 'answer', connection: 'other', input: 0, player: 1, events: [{ type: 'moved', to: { type: 'center', pile: 3 } }] });
		expect(match.replies).toBe(1);
		expect(step()).toEqual(RESTING);
	});

	test('starts over when its card no longer fits', async () => {
		await playAce();
		const first = reach();
		step();
		const { stage } = new LocalMatch('u0', () => {});
		expect(opponent.step({ stage, replies: 0 }, STILL, 1 / 60)).toEqual(RESTING);
		const again = reach();
		expect(again.at).toEqual(first.at);
		expect(again.time).toBeGreaterThan(first.time);
	});
});

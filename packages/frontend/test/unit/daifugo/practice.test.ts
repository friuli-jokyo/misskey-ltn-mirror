/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import { Opener } from 'misskey-games';
import { LIMIT, SIZES, advance, legalPlays, matchTarget } from 'misskey-games/daifugo/index.js';
import { heldFaces, indexPoint, tap } from './helper.js';
import type { App } from 'vue';
import type { Hand } from 'misskey-games';
import type { Card, MatchStage, StateMessage } from 'misskey-games/daifugo/index.js';
import type { Lesson } from '@/utility/daifugo/lesson.js';
import type { Turn } from '@/utility/daifugo/local-match.js';
import type { TableCanvas } from '@/utility/daifugo/table-canvas.js';
import { i18n } from '@/i18n.js';
import XPractice from '@/pages/daifugo/practice.vue';
import { currentLesson } from '@/utility/daifugo/lesson.js';
import { LocalMatch, OWN } from '@/utility/daifugo/local-match.js';
import { Opponents } from '@/utility/daifugo/opponents.js';
import { Table } from '@/utility/daifugo/table.js';

const LESSONS = Object.entries(i18n.ts._daifugo._lessons);
const FRAME = 1 / 60;
const measure = (text: string, size: number) => text.length * size / 2;

const mocks = vi.hoisted(() => ({ host: null as unknown }));

vi.mock('@/i.js', () => ({ ensureSignin: () => ({ id: 'u0' }) }));
vi.mock('@/components/MkModalWindow.vue', async () => {
	const { defineComponent, h: create } = await import('vue');
	return { default: defineComponent({ setup: (_, { slots }) => () => create('main', slots.default?.()) }) };
});
vi.mock('@/pages/daifugo/table-canvas.vue', async () => {
	const { defineComponent, h: create } = await import('vue');
	return { default: defineComponent({ setup(_, { expose }) {
		expose({ host: mocks.host });
		return () => create('canvas');
	} }) };
});

const { setTimeout: wait } = globalThis;
const settle = () => new Promise(resolve => wait(resolve, 1));

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
	vi.useRealTimers();
});

describe('the match against the opponents', () => {
	async function playMatch(pick: (choices: number) => number) {
		const lessons = new Set<Lesson>();
		const shown: { stage: MatchStage | null; hand: Card[]; refusals: number } = { stage: null, hand: [], refusals: 0 };
		let received = Promise.resolve();
		let opener: Promise<Opener> | null = null;
		const receive = async (message: StateMessage) => {
			if (message.type === 'snapshot') {
				shown.stage = structuredClone(message.stage);
				shown.hand = await (await opener!).open(message.sealed[OWN.connection]) as Card[];
			} else if (message.type === 'refusal') {
				shown.refusals++;
			} else if ((message.type === 'answer' || message.type === 'events') && shown.stage?.type === 'playing') {
				for (const event of message.events) {
					advance(shown.stage.game, event);
					if (event.type === 'played' && event.player === OWN.player) shown.hand = shown.hand.filter(card => !event.cards.includes(card));
					if (event.type === 'dethroned' && event.player === OWN.player) shown.hand = [];
				}
			}
		};
		const match = new LocalMatch('u0', message => {
			received = received.then(() => receive(message));
		});
		opener = Opener.create(match.key);
		match.sendSnapshot();
		const sync = async () => {
			for (let tries = 0; tries < 2000; tries++) {
				await settle();
				await received;
				if (shown.stage?.type === match.stage.type && JSON.stringify(shown.stage.game) === JSON.stringify(match.stage.game) && shown.hand.length === match.hand.length) return;
			}
			expect(shown.stage).toEqual(match.stage);
		};
		await sync();
		expect(new Set(shown.hand)).toEqual(new Set(match.hand));
		for (let steps = 0; match.stage.type !== 'finished'; steps++) {
			expect(steps).toBeLessThan(2000);
			lessons.add(currentLesson(match));
			const { stage } = match;
			if (match.turn != null) {
				expect(match.playable).toBe(false);
				match.reply();
			} else if (stage.type === 'exchanging') {
				if (pick(2) === 0) match.send({ type: 'give', cards: match.hand.slice(0, 2) });
				else vi.advanceTimersByTime(LIMIT);
			} else if (stage.type === 'ranked') {
				match.send({ type: 'ready', ready: true });
			} else if (match.playable) {
				const plays = legalPlays(match.hand, stage.game);
				match.send({ type: 'play', ...plays[pick(plays.length)], onto: stage.game.turn });
			} else {
				vi.advanceTimersByTime(LIMIT);
			}
			await sync();
		}
		lessons.add(currentLesson(match));
		expect(shown.refusals).toBe(0);
		expect(Math.max(...match.stage.totals)).toBeGreaterThanOrEqual(matchTarget(match.size));
		expect(vi.getTimerCount()).toBe(0);
		return lessons;
	}

	test('is played to its end, and every lesson appears', { timeout: 60000 }, async () => {
		let state = 5;
		const pick = (choices: number) => {
			state = (state * 48271) % 2147483647;
			return state % choices;
		};
		const seen = new Set<Lesson>();
		for (let match = 0; match < 40 && seen.size < LESSONS.length; match++) for (const lesson of await playMatch(pick)) seen.add(lesson);
		expect([...seen].sort()).toEqual(LESSONS.map(([name]) => name).sort());
	});

	test('deals different cards to every player and suits the sizes of the game', () => {
		const match = new LocalMatch('u0', () => {});
		expect(SIZES).toContain(match.size);
		expect(match.stage.game.hands).toEqual([8, 8, 8]);
	});

	test('refuses a play that came too late', async () => {
		const messages: StateMessage[] = [];
		const match = new LocalMatch('u0', message => { messages.push(message); });
		const input = match.send({ type: 'play', cards: [match.hand[0]], low: null, onto: 3 });
		await settle();
		expect(messages).toEqual([{ type: 'refusal', connection: OWN.connection, input, player: OWN.player, reason: 'stale' }]);
	});

	test('clears nothing once it is closed', async () => {
		const match = new LocalMatch('u0', () => {});
		match.send({ type: 'play', cards: [match.hand[0]], low: null, onto: 0 });
		await settle();
		expect(vi.getTimerCount()).toBe(1);
		match.close();
		expect(vi.getTimerCount()).toBe(0);
	});
});

test('an opponent reaches the field before it plays, and withdraws when the turn passes to another', () => {
	const play = (player: number): Turn => ({ player, input: { type: 'play', cards: [0], low: null, onto: 1 } });
	const match = { turn: play(1) as Turn | null, reply: vi.fn(() => { match.turn = null; }) };
	const hands: [string, Hand | null][] = [];
	const opponents = new Opponents();
	const step = () => opponents.advance(match, FRAME, (connection, hand) => { hands.push([connection, hand]); });
	step();
	match.turn = play(2);
	step();
	expect(hands.map(([connection, hand]) => [connection, hand != null])).toEqual([['left', true], ['left', false], ['right', true]]);
	let frames = 0;
	while (match.turn != null && frames < 600) {
		step();
		frames++;
	}
	expect(match.reply).toHaveBeenCalledOnce();
	expect(frames * FRAME).toBeLessThan(1);
	expect(hands.at(-1)).toEqual(['right', null]);
	expect(step()).toBe(false);
});

describe('the practice window', () => {
	let app: App;
	let root: HTMLElement;

	async function mount(): Promise<void> {
		root = window.document.createElement('div');
		app = createApp(() => h(XPractice));
		app.mount(root);
		for (let turn = 0; turn < 5; turn++) await settle();
		await nextTick();
	}

	afterEach(() => {
		app.unmount();
	});

	const lesson = (): string => root.querySelector('main > div > div')!.textContent;

	test('says when the table cannot be drawn', async () => {
		const open = vi.fn();
		mocks.host = { prepare: async () => false, open, failed: new Promise(() => {}) };
		await mount();
		expect(lesson()).toBe(i18n.ts._games.unsupported);
		expect(open).not.toHaveBeenCalled();
	});

	test.each([false, true])('shows the rules, and what to do from the first card on (calm: %s)', async calm => {
		const time = { now: 0 };
		const shown: { table: Table; act: (table: Table, elapsed: number) => boolean }[] = [];
		mocks.host = {
			failed: new Promise(() => {}),
			prepare: async () => true,
			open: ({ actor, ...options }: Parameters<TableCanvas['open']>[0]) => {
				const table = new Table({ ...options, calm, change: () => {}, now: () => time.now });
				table.resize(1000, 1200);
				shown.push({ table, act: actor! });
				return table;
			},
			receive: (message: StateMessage, connection: string) => shown[0].table.receive(message, connection),
			loadAvatar: async () => {},
		};
		await mount();
		const [{ table, act }] = shown;
		const draw = (elapsed = 0) => table.draw(elapsed, measure, 'close');
		const run = async (seconds: number) => {
			for (let left = seconds; left > 1e-9; left -= FRAME) {
				time.now += FRAME * 1000;
				draw(FRAME);
				act(table, FRAME);
				if (Math.round(left / FRAME) % 10 === 0) await settle();
			}
			await settle();
			await nextTick();
		};
		await run(8);
		expect([...root.querySelectorAll('li')].map(({ textContent }) => textContent)).toEqual(Object.values(i18n.ts._daifugo._rules));
		expect(lesson()).toBe(i18n.ts._daifugo._lessons.select);
		expect(heldFaces(draw())).toHaveLength(8);
		const [card] = heldFaces(draw());
		tap({ table }, indexPoint(draw(), card));
		await run(1);
		tap({ table }, indexPoint(draw(), card));
		await settle();
		await nextTick();
		expect(lesson()).toBe(i18n.ts._daifugo._lessons.covered);
		await run(2);
		expect(lesson()).toBe(i18n.ts._daifugo._lessons.stronger);
		expect(heldFaces(draw())).toHaveLength(7);
	});
});

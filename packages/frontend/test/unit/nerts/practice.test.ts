/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import { CANVAS, drag, ownStock, pilePoints, pointAt, push, run as runTable } from './helper.js';
import type { App } from 'vue';
import type { Card, InputMessage, StateMessage } from 'misskey-games/nerts/index.js';
import type { TableCanvas } from '@/utility/nerts/table-canvas.js';
import { i18n } from '@/i18n.js';
import XPractice from '@/pages/nerts/practice.vue';
import { Table } from '@/utility/nerts/table.js';

const OWN_CONNECTION = 'own';
const LESSONS = Object.entries(i18n.ts._nerts._lessons);

const mocks = vi.hoisted(() => ({ host: null as unknown }));

vi.mock('@/i.js', () => ({ ensureSignin: () => ({ id: 'u0' }) }));
vi.mock('@/components/MkModalWindow.vue', async () => {
	const { defineComponent, h: create } = await import('vue');
	return { default: defineComponent({ setup: (_, { slots }) => () => create('main', slots.default?.()) }) };
});
vi.mock('@/pages/nerts/table-canvas.vue', async () => {
	const { defineComponent, h: create } = await import('vue');
	return { default: defineComponent({ setup(_, { expose }) {
		expose({ host: mocks.host });
		return () => create('canvas');
	} }) };
});

let app: App;
let root: HTMLElement;
let prepare: ReturnType<typeof vi.fn>;
let open: ReturnType<typeof vi.fn>;

async function mount(): Promise<void> {
	app = createApp(() => h(XPractice));
	app.mount(root);
	for (let turn = 0; turn < 3; turn++) await new Promise(resolve => setTimeout(resolve, 0));
	await nextTick();
}

async function lesson(): Promise<string> {
	await nextTick();
	const [name] = LESSONS.find(([, text]) => text === root.textContent) ?? [];
	if (name == null) throw new Error(root.textContent ?? '');
	return name;
}

async function openPractice(calm: boolean) {
	const messages: StateMessage[] = [];
	const sent: { input: number; message: InputMessage }[] = [];
	const shown: { table: Table; options: Parameters<TableCanvas['open']>[0] }[] = [];
	mocks.host = {
		failed: new Promise(() => {}),
		prepare,
		open: open.mockImplementation((options: Parameters<TableCanvas['open']>[0]) => {
			const table = new Table(options.size, options.player, calm, message => {
				const input = options.send(message);
				if (input != null) sent.push({ input, message });
				return input;
			}, () => {});
			table.resize(CANVAS.width, CANVAS.height);
			shown.push({ table, options });
			return table;
		}),
		receive: (message: StateMessage, connection: string) => {
			messages.push(message);
			for (const { table } of shown) table.receive(message, connection);
		},
		loadAvatar: async () => {},
	};
	await mount();
	expect(shown).toHaveLength(1);
	const [{ table, options: { send, actor } }] = shown;
	const run = (seconds: number) => runTable(table, seconds, elapsed => { actor!(table, elapsed); });
	run(20);
	const piles = pilePoints(table);
	const act = async (gesture: () => void, message: InputMessage) => {
		const before = sent.length;
		gesture();
		expect(sent.slice(before).map(entry => entry.message)).toEqual([message]);
		const { input } = sent[before];
		await Promise.resolve();
		return messages.find(answer => (answer.type === 'answer' || answer.type === 'refusal') && answer.connection === OWN_CONNECTION && answer.input === input)?.type;
	};
	const toPile = (card: Card, pile: number, onto: Card | null) => act(() => drag(table, pointAt(table, card), piles[pile]), { type: 'center', card, pile, onto });
	const toColumn = (card: Card, column: number, onto: Card) => act(() => drag(table, pointAt(table, card), pointAt(table, onto)), { type: 'column', card, column, onto });
	const turn = () => act(() => {
		const { x, y } = ownStock(table);
		table.press(x, y);
	}, { type: 'turn' });
	return { send, table, messages, run, act, toPile, toColumn, turn };
}

beforeEach(() => {
	root = window.document.createElement('div');
	prepare = vi.fn(async () => true);
	open = vi.fn();
});

afterEach(() => {
	app.unmount();
});

describe('the practice window', () => {
	test('says when the table cannot be drawn', async () => {
		prepare.mockResolvedValue(false);
		mocks.host = { prepare, open, failed: new Promise(() => {}) };
		await mount();
		expect(root.textContent).toBe(i18n.ts._games.unsupported);
		expect(open).not.toHaveBeenCalled();
	});

	test('says when the table can no longer be drawn', async () => {
		const { promise: failed, resolve: fail } = Promise.withResolvers<void>();
		mocks.host = { prepare, open, failed, receive: () => {}, loadAvatar: async () => {} };
		await mount();
		expect(root.textContent).not.toContain(i18n.ts._games.unsupported);
		fail();
		await new Promise(resolve => setTimeout(resolve, 0));
		expect(root.textContent).toBe(i18n.ts._games.unsupported);
	});

	test.each([false, true])('leads from the first ace to the score (calm: %s)', async calm => {
		const { table, messages, run, act, toPile, toColumn, turn } = await openPractice(calm);
		expect(await lesson()).toBe('ace');
		expect(await toPile(0, 3, null)).toBe('answer');
		expect(await lesson()).toBe('other');
		run(0.5);
		expect(await lesson()).toBe('other');
		run(20);
		expect(messages.at(-1)).toMatchObject({ type: 'answer', player: 1, events: [{ type: 'moved', to: { pile: 3 } }] });
		expect(table.moving).toBe(false);
		expect(await lesson()).toBe('build');
		expect(await toPile(2, 3, 53)).toBe('answer');
		run(2);
		expect(await lesson()).toBe('column');
		expect(await toColumn(20, 0, 47)).toBe('answer');
		run(2);
		expect(await lesson()).toBe('turn');
		expect(await turn()).toBe('answer');
		run(2);
		expect(await lesson()).toBe('waste');
		expect(await toColumn(6, 0, 20)).toBe('answer');
		run(2);
		expect(await lesson()).toBe('empty');
		expect(await toColumn(31, 0, 6)).toBe('answer');
		run(2);
		expect(await lesson()).toBe('call');
		expect(await act(() => push(table, 'nerts'), { type: 'nerts' })).toBe('answer');
		run(2);
		expect(await lesson()).toBe('points');
		expect(await act(() => push(table, 'ready'), { type: 'ready', ready: true })).toBe('answer');
		expect(await lesson()).toBe('victory');
		expect(messages.at(-1)).toMatchObject({ type: 'snapshot', stage: { type: 'tallied', game: { players: [{ total: 2 }, { total: -17 }] } }, answered: { [OWN_CONNECTION]: 7 } });
		run(20);
		await Promise.resolve();
		expect(await lesson()).toBe('victory');
	});

	test('refuses a move onto a pile that has changed', async () => {
		const { send, messages } = await openPractice(true);
		const input = send({ type: 'center', card: 0, pile: 3, onto: 53 });
		await Promise.resolve();
		expect(messages.at(-1)).toEqual({ type: 'refusal', connection: OWN_CONNECTION, input, player: 0, reason: 'stale' });
		expect(await lesson()).toBe('ace');
	});

	test('shows the score only after the round and only once', async () => {
		const { send, messages } = await openPractice(true);
		const ready = async () => {
			const input = send({ type: 'ready', ready: true });
			const before = messages.length;
			await Promise.resolve();
			expect(messages.slice(before, before + 1)).toEqual([{ type: 'answer', connection: OWN_CONNECTION, input, player: 0, events: [] }]);
			return messages.slice(before + 1).map(({ type }) => type);
		};
		expect(await ready()).toEqual([]);
		for (let count = 0; count < 3; count++) send({ type: 'stuck', declared: true });
		await Promise.resolve();
		expect(await lesson()).toBe('points');
		expect(await ready()).toEqual(['snapshot']);
		expect(await ready()).toEqual([]);
	});

	test('reshuffles when stuck is declared', async () => {
		const { table, messages, run, act, turn } = await openPractice(true);
		await turn();
		run(1);
		await act(() => push(table, 'stuck'), { type: 'stuck', declared: true });
		expect(messages.at(-1)).toMatchObject({ type: 'answer', player: 1, events: [{ type: 'stuck' }, { type: 'shuffled', idle: 1 }] });
	});
});

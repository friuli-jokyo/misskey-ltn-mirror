/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { createApp, h, onMounted, useTemplateRef } from 'vue';
import { Game } from 'misskey-games/nerts/index.js';
import { arranging, draw, openTable, ownStock, playing, run, seat, snapshot, tallied } from './helper.js';
import type { Hand } from 'misskey-games';
import type { InputMessage } from 'misskey-games/nerts/index.js';
import type { Renderer } from '@/utility/tabletop/renderer.js';
import type { Table } from '@/utility/nerts/table.js';
import XTableCanvas from '@/pages/nerts/table-canvas.vue';
import { prefer } from '@/preferences.js';
import { getStaticImageUrl } from '@/utility/media-proxy.js';
import { TableCanvas } from '@/utility/nerts/table-canvas.js';

const LABELS = { nerts: 'nerts', stuck: 'stuck', ready: 'ready', close: 'close' };
const HAND: Hand = { at: { x: 0, y: 0 }, card: null, reach: { x: 0, y: 0 }, time: 1, inputs: 0, ping: 4, jitter: 5, loss: 6 };

const createRenderer = () => {
	const { promise: lost, resolve: lose } = Promise.withResolvers<void>();
	return { measure: vi.fn((text: string, size: number) => text.length * size), draw: vi.fn(), destroy: vi.fn(lose), lost, lose };
};
const speaker = { wake: vi.fn(async () => {}), play: vi.fn(), close: vi.fn(async () => {}) };
const create = vi.hoisted(() => vi.fn());
const muted = vi.hoisted(() => vi.fn(() => false));

vi.mock('@/utility/tabletop/renderer.js', () => ({ Renderer: { create } }));
vi.mock('@/utility/tabletop/speaker.js', () => ({ Speaker: class { constructor() { return speaker; } }, hear: (sounds: unknown[]) => sounds }));
vi.mock('@/utility/sound.js', () => ({ isMute: muted }));

let renderer: ReturnType<typeof createRenderer>;
let canvas: HTMLCanvasElement;
let host: TableCanvas;
let frames: Map<number, (now: number) => void>;
let requested: number;
let time: number;
let sent: InputMessage[];

const state = () => snapshot(playing(new Game([0, 1].map(owner => ({ deck: Array.from({ length: 52 }, (_, card) => owner * 52 + card), nerts: 13, total: 0 }))).view()), { seats: [seat(0), seat(1)] });

function runFrame(elapsed = 1 / 60): void {
	const [[id, run]] = frames;
	frames.delete(id);
	time += elapsed * 1000;
	run(time);
}

function rest(): void {
	for (let count = 0; frames.size > 0; count++) {
		if (count > 6000) throw new Error('the table does not come to rest');
		runFrame();
	}
}

function point(type: string, { x, y }: { x: number; y: number }, { pointerId = 1, isPrimary = true, button = 0 } = {}): void {
	const ev = new Event(type);
	Object.assign(ev, { offsetX: x / 2, offsetY: y / 2, pointerId, isPrimary, button });
	canvas.dispatchEvent(ev);
}

const open = (options: Partial<Parameters<TableCanvas['open']>[0]> = {}): Table => host.open({ size: 2, player: 0, send: message => sent.push(message) - 1, ...options });

async function loseDevice({ lose }: ReturnType<typeof createRenderer>): Promise<void> {
	lose();
	await vi.waitFor(() => { expect(frames.size).toBe(1); });
	runFrame();
}

function hide(hidden: boolean): void {
	vi.spyOn(window.document, 'hidden', 'get').mockReturnValue(hidden);
	window.document.dispatchEvent(new Event('visibilitychange'));
}

const deal = () => new Game([0, 1].map(owner => ({ deck: Array.from({ length: 52 }, (_, card) => owner * 52 + card), nerts: 13, total: 0 })));

async function openPlaying(): Promise<Table> {
	await host.prepare();
	const table = open();
	host.receive(state(), 'c0');
	rest();
	return table;
}

beforeEach(() => {
	vi.clearAllMocks();
	muted.mockReturnValue(false);
	renderer = createRenderer();
	create.mockReset().mockImplementation(async () => renderer as unknown as Renderer);
	frames = new Map();
	requested = 0;
	time = 0;
	sent = [];
	vi.spyOn(performance, 'now').mockImplementation(() => time);
	vi.spyOn(window, 'requestAnimationFrame').mockImplementation(run => {
		frames.set(++requested, run);
		return requested;
	});
	vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { frames.delete(id); });
	vi.stubGlobal('devicePixelRatio', 2);
	canvas = window.document.createElement('canvas');
	Object.defineProperties(canvas, { clientWidth: { value: 640 }, clientHeight: { value: 1000 } });
	canvas.setPointerCapture = vi.fn();
	host = new TableCanvas(canvas, LABELS);
});

afterEach(() => {
	host.destroy();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('TableCanvas', () => {
	test('sizes the canvas in device pixels and draws until the table rests', async () => {
		await host.prepare();
		const table = open();
		expect([canvas.width, canvas.height]).toEqual([1280, 2000]);
		vi.spyOn(table, 'moving', 'get').mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValue(false);
		rest();
		expect(renderer.draw).toHaveBeenCalledTimes(3);
	});

	test('draws nothing without a renderer', async () => {
		create.mockResolvedValue(null);
		expect(await host.prepare()).toBe(false);
		open();
		runFrame();
		expect(renderer.draw).not.toHaveBeenCalled();
		expect(frames.size).toBe(0);
	});

	test('reports a renderer that fails and discards one that arrives too late', async () => {
		create.mockRejectedValueOnce(new Error());
		expect(await host.prepare()).toBe(false);
		const preparing = host.prepare();
		host.destroy();
		expect(await preparing).toBe(false);
		expect(renderer.destroy).toHaveBeenCalledOnce();
	});

	test('shares one preparation', async () => {
		expect(await Promise.all([host.prepare(), host.prepare()])).toEqual([true, true]);
		expect(await host.prepare()).toBe(true);
		expect(create).toHaveBeenCalledOnce();
	});

	test('prepares again after a failure', async () => {
		create.mockResolvedValueOnce(null);
		expect(await Promise.all([host.prepare(), host.prepare()])).toEqual([false, false]);
		expect(await host.prepare()).toBe(true);
		expect(create).toHaveBeenCalledTimes(2);
	});

	test('goes on drawing the same table with a new renderer when the device is lost', async () => {
		const table = await openPlaying();
		const draw = vi.spyOn(table, 'draw');
		const lost = renderer;
		renderer = createRenderer();
		lost.draw.mockClear();
		await loseDevice(lost);
		await vi.waitFor(() => { expect(frames.size).toBe(1); });
		runFrame();
		expect(create).toHaveBeenCalledTimes(2);
		expect(draw).toHaveBeenCalledOnce();
		expect(lost.draw).not.toHaveBeenCalled();
		expect(renderer.draw).toHaveBeenCalledOnce();
	});

	test('replaces a renderer each time its device is lost', async () => {
		await openPlaying();
		for (let count = 2; count < 5; count++) {
			const lost = renderer;
			renderer = createRenderer();
			await loseDevice(lost);
			await vi.waitFor(() => { expect(frames.size).toBe(1); });
			runFrame();
			expect(create).toHaveBeenCalledTimes(count);
			expect(renderer.draw).toHaveBeenCalledOnce();
		}
	});

	test('shares the preparation that replaces a lost renderer', async () => {
		await host.prepare();
		const { lose, lost } = renderer;
		renderer = createRenderer();
		lose();
		await lost;
		expect(await host.prepare()).toBe(true);
		expect(create).toHaveBeenCalledTimes(2);
	});

	test('tries again to replace a lost renderer at the next message, without a request in between', async () => {
		await openPlaying();
		const lost = renderer;
		renderer = createRenderer();
		create.mockResolvedValueOnce(null);
		await loseDevice(lost);
		await new Promise(resolve => window.setTimeout(resolve));
		expect(create).toHaveBeenCalledTimes(2);
		expect(frames.size).toBe(0);
		host.receive({ type: 'seats', seats: [seat(0), seat(1)] }, 'c0');
		await vi.waitFor(() => {
			rest();
			expect(renderer.draw).toHaveBeenCalled();
		});
		expect(create).toHaveBeenCalledTimes(3);
	});

	test('gives up when the replacement is lost before it draws', async () => {
		await openPlaying();
		const lost = renderer;
		create.mockImplementation(async () => {
			const broken = createRenderer();
			broken.lose();
			return broken as unknown as Renderer;
		});
		const failed = vi.fn();
		void host.failed.then(failed);
		await loseDevice(lost);
		for (let count = 0; count < 10; count++) {
			await new Promise(resolve => window.setTimeout(resolve));
			if (frames.size > 0) runFrame();
		}
		expect(create).toHaveBeenCalledTimes(2);
		expect(frames.size).toBe(0);
		expect(failed).toHaveBeenCalledOnce();
		host.receive({ type: 'seats', seats: [seat(0), seat(1)] }, 'c0');
		runFrame();
		expect(await host.prepare()).toBe(false);
		expect(create).toHaveBeenCalledTimes(2);
		expect(frames.size).toBe(0);
	});

	test('replaces renderers that are lost while there is no table to draw', async () => {
		const failed = vi.fn();
		void host.failed.then(failed);
		for (let count = 1; count < 4; count++) {
			expect(await host.prepare()).toBe(true);
			expect(create).toHaveBeenCalledTimes(count);
			const { lose, lost } = renderer;
			renderer = createRenderer();
			lose();
			await lost;
			if (frames.size > 0) runFrame();
		}
		expect(failed).not.toHaveBeenCalled();
	});

	test.each(['hidden', 'closed'])('does not give up a replacement that is lost undrawn because the table is %s', async reason => {
		await openPlaying();
		const failed = vi.fn();
		void host.failed.then(failed);
		const lost = renderer;
		renderer = createRenderer();
		await loseDevice(lost);
		await vi.waitFor(() => { expect(frames.size).toBe(1); });
		if (reason === 'hidden') vi.spyOn(window.document, 'hidden', 'get').mockReturnValue(true);
		else host.close();
		const undrawn = renderer;
		renderer = createRenderer();
		undrawn.lose();
		await undrawn.lost;
		await new Promise(resolve => window.setTimeout(resolve));
		expect(failed).not.toHaveBeenCalled();
		expect(await host.prepare()).toBe(true);
		expect(create).toHaveBeenCalledTimes(3);
	});

	test('does not replace the renderer it destroyed itself', async () => {
		await openPlaying();
		host.destroy();
		await renderer.lost;
		await new Promise(resolve => window.setTimeout(resolve));
		expect(create).toHaveBeenCalledOnce();
	});

	test('discards a replacement that arrives after the end', async () => {
		await openPlaying();
		const lost = renderer;
		const { promise, resolve } = Promise.withResolvers<Renderer>();
		create.mockReturnValueOnce(promise);
		await loseDevice(lost);
		expect(create).toHaveBeenCalledTimes(2);
		host.destroy();
		const late = createRenderer();
		resolve(late as unknown as Renderer);
		await vi.waitFor(() => { expect(late.destroy).toHaveBeenCalledOnce(); });
		expect(frames.size).toBe(0);
	});

	test('plays sounds on receipt, without waiting for a frame', async () => {
		await host.prepare();
		const table = open();
		host.receive(state(), 'c0');
		host.wakeSpeaker();
		const sounds = [{ kind: 'press' as const, at: { x: 1, y: 2 } }];
		vi.spyOn(table, 'takeSounds').mockReturnValueOnce(sounds);
		speaker.play.mockClear();
		host.receive({ type: 'seats', seats: [seat(0), seat(1)] }, 'c0');
		expect(speaker.play.mock.calls.map(([played]) => played)).toEqual([sounds]);
	});

	test('takes sounds without playing them while muted', async () => {
		await host.prepare();
		const table = open();
		host.wakeSpeaker();
		muted.mockReturnValue(true);
		const take = vi.spyOn(table, 'takeSounds');
		host.receive(state(), 'c0');
		expect(take).toHaveBeenCalledOnce();
		expect(speaker.play).not.toHaveBeenCalled();
	});

	test('wakes for a hand only when the table takes it', async () => {
		const table = await openPlaying();
		const take = vi.spyOn(table, 'receiveHand').mockReturnValueOnce(false);
		host.receiveHand('c1', HAND);
		expect(frames.size).toBe(0);
		take.mockReturnValueOnce(true);
		host.receiveHand('c1', HAND);
		expect(frames.size).toBe(1);
	});

	test('wakes for a gauge only when the table takes it', async () => {
		const table = await openPlaying();
		const take = vi.spyOn(table, 'receiveGauge').mockReturnValueOnce(false);
		host.receiveGauge(0, HAND);
		expect(frames.size).toBe(0);
		take.mockReturnValueOnce(true);
		host.receiveGauge(0, HAND);
		expect(frames.size).toBe(1);
	});

	test('keeps drawing while the actor acts', async () => {
		await host.prepare();
		let left = 3;
		const actor = vi.fn(() => --left > 0);
		const table = open({ actor });
		vi.spyOn(table, 'moving', 'get').mockReturnValue(false);
		for (let count = 0; count < 3; count++) runFrame(1);
		expect(frames.size).toBe(0);
		expect(actor.mock.calls).toEqual(Array.from({ length: 3 }, () => [table, 0.05]));
	});

	test('stops drawing and listening when closed', async () => {
		const table = await openPlaying();
		const aim = vi.spyOn(table, 'aim');
		const receive = vi.spyOn(table, 'receive');
		host.close();
		renderer.draw.mockClear();
		host.receive(state(), 'c0');
		point('pointermove', { x: 1, y: 1 });
		expect(aim).not.toHaveBeenCalled();
		expect(receive).not.toHaveBeenCalled();
		expect(frames.size).toBe(0);
	});

	test('sends pointer input to the newest table only', async () => {
		const first = await openPlaying();
		const press = vi.spyOn(first, 'press');
		const second = open();
		const pressSecond = vi.spyOn(second, 'press');
		point('pointerdown', { x: 1, y: 1 });
		expect(press).not.toHaveBeenCalled();
		expect(pressSecond).toHaveBeenCalledOnce();
	});

	test('wakes the speaker on a press even without a table', () => {
		point('pointerdown', { x: 1, y: 1 });
		expect(speaker.wake).toHaveBeenCalledOnce();
	});

	test('draws loaded avatars and closes them in the end', async () => {
		const bitmap = { close: vi.fn() };
		vi.stubGlobal('createImageBitmap', async () => bitmap);
		vi.stubGlobal('Image', class { public crossOrigin = ''; public src = ''; public async decode() {} });
		await openPlaying();
		await host.loadAvatar({ id: 'u0', avatarUrl: 'https://media.test/avatar' });
		expect(frames.size).toBe(1);
		runFrame();
		expect(renderer.draw.mock.lastCall?.[1]).toEqual(new Map([['u0', bitmap]]));
		host.destroy();
		expect(bitmap.close).toHaveBeenCalledOnce();
	});

	test('closes the picture that a newer one replaces', async () => {
		const bitmaps = [{ close: vi.fn() }, { close: vi.fn() }];
		const made = bitmaps.values();
		vi.stubGlobal('createImageBitmap', async () => made.next().value);
		vi.stubGlobal('Image', class { public async decode() {} });
		await host.loadAvatar({ id: 'u0', avatarUrl: 'https://media.test/old' });
		await host.loadAvatar({ id: 'u0', avatarUrl: 'https://media.test/new' });
		expect(bitmaps.map(({ close }) => close.mock.calls.length)).toEqual([1, 0]);
	});

	test('closes a picture that arrives after the end', async () => {
		const bitmap = { close: vi.fn() };
		const { promise, resolve } = Promise.withResolvers<typeof bitmap>();
		vi.stubGlobal('createImageBitmap', () => promise);
		vi.stubGlobal('Image', class { public async decode() {} });
		const loading = host.loadAvatar({ id: 'u0', avatarUrl: 'https://media.test/avatar' });
		host.destroy();
		resolve(bitmap);
		await loading;
		expect(bitmap.close).toHaveBeenCalledOnce();
	});

	test.each([
		['as it is', false, false],
		['still while animated images are off', true, false],
		['still while data is saved', false, true],
	])('loads an avatar %s', async (_, disableShowingAnimatedImages, avatar) => {
		const { disableShowingAnimatedImages: shown, dataSaver } = prefer.s;
		onTestFinished(() => { Object.assign(prefer.s, { disableShowingAnimatedImages: shown, dataSaver }); });
		Object.assign(prefer.s, { disableShowingAnimatedImages, dataSaver: { ...dataSaver, avatar } });
		const sources: string[] = [];
		vi.stubGlobal('createImageBitmap', async () => ({ close() {} }));
		vi.stubGlobal('Image', class { public set src(value: string) { sources.push(value); } public async decode() {} });
		const avatarUrl = 'https://media.test/avatar';
		await host.loadAvatar({ id: 'u0', avatarUrl });
		expect(getStaticImageUrl(avatarUrl)).not.toBe(avatarUrl);
		expect(sources).toEqual([disableShowingAnimatedImages || avatar ? getStaticImageUrl(avatarUrl) : avatarUrl]);
	});

	test('releases everything and stays still when destroyed', async () => {
		await host.prepare();
		open();
		host.wakeSpeaker();
		expect(frames.size).toBe(1);
		host.destroy();
		expect(frames.size).toBe(0);
		expect(renderer.destroy).toHaveBeenCalledOnce();
		expect(speaker.close).toHaveBeenCalledOnce();
		host.receive(state(), 'c0');
		expect(frames.size).toBe(0);
	});
});

describe('while the page is hidden', () => {
	const ready = { type: 'ready', ready: true };

	test('answers a tally without drawing it, once', async () => {
		await openPlaying();
		renderer.draw.mockClear();
		hide(true);
		host.receive(snapshot(arranging(deal().view())), 'c0');
		expect(sent).toEqual([]);
		host.receive(snapshot(tallied(deal().view())), 'c0');
		expect(sent).toEqual([ready]);
		host.receive({ type: 'seats', seats: [seat(0, { ready: true }), seat(1)] }, 'c0');
		expect(renderer.draw).not.toHaveBeenCalled();
		hide(false);
		rest();
		expect(sent).toEqual([ready]);
	});

	test('answers a tally that is being drawn when the page is hidden', async () => {
		await openPlaying();
		host.receive(snapshot(tallied(deal().view())), 'c0');
		expect(sent).toEqual([]);
		hide(true);
		expect(sent).toEqual([ready]);
		hide(false);
		rest();
		expect(sent).toEqual([ready]);
	});

	test('answers with the next message when there is no connection yet', async () => {
		await host.prepare();
		hide(true);
		let connected = false;
		open({ send: message => connected ? sent.push(message) - 1 : null });
		host.receive(snapshot(tallied(deal().view())), 'c0');
		connected = true;
		expect(sent).toEqual([]);
		host.receive({ type: 'seats', seats: [seat(0), seat(1)] }, 'c0');
		expect(sent).toEqual([ready]);
	});

	test('answers nothing for a spectator', async () => {
		await host.prepare();
		open({ player: null });
		hide(true);
		host.receive(snapshot(tallied(deal().view())), 'c9');
		expect(sent).toEqual([]);
	});

	test.each([true, false])('answers every tally and shows the newest state afterwards (animated: %s)', async animation => {
		const { animation: before } = prefer.s;
		onTestFinished(() => { Object.assign(prefer.s, { animation: before }); });
		Object.assign(prefer.s, { animation });
		await openPlaying();
		hide(true);
		const game = deal();
		for (const round of [1, 2, 3]) {
			host.receive({ ...snapshot({ type: 'tallied', round, game: deal().view() }), answered: { c0: round - 2 } }, 'c0');
			expect(sent).toHaveLength(round);
			host.receive({ type: 'answer', connection: 'c0', input: round - 1, player: 0, events: [] }, 'c0');
			host.receive({ ...snapshot({ type: 'playing', round: round + 1, game: (round < 3 ? deal() : game).view() }), answered: { c0: round - 1 } }, 'c0');
		}
		const result = game.input(1, { type: 'turn' });
		if (!result.accepted) throw new Error();
		host.receive({ type: 'answer', connection: 'c1', input: 0, player: 1, events: result.events }, 'c0');
		hide(false);
		rest();
		const { table: fresh } = openTable({ calm: !animation });
		fresh.receive(snapshot(playing(game.view())), 'c0');
		run(fresh, 5);
		expect(renderer.draw.mock.lastCall?.[0].cards).toEqual(draw(fresh).cards);
	});
});

describe('pointer input', () => {
	test('turns the stock in canvas pixels', async () => {
		const table = await openPlaying();
		point('pointerdown', ownStock(table));
		expect(sent).toEqual([{ type: 'turn' }]);
		expect(canvas.setPointerCapture).not.toHaveBeenCalled();
		expect(frames.size).toBe(1);
	});

	test.each([1, 2])('does not play with button %d', async button => {
		const table = await openPlaying();
		const press = vi.spyOn(table, 'press');
		point('pointerdown', ownStock(table), { button });
		expect(press).not.toHaveBeenCalled();
		expect(sent).toEqual([]);
	});

	test('follows only the pointer that took hold', async () => {
		const table = await openPlaying();
		vi.spyOn(table, 'press').mockReturnValue(true);
		const drag = vi.spyOn(table, 'drag');
		const lift = vi.spyOn(table, 'lift');
		const other = { pointerId: 2, isPrimary: false };
		point('pointerdown', { x: 10, y: 20 });
		expect(canvas.setPointerCapture).toHaveBeenCalledWith(1);
		point('pointerdown', { x: 30, y: 40 }, other);
		point('pointermove', { x: 30, y: 40 }, other);
		point('pointerup', { x: 30, y: 40 }, other);
		expect(table.press).toHaveBeenCalledOnce();
		expect(drag).not.toHaveBeenCalled();
		expect(lift).not.toHaveBeenCalled();
		point('pointermove', { x: 50, y: 60 });
		point('pointerup', { x: 70, y: 80 });
		point('pointerup', { x: 70, y: 80 });
		expect(drag.mock.calls).toEqual([[50, 60]]);
		expect(lift.mock.calls).toEqual([[70, 80]]);
	});

	test('aborts a cancelled hold', async () => {
		const table = await openPlaying();
		vi.spyOn(table, 'press').mockReturnValue(true);
		const abort = vi.spyOn(table, 'abort');
		point('pointercancel', { x: 0, y: 0 });
		expect(abort).not.toHaveBeenCalled();
		point('pointerdown', { x: 0, y: 0 });
		point('pointercancel', { x: 0, y: 0 });
		expect(abort).toHaveBeenCalledOnce();
	});

	test('aims with the primary pointer until it leaves', async () => {
		const table = await openPlaying();
		const aim = vi.spyOn(table, 'aim');
		point('pointermove', { x: 10, y: 20 });
		point('pointermove', { x: 30, y: 40 }, { pointerId: 2, isPrimary: false });
		point('pointerleave', { x: 30, y: 40 }, { pointerId: 2, isPrimary: false });
		point('pointerleave', { x: 10, y: 20 });
		expect(aim.mock.calls).toEqual([[{ x: 10, y: 20 }], [null]]);
	});
});

describe('table-canvas.vue', () => {
	test('offers its host once the page is mounted and destroys it with the page', () => {
		let offered: TableCanvas | null = null;
		const app = createApp({
			setup() {
				const view = useTemplateRef<InstanceType<typeof XTableCanvas>>('canvas');
				onMounted(() => { offered = view.value!.host; });
				return () => h(XTableCanvas, { ref: 'canvas', class: 'page' });
			},
		});
		const root = window.document.createElement('div');
		app.mount(root);
		expect(offered).toBeInstanceOf(TableCanvas);
		expect(root.querySelector('canvas')?.classList.contains('page')).toBe(true);
		const destroy = vi.spyOn(offered!, 'destroy');
		app.unmount();
		expect(destroy).toHaveBeenCalledOnce();
	});
});

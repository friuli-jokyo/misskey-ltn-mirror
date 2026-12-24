/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openTable, playing, ranked, view } from './helper.js';
import type { InputMessage } from 'misskey-games/daifugo/index.js';
import cardFace from '@/utility/daifugo/card-face.wgsl';
import figures from '@/utility/daifugo/figures.wgsl';
import { TableCanvas } from '@/utility/daifugo/table-canvas.js';

const OVER = view({ hands: [0, 0, 1], finished: [1, 0] });
const READY = { type: 'ready', ready: true };

const { create, draw } = vi.hoisted(() => ({ create: vi.fn(), draw: vi.fn() }));

vi.mock('@/utility/tabletop/renderer.js', () => ({ Renderer: { create } }));

let host: TableCanvas;
let sent: InputMessage[];
let frames: ((now: number) => void)[];

function hide(hidden: boolean): void {
	vi.spyOn(window.document, 'hidden', 'get').mockReturnValue(hidden);
	window.document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(async () => {
	draw.mockClear();
	create.mockReset().mockResolvedValue({ measure: () => 0, draw, destroy: () => {}, lost: new Promise(() => {}) });
	sent = [];
	frames = [];
	vi.spyOn(window, 'requestAnimationFrame').mockImplementation(run => frames.push(run));
	const canvas = window.document.createElement('canvas');
	Object.defineProperties(canvas, { clientWidth: { value: 1280 }, clientHeight: { value: 720 } });
	host = new TableCanvas(canvas, 'close');
	await host.prepare();
	host.open({ size: 3, player: 0, key: null, send: message => sent.push(message) - 1, onClose: () => {} });
});

afterEach(() => {
	host.destroy();
	vi.restoreAllMocks();
});

test.each(['before', 'after'])('answers a ranking once without drawing it when the page is hidden %s it arrives', async time => {
	const { snapshot } = await openTable();
	host.receive(snapshot(playing(OVER)), 'c0');
	if (time === 'before') hide(true);
	host.receive(snapshot(ranked(OVER, [1, 0, 2], [1, 2, 0])), 'c0');
	if (time === 'after') {
		expect(sent).toEqual([]);
		hide(true);
	}
	expect(sent).toEqual([READY]);
	hide(false);
	hide(true);
	expect(sent).toEqual([READY]);
	expect(draw).not.toHaveBeenCalled();
});

test('gives the renderer its own shaders and draws once the hand is open', async () => {
	expect(create).toHaveBeenCalledExactlyOnceWith(expect.anything(), undefined, cardFace, figures);
	const { snapshot } = await openTable();
	host.open({ size: 3, player: 0, key: btoa('x'.repeat(32)), send: () => 0, onClose: () => {} });
	host.receive(snapshot(playing(view()), [1, 2, 3]), 'c0');
	for (const run of frames.splice(0)) run(0);
	expect(draw).toHaveBeenCalled();
	const waiting = frames.length;
	await vi.waitFor(() => { expect(frames.length).toBeGreaterThanOrEqual(Math.max(waiting, 1)); });
});

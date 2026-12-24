/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Color, Frame } from '@/utility/tabletop/shapes.js';
import { Renderer } from '@/utility/tabletop/renderer.js';

type FakeTexture = { width: number; height: number; format: string; destroy: ReturnType<typeof vi.fn>; createView: () => FakeTexture };
type Group = { entries: { resource: FakeTexture }[] };
type Pipeline = { fragment: { entryPoint: string } };

const color: Color = [1, 1, 1, 1];
const solid = { x: 0, y: 0, w: 64, h: 88, lift: 0, tiltX: 0, tiltY: 0, angle: 0, start: { x: 0, y: 0, lift: 0, tiltX: 0, tiltY: 0, angle: 0 }, bow: [0, 0, 0], bowed: { x: 0, y: 0 }, stack: 1, color } as const;
const face = { ...solid, kind: 'face', rank: 1, suit: 0, contact: { x: 0, y: 0, strength: 0 } } as const;
const box = { kind: 'box', x: 0, y: 0, w: 1, h: 1, round: 0, depth: 0, fill: color } as const;
const frame: Frame = {
	cards: [{ kind: 'slot', x: 0, y: 0, w: 64, h: 88, opacity: 1 }, { ...solid, kind: 'shadow', print: 0, strength: 1 }, { ...face, grounded: 1 }, { ...face, grounded: 0 }],
	panels: [box, box, box],
	hands: [{ kind: 'disc', x: 0, y: 0, size: 2, depth: 0, fill: color }],
	labels: [{ kind: 'text', text: 'a', size: 20, bold: false, ground: 'felt', color, x: 0, y: 0 }],
	avatars: ['u0', 'u1', 'u2'].map((user, index) => ({ kind: 'avatar', user, size: 20, x: 0, y: 0, light: 1, body: index < 2 ? 1 : 0, rim: color, height: 1 })),
	cardWidth: 64,
};
const images = new Map([['u0', { width: 20, height: 20 } as ImageBitmap]]);

let canvas: HTMLCanvasElement;
let textures: FakeTexture[];
let draws: unknown[][];

function createTexture({ size: [width, height], format }: { size: [number, number]; format: string }): FakeTexture {
	const texture: FakeTexture = { width, height, format, destroy: vi.fn(), createView: () => texture };
	textures.push(texture);
	return texture;
}

function beginRenderPass({ colorAttachments: [{ view }] }: { colorAttachments: { view: FakeTexture }[] }) {
	let pipeline: Pipeline;
	let texture: string | null = null;
	return {
		setBindGroup: (index: number, { entries }: Group) => { if (index === 1) texture = entries[0].resource.format; },
		setPipeline: (next: Pipeline) => { pipeline = next; },
		setVertexBuffer: () => {},
		draw: (vertices: number, instances = 1) => draws.push([view.format, pipeline.fragment.entryPoint, texture, vertices, instances]),
		end: () => {},
	};
}

const device = {
	lost: new Promise(() => {}),
	destroy: vi.fn(),
	createShaderModule: vi.fn((_: { code: string }) => ({})),
	createBindGroupLayout: () => ({}),
	createPipelineLayout: () => ({}),
	createRenderPipelineAsync: async (pipeline: Pipeline) => pipeline,
	createBindGroup: (group: Group) => group,
	createBuffer: ({ size }: { size: number }) => ({ size, destroy: () => {} }),
	createTexture,
	createCommandEncoder: () => ({ beginRenderPass, finish: () => ({}) }),
	queue: { writeBuffer: () => {}, copyExternalImageToTexture: () => {}, submit: () => {} },
};

async function createRenderer(): Promise<Renderer> {
	const renderer = await Renderer.create(canvas, false, 'face');
	if (renderer == null) throw new Error();
	return renderer;
}

const sizes = () => textures.filter(({ destroy }) => destroy.mock.calls.length === 0).map(({ format, width, height }) => [format, width, height]);

describe('Renderer', () => {
	beforeEach(() => {
		textures = [];
		draws = [];
		device.destroy.mockClear();
		canvas = window.document.createElement('canvas');
		Object.assign(canvas, { width: 800, height: 600 });
		canvas.getContext = vi.fn(() => ({ configure: () => {}, getCurrentTexture: () => ({ createView: () => ({ format: 'screen' }) }) })) as unknown as typeof canvas.getContext;
		vi.stubGlobal('GPUTextureUsage', {});
		vi.stubGlobal('GPUBufferUsage', {});
		vi.stubGlobal('GPUShaderStage', {});
		vi.stubGlobal('navigator', { gpu: { requestAdapter: async () => ({ requestDevice: async () => device }), getPreferredCanvasFormat: () => 'screen' } });
		vi.stubGlobal('OffscreenCanvas', class {
			public width = 2048;
			public height = 2048;
			getContext() {
				return { canvas: this, measureText: () => ({ width: 10, actualBoundingBoxAscent: 14 }), fillText() {}, save() {}, beginPath() {}, roundRect() {}, clip() {}, drawImage() {}, restore() {} };
			}
		});
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	test('draws the relief, then the picture from back to front, then the screen', async () => {
		(await createRenderer()).draw(frame, images);
		expect(draws).toEqual([
			['r16float', 'relief_fragment', null, 12, 1],
			['rgba16float', 'table_fragment', null, 3, 1],
			['rgba16float', 'panel_fragment', null, 6, 3],
			['rgba16float', 'label_fragment', 'rgba8unorm', 6, 1],
			['rgba16float', 'panel_fragment', 'rgba8unorm', 6, 2],
			['rgba16float', 'label_fragment', 'rgba8unorm', 6, 1],
			['rgba16float', 'card_fragment', 'r16float', 12, 4],
			['rgba16float', 'panel_fragment', 'r16float', 6, 1],
			['screen', 'screen_fragment', 'rgba16float', 3, 1],
		]);
	});

	test('draws the figures and the raised cards of a game that has them', async () => {
		const renderer = await Renderer.create(canvas, false, 'face', 'figures');
		const figure = { x: 0, y: 0, w: 1, h: 1, fill: color, edge: color, shape: color, form: 0 };
		renderer?.draw({ ...frame, figures: { flat: [figure, figure], standing: [figure] }, raised: [{ ...solid, kind: 'shadow', print: 0, strength: 1 }, { ...face, grounded: 0 }] }, images);
		expect(draws).toEqual([
			['r16float', 'relief_fragment', null, 12, 1],
			['r16float', 'shade_fragment', 'r16float', 12, 1],
			['rgba16float', 'table_fragment', null, 3, 1],
			['rgba16float', 'panel_fragment', null, 6, 3],
			['rgba16float', 'figure_fragment', null, 6, 2],
			['rgba16float', 'label_fragment', 'rgba8unorm', 6, 1],
			['rgba16float', 'panel_fragment', 'rgba8unorm', 6, 2],
			['rgba16float', 'label_fragment', 'rgba8unorm', 6, 1],
			['rgba16float', 'card_fragment', 'r16float', 12, 4],
			['rgba16float', 'figure_fragment', 'r16float', 6, 1],
			['rgba16float', 'cover_fragment', 'r16float', 3, 1],
			['rgba16float', 'card_fragment', 'r16float', 12, 1],
			['rgba16float', 'panel_fragment', 'r16float', 6, 1],
			['screen', 'screen_fragment', 'rgba16float', 3, 1],
		]);
	});

	test('ends the shader with the given card face', async () => {
		device.createShaderModule.mockClear();
		await createRenderer();
		expect(device.createShaderModule.mock.calls).toEqual([[{ code: expect.stringMatching(/face$/) }]]);
	});

	test('leaves no device open when the canvas has no context', async () => {
		const requestDevice = vi.fn(async () => device);
		vi.stubGlobal('navigator', { gpu: { requestAdapter: async () => ({ requestDevice }), getPreferredCanvasFormat: () => 'screen' } });
		canvas.getContext = () => null;
		expect(await Renderer.create(canvas, false, 'face')).toBeNull();
		expect(device.destroy).toHaveBeenCalledTimes(requestDevice.mock.calls.length);
	});

	test('destroys the device when a pipeline fails', async () => {
		const error = new Error();
		vi.spyOn(device, 'createRenderPipelineAsync').mockRejectedValueOnce(error);
		await expect(Renderer.create(canvas, false, 'face')).rejects.toBe(error);
		expect(device.destroy).toHaveBeenCalledOnce();
	});

	test('destroys the device when the atlas cannot be made', async () => {
		vi.stubGlobal('OffscreenCanvas', class { getContext() { return null; } });
		await expect(Renderer.create(canvas, false, 'face')).rejects.toThrow();
		expect(device.destroy).toHaveBeenCalledOnce();
	});

	test('tells when its device is lost', async () => {
		expect((await createRenderer()).lost).toBe(device.lost);
		expect(device.destroy).not.toHaveBeenCalled();
	});

	test('replaces the textures of the canvas only when a side changes', async () => {
		const renderer = await createRenderer();
		renderer.draw(frame, images);
		renderer.draw(frame, images);
		expect(textures).toHaveLength(3);
		for (const [width, height] of [[800, 601], [801, 601]]) {
			Object.assign(canvas, { width, height });
			renderer.draw(frame, images);
			expect(sizes()).toEqual([['rgba8unorm', 2048, 2048], ['r16float', width, height], ['rgba16float', width, height]]);
		}
	});
});

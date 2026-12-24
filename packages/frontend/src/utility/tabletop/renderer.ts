/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Atlas } from './atlas.js';
import { CARD_LAYOUT, LABEL_LAYOUT, PANEL_LAYOUT, cardInstance, figureInstance, labelInstance, panelInstance, reliefInstance, tokenPanel } from './instances.js';
import { PICTURE_FORMAT, RELIEF_FORMAT, createPipelines } from './pipelines.js';
import { FELT } from './shapes.js';
import type { CardInstance, LabelInstance, PanelInstance } from './instances.js';
import type { Pipelines, RaisedPipelines } from './pipelines.js';
import type { Frame } from './shapes.js';

declare const GPUTextureUsage: Record<'TEXTURE_BINDING' | 'COPY_DST' | 'RENDER_ATTACHMENT', number>;
declare const GPUBufferUsage: Record<'VERTEX' | 'UNIFORM' | 'COPY_DST', number>;

const COVER_VERTICES = 3;
const QUAD_VERTICES = 6;
const CARD_VERTICES = QUAD_VERTICES * 2;

type Images = ReadonlyMap<string, ImageBitmap>;
type Surface = { texture: GPUTexture; view: GPUTextureView; group: GPUBindGroup };

function createSurface(device: GPUDevice, layout: GPUBindGroupLayout, descriptor: GPUTextureDescriptor): Surface {
	const texture = device.createTexture(descriptor);
	const view = texture.createView();
	return { texture, view, group: device.createBindGroup({ layout, entries: [{ binding: 0, resource: view }] }) };
}

class CanvasSurface {
	private surface: Surface | null = null;

	constructor(private readonly device: GPUDevice, private readonly layout: GPUBindGroupLayout, private readonly format: GPUTextureFormat) {}

	public fit({ width, height }: HTMLCanvasElement): Surface {
		if (this.surface?.texture.width === width && this.surface.texture.height === height) return this.surface;
		this.surface?.texture.destroy();
		this.surface = createSurface(this.device, this.layout, { size: [width, height], format: this.format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
		return this.surface;
	}
}

class Batch<T> {
	private buffer: GPUBuffer | null = null;
	private count = 0;

	constructor(private readonly device: GPUDevice, private readonly layout: { encode(instances: T[]): ArrayBuffer }, private readonly vertices: number) {}

	public write(instances: T[]): void {
		const data = this.layout.encode(instances);
		if (this.buffer == null || this.buffer.size < data.byteLength) {
			this.buffer?.destroy();
			this.buffer = this.device.createBuffer({ size: Math.max(data.byteLength * 2, 256), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
		}
		if (data.byteLength > 0) this.device.queue.writeBuffer(this.buffer, 0, data);
		this.count = instances.length;
	}

	public draw(pass: GPURenderPassEncoder): void {
		pass.setVertexBuffer(0, this.buffer);
		pass.draw(this.vertices, this.count);
	}
}

export class Renderer {
	private readonly scene: GPUBuffer;
	private readonly sceneGroup: GPUBindGroup;
	private readonly atlas: Atlas;
	private readonly glyphs: Surface;
	private readonly relief: CanvasSurface;
	private readonly picture: CanvasSurface;
	private readonly panels: Batch<PanelInstance>;
	private readonly tokens: Batch<PanelInstance>;
	private readonly hands: Batch<PanelInstance>;
	private readonly labels: Batch<LabelInstance>;
	private readonly portraits: Batch<LabelInstance>;
	private readonly cards: Batch<CardInstance>;
	private readonly restingCards: Batch<CardInstance>;
	private readonly raised: { pipelines: RaisedPipelines; shade: CanvasSurface; flat: Batch<PanelInstance>; standing: Batch<PanelInstance>; shadows: Batch<CardInstance>; cards: Batch<CardInstance> } | null;

	private constructor(
		private readonly device: GPUDevice,
		private readonly canvas: HTMLCanvasElement,
		private readonly context: GPUCanvasContext,
		private readonly pipelines: Pipelines,
		raisedPipelines: RaisedPipelines | null,
		sceneLayout: GPUBindGroupLayout,
		textureLayout: GPUBindGroupLayout,
		private readonly squareAvatars: boolean,
	) {
		this.scene = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
		this.sceneGroup = device.createBindGroup({ layout: sceneLayout, entries: [{ binding: 0, resource: { buffer: this.scene } }] });
		this.atlas = new Atlas(getComputedStyle(canvas).fontFamily, squareAvatars);
		this.glyphs = createSurface(device, textureLayout, { size: [this.atlas.canvas.width, this.atlas.canvas.height], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
		this.relief = new CanvasSurface(device, textureLayout, RELIEF_FORMAT);
		this.picture = new CanvasSurface(device, textureLayout, PICTURE_FORMAT);
		this.panels = new Batch(device, PANEL_LAYOUT, QUAD_VERTICES);
		this.tokens = new Batch(device, PANEL_LAYOUT, QUAD_VERTICES);
		this.hands = new Batch(device, PANEL_LAYOUT, QUAD_VERTICES);
		this.labels = new Batch(device, LABEL_LAYOUT, QUAD_VERTICES);
		this.portraits = new Batch(device, LABEL_LAYOUT, QUAD_VERTICES);
		this.cards = new Batch(device, CARD_LAYOUT, CARD_VERTICES);
		this.restingCards = new Batch(device, CARD_LAYOUT, CARD_VERTICES);
		this.raised = raisedPipelines != null ? {
			pipelines: raisedPipelines,
			shade: new CanvasSurface(device, textureLayout, RELIEF_FORMAT),
			flat: new Batch(device, PANEL_LAYOUT, QUAD_VERTICES),
			standing: new Batch(device, PANEL_LAYOUT, QUAD_VERTICES),
			shadows: new Batch(device, CARD_LAYOUT, CARD_VERTICES),
			cards: new Batch(device, CARD_LAYOUT, CARD_VERTICES),
		} : null;
	}

	public static async create(canvas: HTMLCanvasElement, squareAvatars: boolean, cardFace: string, figures: string | null = null): Promise<Renderer | null> {
		if (!('gpu' in navigator)) return null;
		const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
		if (context == null) return null;
		const adapter = await navigator.gpu.requestAdapter();
		const device = await adapter?.requestDevice();
		if (device == null) return null;
		try {
			const format = navigator.gpu.getPreferredCanvasFormat();
			context.configure({ device, format, alphaMode: 'opaque' });
			const { pipelines, raisedPipelines, sceneLayout, textureLayout } = await createPipelines(device, format, cardFace, figures);
			return new Renderer(device, canvas, context, pipelines, raisedPipelines, sceneLayout, textureLayout, squareAvatars);
		} catch (error) {
			device.destroy();
			throw error;
		}
	}

	public get lost(): Promise<unknown> {
		return this.device.lost;
	}

	public measure(text: string, size: number, bold: boolean): number {
		return this.atlas.measure(text, size, bold);
	}

	private uploadLabels(labels: Frame['labels'], avatars: Frame['avatars'], images: Images): void {
		const portraits = avatars.flatMap(avatar => {
			const image = images.get(avatar.user);
			return image == null ? [] : [{ ...avatar, image }];
		});
		const prints = [...labels, ...portraits];
		const { glyphs, changed } = this.atlas.pack(prints);
		const { canvas } = this.atlas;
		if (changed) this.device.queue.copyExternalImageToTexture({ source: canvas }, { texture: this.glyphs.texture, premultipliedAlpha: true }, [canvas.width, canvas.height]);
		const instances = glyphs.map((glyph, index) => labelInstance(prints[index], glyph));
		this.labels.write(instances.slice(0, labels.length));
		this.portraits.write(instances.slice(labels.length));
	}

	private upload({ cards, panels, hands, labels, avatars, cardWidth, figures, raised = [] }: Frame, images: Images): void {
		this.device.queue.writeBuffer(this.scene, 0, new Float32Array([this.canvas.width, this.canvas.height, cardWidth, 0, ...FELT]));
		this.panels.write(panels.map(panel => panelInstance(panel, this.squareAvatars)));
		this.tokens.write(avatars.filter(({ body }) => body > 0).map(avatar => panelInstance(tokenPanel(avatar), this.squareAvatars)));
		this.hands.write(hands.map(panel => panelInstance(panel, this.squareAvatars)));
		this.uploadLabels(labels, avatars, images);
		this.cards.write(cards.map(cardInstance));
		this.restingCards.write(cards.filter(card => 'grounded' in card).filter(({ grounded }) => grounded > 0).map(reliefInstance));
		this.raised?.flat.write((figures?.flat ?? []).map(figureInstance));
		this.raised?.standing.write((figures?.standing ?? []).map(figureInstance));
		this.raised?.shadows.write(raised.filter(({ kind }) => kind === 'shadow').map(cardInstance));
		this.raised?.cards.write(raised.filter(({ kind }) => kind !== 'shadow').map(cardInstance));
	}

	private beginPass(encoder: GPUCommandEncoder, view: GPUTextureView): GPURenderPassEncoder {
		const pass = encoder.beginRenderPass({ colorAttachments: [{ view, clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' }] });
		pass.setBindGroup(0, this.sceneGroup);
		return pass;
	}

	private drawRelief(encoder: GPUCommandEncoder, relief: Surface): void {
		const pass = this.beginPass(encoder, relief.view);
		pass.setPipeline(this.pipelines.relief);
		this.restingCards.draw(pass);
		pass.end();
	}

	private drawShade(encoder: GPUCommandEncoder, relief: Surface): Surface | null {
		if (this.raised == null) return null;
		const shade = this.raised.shade.fit(this.canvas);
		const pass = this.beginPass(encoder, shade.view);
		pass.setBindGroup(1, relief.group);
		pass.setPipeline(this.raised.pipelines.shade);
		this.raised.shadows.draw(pass);
		pass.end();
		return shade;
	}

	private drawPicture(encoder: GPUCommandEncoder, picture: Surface, relief: Surface, shade: Surface | null): void {
		const { pipelines, raised } = this;
		const pass = this.beginPass(encoder, picture.view);
		pass.setPipeline(pipelines.table);
		pass.draw(COVER_VERTICES);
		pass.setPipeline(pipelines.panel);
		this.panels.draw(pass);
		if (raised != null) {
			pass.setPipeline(raised.pipelines.figure);
			raised.flat.draw(pass);
		}
		pass.setPipeline(pipelines.label);
		pass.setBindGroup(1, this.glyphs.group);
		this.labels.draw(pass);
		pass.setPipeline(pipelines.panel);
		this.tokens.draw(pass);
		pass.setPipeline(pipelines.label);
		this.portraits.draw(pass);
		pass.setPipeline(pipelines.card);
		pass.setBindGroup(1, relief.group);
		this.cards.draw(pass);
		if (raised != null && shade != null) {
			pass.setPipeline(raised.pipelines.figure);
			raised.standing.draw(pass);
			pass.setPipeline(raised.pipelines.cover);
			pass.setBindGroup(1, shade.group);
			pass.draw(COVER_VERTICES);
			pass.setPipeline(pipelines.card);
			pass.setBindGroup(1, relief.group);
			raised.cards.draw(pass);
		}
		pass.setPipeline(pipelines.panel);
		this.hands.draw(pass);
		pass.end();
	}

	private drawScreen(encoder: GPUCommandEncoder, picture: Surface): void {
		const pass = this.beginPass(encoder, this.context.getCurrentTexture().createView());
		pass.setBindGroup(1, picture.group);
		pass.setPipeline(this.pipelines.screen);
		pass.draw(COVER_VERTICES);
		pass.end();
	}

	public draw(frame: Frame, images: Images): void {
		this.upload(frame, images);
		const relief = this.relief.fit(this.canvas);
		const picture = this.picture.fit(this.canvas);
		const encoder = this.device.createCommandEncoder();
		this.drawRelief(encoder, relief);
		const shade = this.drawShade(encoder, relief);
		this.drawPicture(encoder, picture, relief, shade);
		this.drawScreen(encoder, picture);
		this.device.queue.submit([encoder.finish()]);
	}

	public destroy(): void {
		this.device.destroy();
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import outlines from './outlines.wgsl';
import shaders from './renderer.wgsl';
import { CARD_LAYOUT, LABEL_LAYOUT, PANEL_LAYOUT } from './instances.js';

declare const GPUShaderStage: Record<'VERTEX' | 'FRAGMENT', number>;

export const RELIEF_FORMAT = 'r16float';
export const PICTURE_FORMAT = 'rgba16float';

export type Pipelines = Record<'table' | 'panel' | 'label' | 'card' | 'relief' | 'screen', GPURenderPipeline>;
export type RaisedPipelines = Record<'figure' | 'shade' | 'cover', GPURenderPipeline>;

export async function createPipelines(device: GPUDevice, screenFormat: GPUTextureFormat, cardFace: string, figures: string | null): Promise<{ pipelines: Pipelines; raisedPipelines: RaisedPipelines | null; sceneLayout: GPUBindGroupLayout; textureLayout: GPUBindGroupLayout }> {
	const module = device.createShaderModule({ code: shaders + outlines + (figures ?? '') + cardFace });
	const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
	const highest: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'max' };
	const picture: GPUColorTargetState = { format: PICTURE_FORMAT, blend: { color: over, alpha: over } };
	const sceneLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} }] });
	const textureLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} }] });
	const plain = device.createPipelineLayout({ bindGroupLayouts: [sceneLayout] });
	const textured = device.createPipelineLayout({ bindGroupLayouts: [sceneLayout, textureLayout] });
	const create = (vertex: string, fragment: string, layout: GPUPipelineLayout, buffers: GPUVertexBufferLayout[], target: GPUColorTargetState) => device.createRenderPipelineAsync({
		layout,
		primitive: { topology: 'triangle-list' },
		vertex: { module, entryPoint: vertex, buffers },
		fragment: { module, entryPoint: fragment, targets: [target] },
	});
	const createRaised = async () => {
		const [figure, shade, cover] = await Promise.all([
			create('panel_vertex', 'figure_fragment', plain, [PANEL_LAYOUT.buffer], picture),
			create('card_vertex', 'shade_fragment', textured, [CARD_LAYOUT.buffer], { format: RELIEF_FORMAT, blend: { color: highest, alpha: highest } }),
			create('canvas_vertex', 'cover_fragment', textured, [], picture),
		]);
		return { figure, shade, cover };
	};
	const [table, panel, label, card, relief, screen] = await Promise.all([
		create('canvas_vertex', 'table_fragment', plain, [], picture),
		create('panel_vertex', 'panel_fragment', plain, [PANEL_LAYOUT.buffer], picture),
		create('label_vertex', 'label_fragment', textured, [LABEL_LAYOUT.buffer], picture),
		create('card_vertex', 'card_fragment', textured, [CARD_LAYOUT.buffer], picture),
		create('card_vertex', 'relief_fragment', plain, [CARD_LAYOUT.buffer], { format: RELIEF_FORMAT, blend: { color: highest, alpha: highest } }),
		create('canvas_vertex', 'screen_fragment', textured, [], { format: screenFormat }),
	]);
	return { pipelines: { table, panel, label, card, relief, screen }, raisedPipelines: figures != null ? await createRaised() : null, sceneLayout, textureLayout };
}

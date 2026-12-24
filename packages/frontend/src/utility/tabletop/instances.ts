/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PORTRAIT_INSET, TEXT_MARGIN } from './atlas.js';
import { UNIT } from './card-design.js';
import { STRAIGHT } from './piece.js';
import { fade } from './shapes.js';
import type { Avatar, CardShape, Color, Figure, Numeral, Panel, PlayingCard, Rectangle, Text } from './shapes.js';

type Values = {
	uint32: readonly [number];
	float32: readonly [number];
	float32x2: readonly [number, number];
	float32x3: readonly [number, number, number];
	float32x4: readonly [number, number, number, number];
	uint32x2: readonly [number, number];
};
type Formats = Record<string, keyof Values>;
type Instance<T extends Formats> = { [Name in keyof T]: Values[T[Name]] };

const WORDS: Record<keyof Values, number> = { uint32: 1, float32: 1, float32x2: 2, float32x3: 3, float32x4: 4, uint32x2: 2 };
const WORD_BYTES = 4;
const BACK = 0;
const SLOT = 14;
const SHADOW = 15;
const FLAT_CONTACT = 1;
const RAISED_CONTACT = 4;
const BOX = 0;
const DISC = 1;
const BELTS = 2;
const GROUNDS = { paper: 0, felt: 1 };
const PORTRAIT = 2;
const BELT = 3;
const TOKEN_BEVEL = 2 * UNIT;
const NONE: Color = [0, 0, 0, 0];

export class InstanceLayout<const T extends Formats> {
	public readonly buffer: GPUVertexBufferLayout;
	private readonly fields: { name: keyof T; at: number; integer: boolean }[] = [];
	private readonly words: number = 0;

	constructor(formats: T) {
		const attributes: GPUVertexAttribute[] = [];
		for (const [name, format] of Object.entries(formats)) {
			attributes.push({ shaderLocation: attributes.length, offset: this.words * WORD_BYTES, format });
			this.fields.push({ name, at: this.words, integer: format.startsWith('uint32') });
			this.words += WORDS[format];
		}
		this.buffer = { arrayStride: this.words * WORD_BYTES, stepMode: 'instance', attributes };
	}

	public encode(instances: Instance<T>[]): ArrayBuffer {
		const data = new ArrayBuffer(instances.length * this.words * WORD_BYTES);
		const floats = new Float32Array(data);
		const integers = new Uint32Array(data);
		for (const [index, instance] of instances.entries()) {
			for (const { name, at, integer } of this.fields) (integer ? integers : floats).set(instance[name], index * this.words + at);
		}
		return data;
	}
}

export const CARD_LAYOUT = new InstanceLayout({ rect: 'float32x4', face: 'uint32x2', color: 'float32x4', pose: 'float32x4', stack: 'float32', under: 'float32x4', start: 'float32x4', shift: 'float32x2', bow: 'float32x3', bowed: 'float32x2' });
export const PANEL_LAYOUT = new InstanceLayout({ rect: 'float32x4', fill: 'float32x4', edge: 'float32x4', shape: 'float32x4', form: 'uint32' });
export const LABEL_LAYOUT = new InstanceLayout({ rect: 'float32x4', origin: 'float32x4', color: 'float32x4', opening: 'float32x4' });

export type CardInstance = Parameters<typeof CARD_LAYOUT.encode>[0][number];
export type PanelInstance = Parameters<typeof PANEL_LAYOUT.encode>[0][number];
export type LabelInstance = Parameters<typeof LABEL_LAYOUT.encode>[0][number];

export function cardInstance(shape: CardShape): CardInstance {
	const rect = [shape.x, shape.y, shape.w, shape.h] as const;
	if (shape.kind === 'slot') return { rect, face: [SLOT, 0], color: [0, 0, 0, shape.opacity], pose: NONE, stack: [1], under: NONE, start: NONE, shift: [0, 0], bow: STRAIGHT, bowed: [0, 0] };
	const { color, lift, tiltX, tiltY, angle, start, stack, bow, bowed } = shape;
	const solid = { rect, color, pose: [lift, tiltX, tiltY, angle], stack: [stack], start: [start.lift, start.tiltX, start.tiltY, start.angle], shift: [shape.x - start.x, shape.y - start.y], bow, bowed: [bowed.x, bowed.y] } as const;
	if (shape.kind === 'shadow') return { ...solid, face: [SHADOW, shape.print], under: [0, 0, 0, shape.strength] };
	const { contact } = shape;
	return { ...solid, face: shape.kind === 'face' ? [shape.rank, shape.suit] : [BACK, shape.pattern], under: [contact.x, contact.y, contact.angle != null ? RAISED_CONTACT + contact.angle : FLAT_CONTACT, contact.strength] };
}

export const reliefInstance = (card: PlayingCard): CardInstance => ({ ...cardInstance(card), color: [0, 0, 0, card.grounded] });

export function panelInstance(panel: Panel, squareTokens: boolean): PanelInstance {
	const { x, y, depth, border, bevel = 0 } = panel;
	const width = border?.width ?? 0;
	const surface = { fill: panel.fill, edge: border?.color ?? NONE };
	if (panel.kind === 'belts') return { ...surface, rect: [x, y, panel.w, panel.h], shape: [panel.filled, panel.pitch, depth, 0], form: [BELTS] };
	if (panel.kind === 'box') return { ...surface, rect: [x, y, panel.w, panel.h], shape: [panel.round, width, depth, bevel], form: [BOX] };
	const { size } = panel;
	const square = panel.kind === 'token' && squareTokens;
	return { ...surface, rect: [x, y, size, size], shape: [square ? size / 5 : size / 2, width, depth, bevel], form: [square ? BOX : DISC] };
}

export const figureInstance = ({ x, y, w, h, fill, edge, shape, form }: Figure): PanelInstance => ({ rect: [x, y, w, h], fill, edge, shape, form: [form] });

export const tokenPanel = ({ x, y, size, body, rim, height }: Avatar): Panel => ({ kind: 'token', x, y, size, fill: fade(rim, body), depth: -height, bevel: TOKEN_BEVEL * size });

export function labelInstance(label: Text | Numeral | Avatar, { x, y, w, h }: Rectangle): LabelInstance {
	if (label.kind === 'avatar') return { rect: [Math.round(label.x + label.size * PORTRAIT_INSET), Math.round(label.y + label.size * PORTRAIT_INSET), w, h], origin: [x, y, PORTRAIT, 0], color: [label.light, label.light, label.light, 1], opening: NONE };
	const [r, g, b, a] = label.color;
	const left = Math.round(label.x) - TEXT_MARGIN;
	const top = Math.round(label.y - h / 2);
	const color = [r * a, g * a, b * a, a] as const;
	if (label.kind === 'text') return { rect: [left, top, w, h], origin: [x, y, GROUNDS[label.ground], 0], color, opening: NONE };
	const { opening, shift } = label;
	return { rect: [left, top + shift, w, h], origin: [x, y, BELT, opening.depth], color, opening: [opening.x, opening.y, opening.w, opening.h] };
}

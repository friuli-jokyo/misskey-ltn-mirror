/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { UNIT } from './card-design.js';
import type { Avatar, Numeral, Rectangle, Text } from './shapes.js';

const WIDTH = 2048;
const HEIGHT = 2048;
export const PORTRAIT_INSET = 4 * UNIT;
export const TEXT_MARGIN = 2;
export const portraitSize = (size: number): number => Math.round(size * (1 - 2 * PORTRAIT_INSET));

type Portrait = Avatar & { image: ImageBitmap };
export type Print = Text | Numeral | Portrait;

export class Atlas {
	private readonly pen: OffscreenCanvasRenderingContext2D;
	private readonly glyphs = new Map<string, Rectangle>();
	private readonly widths = new Map<string, number>();
	private shelf = { x: 0, y: 0, h: 0 };
	private changed = false;

	constructor(private readonly family: string, private readonly squareAvatars: boolean) {
		const pen = new OffscreenCanvas(WIDTH, HEIGHT).getContext('2d', { willReadFrequently: true });
		if (pen == null) throw new Error();
		this.pen = pen;
	}

	public get canvas(): OffscreenCanvas {
		return this.pen.canvas;
	}

	private font(size: number, bold: boolean): string {
		return `${bold ? 700 : 400} ${size}px ${this.family}`;
	}

	public measure(text: string, size: number, bold: boolean): number {
		const key = `${size}|${bold}|${text}`;
		let width = this.widths.get(key);
		if (width == null) {
			this.pen.font = this.font(size, bold);
			width = this.pen.measureText(text).width;
			this.widths.set(key, width);
		}
		return width;
	}

	private reset(): void {
		this.glyphs.clear();
		this.widths.clear();
		this.shelf = { x: 0, y: 0, h: 0 };
		this.pen.clearRect(0, 0, WIDTH, HEIGHT);
	}

	private place(w: number, h: number): Rectangle | null {
		if (this.shelf.x + w > WIDTH) this.shelf = { x: 0, y: this.shelf.y + this.shelf.h, h: 0 };
		if (this.shelf.y + h > HEIGHT) return null;
		const glyph = { x: this.shelf.x, y: this.shelf.y, w, h };
		this.shelf = { x: glyph.x + w, y: glyph.y, h: Math.max(this.shelf.h, h) };
		this.changed = true;
		return glyph;
	}

	private drawText({ text, size, bold }: Text | Numeral, { x, y, h }: Rectangle): void {
		this.pen.font = this.font(size, bold);
		this.pen.fillStyle = '#fff';
		this.pen.textBaseline = 'alphabetic';
		this.pen.fillText(text, x + TEXT_MARGIN, y + Math.round((h + this.pen.measureText('0').actualBoundingBoxAscent) / 2));
	}

	private drawPortrait({ image }: Portrait, { x, y, w, h }: Rectangle): void {
		const side = Math.min(image.width, image.height);
		this.pen.save();
		this.pen.beginPath();
		this.pen.roundRect(x, y, w, h, this.squareAvatars ? w / 5 : w / 2);
		this.pen.clip();
		this.pen.imageSmoothingQuality = 'high';
		this.pen.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, x, y, w, h);
		this.pen.restore();
	}

	private glyph(print: Print): Rectangle | null {
		const key = print.kind === 'avatar' ? `avatar|${portraitSize(print.size)}|${print.user}` : `text|${print.size}|${print.bold}|${print.text}`;
		const known = this.glyphs.get(key);
		if (known != null) return known;
		const glyph = print.kind === 'avatar'
			? this.place(portraitSize(print.size), portraitSize(print.size))
			: this.place(Math.ceil(this.measure(print.text, print.size, print.bold)) + 2 * TEXT_MARGIN, Math.ceil(print.size * 1.5));
		if (glyph == null) return null;
		if (print.kind === 'avatar') this.drawPortrait(print, glyph);
		else this.drawText(print, glyph);
		this.glyphs.set(key, glyph);
		return glyph;
	}

	private glyphsIn(prints: Print[]): Rectangle[] | null {
		const glyphs: Rectangle[] = [];
		for (const print of prints) {
			const glyph = this.glyph(print);
			if (glyph == null) return null;
			glyphs.push(glyph);
		}
		return glyphs;
	}

	public pack(prints: Print[]): { glyphs: Rectangle[]; changed: boolean } {
		let glyphs = this.glyphsIn(prints);
		if (glyphs == null) {
			this.reset();
			glyphs = this.glyphsIn(prints) ?? [];
		}
		const { changed } = this;
		this.changed = false;
		return { glyphs, changed };
	}
}

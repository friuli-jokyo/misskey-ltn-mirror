/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Point } from 'misskey-games';

export interface PointedTable {
	aim(at: Point | null): void;
	press(x: number, y: number): boolean;
	drag(x: number, y: number): void;
	lift(x: number, y: number): void;
	abort(): void;
}

export class PointerInput {
	private readonly listeners = new AbortController();
	private pointer: number | null = null;

	constructor(private readonly canvas: HTMLCanvasElement, private readonly table: PointedTable, private readonly wake: () => void) {
		const { signal } = this.listeners;
		canvas.addEventListener('pointerdown', ev => this.press(ev), { signal });
		canvas.addEventListener('pointermove', ev => this.move(ev), { signal });
		canvas.addEventListener('pointerup', ev => this.finish(ev, () => table.lift(...this.position(ev))), { signal });
		canvas.addEventListener('pointercancel', ev => this.finish(ev, () => table.abort()), { signal });
		canvas.addEventListener('pointerleave', ev => { if (ev.isPrimary) table.aim(null); }, { signal });
		window.document.addEventListener('visibilitychange', () => { if (window.document.hidden) table.aim(null); }, { signal });
	}

	public close(): void {
		this.listeners.abort();
	}

	private position(ev: PointerEvent): [number, number] {
		const { width, height, clientWidth, clientHeight } = this.canvas;
		return [ev.offsetX * width / clientWidth, ev.offsetY * height / clientHeight];
	}

	private aim(ev: PointerEvent): void {
		const [x, y] = this.position(ev);
		if (ev.isPrimary) this.table.aim({ x, y });
	}

	private press(ev: PointerEvent): void {
		this.aim(ev);
		if (this.pointer != null || ev.button !== 0) return;
		if (this.table.press(...this.position(ev))) {
			this.pointer = ev.pointerId;
			this.canvas.setPointerCapture(ev.pointerId);
		}
		this.wake();
	}

	private move(ev: PointerEvent): void {
		this.aim(ev);
		if (ev.pointerId === this.pointer) this.table.drag(...this.position(ev));
	}

	private finish(ev: PointerEvent, act: () => void): void {
		if (ev.pointerId !== this.pointer) return;
		this.pointer = null;
		act();
		this.wake();
	}
}

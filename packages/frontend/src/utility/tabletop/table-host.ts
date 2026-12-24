/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { AvatarUser } from '@/utility/tabletop/avatars.js';
import type { PointedTable } from '@/utility/tabletop/pointer-input.js';
import type { Frame, Measure } from '@/utility/tabletop/shapes.js';
import type { Audience, Sound } from '@/utility/tabletop/speaker.js';
import { prefer } from '@/preferences.js';
import { isMute } from '@/utility/sound.js';
import { Avatars } from '@/utility/tabletop/avatars.js';
import { PointerInput } from '@/utility/tabletop/pointer-input.js';
import { Renderer } from '@/utility/tabletop/renderer.js';
import { Speaker, hear } from '@/utility/tabletop/speaker.js';

const MAX_FRAME = 0.05;

export interface DrawnTable extends PointedTable {
	readonly layout: Audience;
	readonly moving: boolean;
	resize(width: number, height: number): void;
	acknowledge(): void;
	takeSounds(): Sound[];
}

type Shaders = { cardFace: string; figures?: string };
type Actor<Table> = (table: Table, elapsed: number) => boolean;

export abstract class TableHost<Table extends DrawnTable> {
	private readonly avatars = new Avatars();
	private readonly observer = new ResizeObserver(() => this.resize());
	private readonly listeners = new AbortController();
	private preparation: Promise<boolean> | null = null;
	private renderer: Renderer | null = null;
	private speaker: Speaker | null = null;
	private shown: { table: Table; actor: Actor<Table>; input: PointerInput } | null = null;
	private frame: number | null = null;
	private previous = 0;
	private replacing = false;
	private readonly failure = Promise.withResolvers<void>();

	constructor(private readonly canvas: HTMLCanvasElement, private readonly shaders: Shaders) {
		this.observer.observe(canvas);
		canvas.addEventListener('pointerdown', () => this.wakeSpeaker(), { signal: this.listeners.signal });
		window.document.addEventListener('visibilitychange', () => this.acknowledgeUnseen(), { signal: this.listeners.signal });
	}

	public get failed(): Promise<void> {
		return this.failure.promise;
	}

	protected abstract paint(table: Table, elapsed: number, measure: Measure): Frame;

	public prepare(): Promise<boolean> {
		return this.preparation ??= this.createRenderer();
	}

	private async createRenderer(): Promise<boolean> {
		const renderer = await Renderer.create(this.canvas, prefer.s.squareAvatars, this.shaders.cardFace, this.shaders.figures).catch(() => null);
		if (this.listeners.signal.aborted) {
			renderer?.destroy();
			return false;
		}
		if (renderer == null) {
			this.preparation = null;
			return false;
		}
		this.renderer = renderer;
		void renderer.lost.then(() => this.dropRenderer());
		this.wake();
		return true;
	}

	private dropRenderer(): void {
		if (this.listeners.signal.aborted) return;
		this.renderer = null;
		if (this.replacing && this.shown != null && !window.document.hidden) {
			this.preparation = Promise.resolve(false);
			this.failure.resolve();
			return;
		}
		this.preparation = null;
		this.wake();
	}

	private acknowledgeUnseen(): void {
		if (window.document.hidden) this.shown?.table.acknowledge();
	}

	protected show(table: Table, actor: Actor<Table> = () => false): Table {
		this.close();
		this.shown = { table, actor, input: new PointerInput(this.canvas, table, () => this.wake()) };
		this.resize();
		return table;
	}

	public close(): void {
		this.shown?.input.close();
		this.shown = null;
	}

	protected update(change: (table: Table) => boolean): void {
		if (this.shown != null && change(this.shown.table)) this.wake();
	}

	public async loadAvatar(user: AvatarUser): Promise<void> {
		await this.avatars.load(user);
		this.wake();
	}

	public wakeSpeaker(): void {
		this.speaker ??= new Speaker();
		void this.speaker.wake();
	}

	public destroy(): void {
		this.listeners.abort();
		this.close();
		this.observer.disconnect();
		if (this.frame != null) window.cancelAnimationFrame(this.frame);
		this.renderer?.destroy();
		void this.speaker?.close();
		this.avatars.close();
	}

	protected wake(): void {
		this.acknowledgeUnseen();
		if (this.frame != null || this.listeners.signal.aborted) return;
		this.previous = performance.now();
		this.frame = window.requestAnimationFrame(now => this.tick(now));
	}

	private tick(now: number): void {
		this.frame = null;
		const { renderer, shown } = this;
		if (shown == null) return;
		if (renderer == null) {
			this.replacing = true;
			void this.prepare();
			return;
		}
		const { table, actor } = shown;
		const elapsed = Math.min(Math.max(now - this.previous, 0) / 1000, MAX_FRAME);
		const frame = this.paint(table, elapsed, (text, size, bold) => renderer.measure(text, size, bold));
		this.previous = now;
		this.playSounds(table);
		renderer.draw(frame, this.avatars.images);
		this.replacing = false;
		const acting = actor(table, elapsed);
		if (this.frame == null && (acting || table.moving)) this.frame = window.requestAnimationFrame(next => this.tick(next));
	}

	protected playSounds(table: Table): void {
		const sounds = table.takeSounds();
		if (!isMute()) this.speaker?.play(hear(sounds, table.layout), prefer.s['sound.masterVolume']);
	}

	private resize(): void {
		const { canvas } = this;
		canvas.width = Math.max(1, Math.round(canvas.clientWidth * window.devicePixelRatio));
		canvas.height = Math.max(1, Math.round(canvas.clientHeight * window.devicePixelRatio));
		this.shown?.table.resize(canvas.width, canvas.height);
		this.wake();
	}
}

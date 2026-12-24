/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Point } from 'misskey-games';

export class Trace {
	private step: Point = { x: 0, y: 0 };
	private period = 0;

	constructor(public at: Point, private moved: number) {}

	public move(at: Point, now: number, period = now - this.moved): void {
		const step = { x: at.x - this.at.x, y: at.y - this.at.y };
		this.step = period > 0 ? step : { x: this.step.x + step.x, y: this.step.y + step.y };
		if (period > 0) this.period = period;
		this.at = at;
		this.moved = now;
	}

	public velocity(now: number): Point {
		const time = this.period + now - this.moved;
		return time > 0 ? { x: this.step.x / time, y: this.step.y / time } : { x: 0, y: 0 };
	}
}

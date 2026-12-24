/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Hand } from 'misskey-games';
import type { StateMessage } from 'misskey-games/daifugo/index.js';
import type { TableOptions } from '@/utility/daifugo/table.js';
import type { Frame, Measure } from '@/utility/tabletop/shapes.js';
import { prefer } from '@/preferences.js';
import cardFace from '@/utility/daifugo/card-face.wgsl';
import figures from '@/utility/daifugo/figures.wgsl';
import { Table } from '@/utility/daifugo/table.js';
import { TableHost } from '@/utility/tabletop/table-host.js';

export class TableCanvas extends TableHost<Table> {
	constructor(canvas: HTMLCanvasElement, private readonly closeLabel: string) {
		super(canvas, { cardFace, figures });
	}

	protected paint(table: Table, elapsed: number, measure: Measure): Frame {
		return table.draw(elapsed, measure, this.closeLabel);
	}

	public open({ actor, ...options }: Pick<TableOptions, 'size' | 'player' | 'key' | 'send' | 'onClose'> & { actor?: (table: Table, elapsed: number) => boolean }): Table {
		return this.show(new Table({ ...options, calm: !prefer.s.animation, change: () => this.wake() }), actor);
	}

	public receive(message: StateMessage, connection: string): void {
		this.update(table => {
			table.receive(message, connection);
			return true;
		});
	}

	public receiveHand(connection: string, hand: Hand | null): void {
		this.update(table => table.receiveHand(connection, hand));
	}

	public receiveGauge(): void {}
}

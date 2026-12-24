/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Gauge, Hand } from 'misskey-games';
import type { InputMessage, StateMessage } from 'misskey-games/nerts/index.js';
import type { ButtonLabels } from '@/utility/nerts/status.js';
import type { Frame, Measure } from '@/utility/tabletop/shapes.js';
import { prefer } from '@/preferences.js';
import cardFace from '@/utility/nerts/card-face.wgsl';
import { Table } from '@/utility/nerts/table.js';
import { TableHost } from '@/utility/tabletop/table-host.js';

type TableOptions = {
	size: number;
	player: number | null;
	send: (message: InputMessage) => number | null;
	onClose?: () => void;
	actor?: (table: Table, elapsed: number) => boolean;
};

export class TableCanvas extends TableHost<Table> {
	constructor(canvas: HTMLCanvasElement, private readonly buttonLabels: ButtonLabels) {
		super(canvas, { cardFace });
	}

	protected paint(table: Table, elapsed: number, measure: Measure): Frame {
		return table.draw(elapsed, measure, this.buttonLabels);
	}

	public open({ size, player, send, onClose = () => {}, actor }: TableOptions): Table {
		return this.show(new Table(size, player, !prefer.s.animation, send, onClose), actor);
	}

	public receive(message: StateMessage, connection: string): void {
		this.update(table => {
			table.receive(message, connection);
			this.playSounds(table);
			return true;
		});
	}

	public receiveHand(connection: string, hand: Hand | null): void {
		this.update(table => table.receiveHand(connection, hand));
	}

	public receiveGauge(player: number, gauge: Gauge): void {
		this.update(table => table.receiveGauge(player, gauge));
	}
}

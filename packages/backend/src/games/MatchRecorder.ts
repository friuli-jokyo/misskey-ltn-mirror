/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { isUndecided, stageWinners } from 'misskey-games';
import type { Hand, InputMessage, StateMessage } from 'misskey-games';
import { MatchRecord } from './MatchRecord.js';
import type { GameName } from './names.js';

export type RecordOptions = { directory: string; onError: (error: unknown) => void };

type Recording =
	| { type: 'idle' }
	| { type: 'active'; record: MatchRecord }
	| { type: 'closed' };

export class MatchRecorder {
	private recording: Recording = { type: 'idle' };

	constructor(private readonly game: GameName, private readonly options: RecordOptions) {}

	private get record(): MatchRecord | null {
		return this.recording.type === 'active' ? this.recording.record : null;
	}

	public state(message: StateMessage): void {
		if (message.type === 'snapshot' && this.recording.type === 'idle' && isUndecided(message.stage)) {
			this.recording = { type: 'active', record: new MatchRecord(this.options.directory, this.game, message.seats.length, this.options.onError) };
		}
		const { record } = this;
		if (record == null) return;
		record.state(message);
		if (message.type !== 'snapshot' || stageWinners(message.stage) == null) return;
		this.recording = { type: 'idle' };
		void record.close();
	}

	public input(player: number, index: number, message: InputMessage): void {
		this.record?.input(player, index, message);
	}

	public hand(player: number, hand: Hand): void {
		this.record?.hand(player, hand);
	}

	public async close(): Promise<void> {
		const { record } = this;
		this.recording = { type: 'closed' };
		await record?.close();
	}
}

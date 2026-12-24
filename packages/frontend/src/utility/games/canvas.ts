/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type * as Misskey from 'misskey-js';
import type { GameTypes, Gauge, Hand, HandState, InputMessage, StateMessage } from 'misskey-games';

export interface GameTable {
	readonly awaiting: boolean;
	hand(): HandState;
}

export interface GameCanvas<Types extends GameTypes> {
	readonly failed: Promise<void>;
	prepare(): Promise<boolean>;
	open(options: { size: number; player: number | null; key: string | null; send: (message: InputMessage<Types>) => number | null; onClose: () => void }): GameTable;
	close(): void;
	receive(message: StateMessage<Types>, connection: string): void;
	receiveHand(connection: string, hand: Hand | null): void;
	receiveGauge(player: number, gauge: Gauge): void;
	loadAvatar(user: Pick<Misskey.entities.UserLite, 'id' | 'avatarUrl'>): Promise<void>;
	wakeSpeaker(): void;
}

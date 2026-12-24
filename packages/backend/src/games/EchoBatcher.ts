/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { ECHO_BYTES, encodeEchoes } from 'misskey-games';
import { bindThis } from '@/decorators.js';
import type { RelayLink } from './RelayLink.js';
import type { Room } from './Room.js';

const DATAGRAM_BYTES = 1024;
export const ECHO_DELAY = 1000 / 60;

export class EchoBatcher {
	public alias: number | null = null;
	private nextEcho = 0;
	private echoes: { player: number; time: number; arrived: number }[] = [];

	constructor(
		private readonly link: Pick<RelayLink, 'session'>,
		private readonly room: Pick<Room, 'size'>,
	) {}

	public add(player: number, time: number): void {
		if (this.alias == null) return;
		if (this.echoes.length === 0) setTimeout(this.flush, ECHO_DELAY);
		this.echoes.push({ player, time, arrived: performance.now() });
	}

	@bindThis
	private flush(): void {
		const now = performance.now();
		const echoes = this.echoes.splice(0).map(({ player, time, arrived }) => ({ player, time, held: now - arrived }));
		const share = Math.floor(DATAGRAM_BYTES / ECHO_BYTES / this.room.size);
		const kept = Array.from({ length: this.room.size }, (_, player) => echoes.filter(echo => echo.player === player).slice(-share)).flat();
		if (this.alias != null) this.link.session?.sendDatagram(this.alias, this.nextEcho++, encodeEchoes(kept));
	}
}

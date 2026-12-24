/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { encodeJson } from 'misskey-games';
import type { Group, StateMessage } from 'misskey-games';
import type { RelayLink } from './RelayLink.js';

export class StatePublisher {
	public alias: number | null = null;
	private group: Group | null = null;
	private nextGroup = Date.now();
	private tail: Promise<void> = Promise.resolve();

	constructor(private readonly link: Pick<RelayLink, 'session'>) {}

	public get sent(): Promise<void> {
		return this.tail;
	}

	public send(message: StateMessage): void {
		const payload = encodeJson(message);
		const task = message.type === 'snapshot' ? () => this.openGroup(payload) : () => this.group?.send(payload);
		this.tail = this.tail.then(task).catch(() => {});
	}

	private async openGroup(payload: Uint8Array): Promise<void> {
		const { session } = this.link;
		const previous = this.group;
		this.group = null;
		if (session == null || this.alias == null) return;
		const group = await session.openGroup(this.alias, this.nextGroup++);
		await group.send(payload);
		this.group = group;
		await previous?.end().catch(() => {});
	}
}

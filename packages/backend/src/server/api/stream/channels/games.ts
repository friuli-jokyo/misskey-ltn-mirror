/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable, Scope } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { FeedService, feedTimelines } from '@/core/FeedService.js';
import type { FeedTimeline } from '@/core/FeedService.js';
import { bindThis } from '@/decorators.js';
import type { JsonObject } from '@/misc/json-value.js';
import Channel, { type ChannelRequest } from '../channel.js';

@Injectable({ scope: Scope.TRANSIENT })
export class GamesChannel extends Channel {
	public readonly chName = 'games';
	public static shouldShare = false;
	public static requireCredential = true as const;
	public static kind = 'read:account';

	private timeline: FeedTimeline | null = null;
	private listId: string | null = null;
	private requested = 0;
	private delivered = 0;
	private rooms: string | null = null;

	constructor(
		@Inject(REQUEST)
		request: ChannelRequest,

		private feedService: FeedService,
	) {
		super(request);
	}

	@bindThis
	public init(params: JsonObject): boolean {
		if (params.timeline != null) {
			const timeline = feedTimelines.find(name => name === params.timeline);
			if (timeline == null) return false;
			this.timeline = timeline;
			this.listId = typeof params.listId === 'string' ? params.listId : null;
		}
		this.subscriber.on('gamesStream', this.sendRooms);
		void this.sendRooms();
		return true;
	}

	@bindThis
	private async sendRooms(): Promise<void> {
		const request = ++this.requested;
		const rooms = await this.feedService.rooms(this.user!.id, this.timeline, this.listId) ?? [];
		if (request < this.delivered) return;
		this.delivered = request;
		const serialized = JSON.stringify(rooms);
		if (serialized === this.rooms) return;
		this.rooms = serialized;
		this.send('rooms', rooms);
	}

	@bindThis
	public dispose() {
		this.subscriber.off('gamesStream', this.sendRooms);
	}
}

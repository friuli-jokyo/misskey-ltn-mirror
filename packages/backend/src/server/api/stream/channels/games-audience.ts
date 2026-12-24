/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable, Scope } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { bindThis } from '@/decorators.js';
import { GamesService } from '@/core/GamesService.js';
import type { JsonObject } from '@/misc/json-value.js';
import Channel, { type ChannelRequest } from '../channel.js';

@Injectable({ scope: Scope.TRANSIENT })
export class GamesAudienceChannel extends Channel {
	public readonly chName = 'gamesAudience';
	public static shouldShare = false;
	public static requireCredential = true as const;
	public static kind = 'read:account';
	private leave: (() => void) | null = null;

	constructor(
		@Inject(REQUEST)
		request: ChannelRequest,

		private gamesService: GamesService,
	) {
		super(request);
	}

	@bindThis
	public async init(params: JsonObject) {
		if (typeof params.roomId !== 'string') return;
		this.leave = this.gamesService.watch(this.user!.id, params.roomId);
	}

	@bindThis
	public dispose() {
		this.leave?.();
	}
}

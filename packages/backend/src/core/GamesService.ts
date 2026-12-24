/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { once } from 'node:events';
import http from 'node:http';
import { text } from 'node:stream/consumers';
import { Inject, Injectable } from '@nestjs/common';
import type { Config } from '@/config.js';
import { DI } from '@/di-symbols.js';
import { bindThis } from '@/decorators.js';
import type { ControlRequest, ControlResponse, ControlType, WatchRequest } from '@/games/control.js';

@Injectable()
export class GamesService {
	constructor(
		@Inject(DI.config)
		private config: Config,
	) {
	}

	private send<T extends ControlType>(message: ControlRequest<T> | WatchRequest): http.ClientRequest | null {
		const socketPath = this.config.games?.socket;
		if (socketPath == null) return null;
		return http.request({ socketPath, method: 'POST', path: '/' }).on('error', () => {}).end(JSON.stringify(message));
	}

	@bindThis
	public async request<T extends ControlType>(message: ControlRequest<T>): Promise<ControlResponse<T> | null> {
		const request = this.send(message);
		if (request == null) return null;
		try {
			const [response] = await once(request, 'response') as [http.IncomingMessage];
			const content = await text(response);
			return response.statusCode === 200 ? JSON.parse(content) as ControlResponse<T> : null;
		} catch {
			return null;
		}
	}

	@bindThis
	public watch(user: string, room: string): () => void {
		const request = this.send({ type: 'watch', user, room });
		request?.on('response', response => { response.on('error', () => {}).resume(); });
		return () => { request?.destroy(); };
	}
}

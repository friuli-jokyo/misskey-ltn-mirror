/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { chmodSync, renameSync, rmSync } from 'node:fs';
import http from 'node:http';
import { Admissions } from './Admissions.js';
import type { ControlHandlers, ControlRequest, ControlResponse, ControlType, WatchRequest } from './control.js';
import type { RelayHost } from './RelayHost.js';

const MAX_BODY = 1024;

export class ControlServer {
	private readonly turns = new Map<string, Promise<unknown>>();
	private readonly server = http.createServer((request, response) => { void this.serve(request, response); });
	private readonly handlers: ControlHandlers;

	constructor(
		private readonly host: RelayHost,
		private readonly onError: (error: unknown) => void,
	) {
		const admissions = new Admissions(host, onError);
		this.handlers = {
			create: request => admissions.create(request),
			join: request => admissions.join(request),
			leave: request => admissions.leave(request),
			arrive: request => admissions.arrive(request),
			republish: request => this.republish(request),
			invite: request => this.invite(request),
			list: () => ({ type: 'rooms', rooms: host.rooms.map(({ entry }) => entry) }),
		};
	}

	public async listen(path: string): Promise<void> {
		const own = `${path}.${process.pid}`;
		rmSync(own, { force: true });
		await new Promise<void>((resolve, reject) => {
			this.server.once('error', reject);
			this.server.listen(own, resolve);
		});
		chmodSync(own, 0o600);
		renameSync(own, path);
	}

	public async close(): Promise<void> {
		await new Promise<void>(resolve => {
			this.server.close(() => { resolve(); });
			this.server.closeAllConnections();
		});
	}

	public handle<T extends ControlType>(request: ControlRequest<T>): Promise<ControlResponse<T>> {
		if (request.type === 'arrive' || request.type === 'republish' || request.user == null) return this.answer(request);
		const run = () => this.answer(request);
		const turn = (this.turns.get(request.user) ?? Promise.resolve()).then(run, run);
		const release = () => { if (this.turns.get(request.user) === turn) this.turns.delete(request.user); };
		this.turns.set(request.user, turn);
		turn.then(release, release);
		return turn;
	}

	private async answer<T extends ControlType>(request: ControlRequest<T>): Promise<ControlResponse<T>> {
		return await this.handlers[request.type](request);
	}

	private invite({ user, room: id, invitee }: ControlRequest<'invite'>): ControlResponse<'invite'> {
		const room = this.host.get(id);
		const known = room?.knows(invitee);
		if (room?.invite(user, invitee) !== true) return { type: 'noSuchRoom' };
		return known ? { type: 'done' } : { type: 'invited', game: room.game.name };
	}

	private republish({ room: id }: ControlRequest<'republish'>): ControlResponse<'republish'> {
		const room = this.host.get(id);
		if (room == null) return { type: 'noSuchRoom' };
		room.sendSnapshot();
		return { type: 'done' };
	}

	private watch({ user, room }: WatchRequest, response: http.ServerResponse): void {
		const leave = this.host.get(room)?.addSpectator(user);
		response.writeHead(200);
		if (leave == null) {
			response.end();
			return;
		}
		response.once('close', leave);
		response.flushHeaders();
	}

	private async serve(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
		try {
			let body = '';
			for await (const chunk of request.setEncoding('utf8')) {
				body += chunk;
				if (body.length > MAX_BODY) throw new RangeError('body');
			}
			const message = JSON.parse(body) as ControlRequest | WatchRequest;
			if (message.type === 'watch') {
				this.watch(message, response);
				return;
			}
			const answer = JSON.stringify(await this.handle(message));
			response.writeHead(200, { 'content-type': 'application/json' }).end(answer);
		} catch (error) {
			this.onError(error);
			response.writeHead(400).end();
		}
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { bindThis } from '@/decorators.js';
import { CacheService } from '@/core/CacheService.js';
import { GamesService } from '@/core/GamesService.js';
import { RoleService } from '@/core/RoleService.js';
import { UserEntityService } from '@/core/entities/UserEntityService.js';
import { listRoom } from '@/games/listing.js';
import type { Listing, RoomEntry } from '@/games/listing.js';
import type { Packed } from '@/misc/json-schema.js';
import type { MiUser } from '@/models/User.js';

export type ListedRoom = Omit<Listing, 'users'> & { users: Packed<'UserLite'>[] };

type Rooms = { entries: RoomEntry[]; users: Map<string, Packed<'UserLite'>>; appearing: Set<string> };

@Injectable()
export class GamesListingService {
	private upcoming: Promise<Rooms | null> | null = null;

	constructor(
		private cacheService: CacheService,
		private gamesService: GamesService,
		private roleService: RoleService,
		private userEntityService: UserEntityService,
	) {
	}

	private load(): Promise<Rooms | null> {
		return this.upcoming ??= Promise.resolve().then(() => {
			this.upcoming = null;
			return this.fetch();
		});
	}

	private async fetch(): Promise<Rooms | null> {
		const response = await this.gamesService.request({ type: 'list' });
		if (response == null) return null;
		const users = await this.userEntityService.packMany([...new Set(response.rooms.flatMap(room => room.users))]);
		const policies = await Promise.all(users.map(({ id }) => this.roleService.getUserPolicies(id)));
		return { entries: response.rooms, users: new Map(users.map(user => [user.id, user])), appearing: new Set(users.flatMap(({ id }, index) => policies[index].canAppearInFeed ? [id] : [])) };
	}

	@bindThis
	public async rooms(viewer: MiUser['id'], people: Promise<Set<MiUser['id']> | 'everyone'> | null): Promise<ListedRoom[] | null> {
		const [rooms, population, { canPlayGames }, muting, blocking, blocked] = await Promise.all([
			this.load(),
			people,
			this.roleService.getUserPolicies(viewer),
			this.cacheService.userMutingsCache.fetch(viewer),
			this.cacheService.userBlockingCache.fetch(viewer),
			this.cacheService.userBlockedCache.fetch(viewer),
		]);
		if (rooms == null) return null;
		return rooms.entries.flatMap(entry => {
			const room = listRoom(entry, viewer);
			if (room == null || !(room.started || room.seated || !room.users.some(id => muting.has(id) || blocking.has(id) || blocked.has(id)))) return [];
			if (population != null && !room.users.some(id => (population === 'everyone' || population.has(id)) && (id === viewer || rooms.appearing.has(id)))) return [];
			return [{ ...room, joinable: room.joinable && canPlayGames, users: room.users.flatMap(id => rooms.users.get(id) ?? []) }];
		});
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import type { SelectQueryBuilder } from 'typeorm';
import { DI } from '@/di-symbols.js';
import { bindThis } from '@/decorators.js';
import { CacheService } from '@/core/CacheService.js';
import { GamesListingService } from '@/core/GamesListingService.js';
import type { ListedRoom } from '@/core/GamesListingService.js';
import { RoleService } from '@/core/RoleService.js';
import { UserListService } from '@/core/UserListService.js';
import type { ClipsRepository, FlashsRepository, PagesRepository, UserListsRepository } from '@/models/_.js';
import type { MiClip } from '@/models/Clip.js';
import type { MiFlash } from '@/models/Flash.js';
import type { MiPage } from '@/models/Page.js';
import type { MiUser } from '@/models/User.js';
import type { MiUserList } from '@/models/UserList.js';

export const feedTimelines = ['home', 'local', 'social', 'global', 'list'] as const;

export type FeedTimeline = typeof feedTimelines[number];

export type FeedPopulation = Set<MiUser['id']> | 'everyone';

export type FeedUpdate = { type: 'clip' | 'flash' | 'page'; id: string; title: string; name: string | null; updatedAt: Date; userId: MiUser['id'] };

@Injectable()
export class FeedService {
	constructor(
		@Inject(DI.clipsRepository)
		private clipsRepository: ClipsRepository,

		@Inject(DI.flashsRepository)
		private flashsRepository: FlashsRepository,

		@Inject(DI.pagesRepository)
		private pagesRepository: PagesRepository,

		@Inject(DI.userListsRepository)
		private userListsRepository: UserListsRepository,

		private cacheService: CacheService,
		private gamesListingService: GamesListingService,
		private roleService: RoleService,
		private userListService: UserListService,
	) {
	}

	@bindThis
	public async population(viewer: MiUser['id'], timeline: FeedTimeline, listId: MiUserList['id'] | null): Promise<FeedPopulation | 'ltlDisabled' | 'gtlDisabled' | 'noSuchList'> {
		switch (timeline) {
			case 'home': return new Set([viewer, ...Object.keys(await this.cacheService.userFollowingsCache.fetch(viewer))]);
			case 'local':
			case 'social': return (await this.roleService.getUserPolicies(viewer)).ltlAvailable ? 'everyone' : 'ltlDisabled';
			case 'global': return (await this.roleService.getUserPolicies(viewer)).gtlAvailable ? 'everyone' : 'gtlDisabled';
			case 'list': return listId != null && await this.userListsRepository.existsBy({ id: listId, userId: viewer }) ? await this.userListService.membersCache.fetch(listId) : 'noSuchList';
		}
	}

	@bindThis
	public async rooms(viewer: MiUser['id'], timeline: FeedTimeline | null, listId: MiUserList['id'] | null): Promise<ListedRoom[] | null> {
		const people = async (feed: FeedTimeline): Promise<FeedPopulation> => {
			const population = await this.population(viewer, feed, listId);
			return typeof population === 'string' && population !== 'everyone' ? new Set() : population;
		};
		return await this.gamesListingService.rooms(viewer, timeline != null ? people(timeline) : null);
	}

	@bindThis
	public async updates(viewer: MiUser['id'], population: FeedPopulation, limit: number, until: { updatedAt: Date; id: string } | null): Promise<FeedUpdate[]> {
		const excluded = (await Promise.all([
			this.cacheService.userMutingsCache.fetch(viewer),
			this.cacheService.userBlockingCache.fetch(viewer),
			this.cacheService.userBlockedCache.fetch(viewer),
		])).reduce((all, ids) => all.union(ids), new Set([viewer]));
		const appearing = new Set<MiUser['id']>();
		const updates: FeedUpdate[] = [];
		let cursor = until;
		do {
			const page = await this.latestUpdates(population, excluded, limit, cursor);
			await Promise.all([...new Set(page.map(update => update.userId)).difference(appearing)].map(async userId => {
				((await this.roleService.getUserPolicies(userId)).canAppearInFeed ? appearing : excluded).add(userId);
			}));
			updates.push(...page.filter(update => appearing.has(update.userId)));
			cursor = page.length === limit ? page[limit - 1] : null;
		} while (cursor != null && updates.length < limit);
		return updates.slice(0, limit);
	}

	private async latestUpdates(population: FeedPopulation, excluded: Set<MiUser['id']>, limit: number, until: { updatedAt: Date; id: string } | null): Promise<FeedUpdate[]> {
		const latest = (query: SelectQueryBuilder<MiClip> | SelectQueryBuilder<MiFlash> | SelectQueryBuilder<MiPage>, type: FeedUpdate['type'], title: string, name: string | null, updatedAt: string): Promise<FeedUpdate[]> => {
			query
				.innerJoin(`${type}.user`, 'user')
				.select(`'${type}'`, 'type')
				.addSelect(`${type}.id`, 'id')
				.addSelect(title, 'title')
				.addSelect(name ?? 'NULL', 'name')
				.addSelect(updatedAt, 'updatedAt')
				.addSelect(`${type}.userId`, 'userId')
				.andWhere(`${type}.isShownInFeed`)
				.andWhere(`${updatedAt} IS NOT NULL`)
				.andWhere(`${type}.userId != ALL(:excluded)`, { excluded: [...excluded] })
				.andWhere('NOT user.isSuspended');
			if (population !== 'everyone') query.andWhere(`${type}.userId = ANY(:population)`, { population: [...population] });
			if (until != null) query.andWhere(`(${updatedAt}, ${type}.id) < (:updatedAt, :id)`, { updatedAt: until.updatedAt, id: until.id });
			return query.orderBy(updatedAt, 'DESC').addOrderBy(`${type}.id`, 'DESC').limit(limit).getRawMany<FeedUpdate>();
		};

		const updates = await Promise.all([
			latest(this.clipsRepository.createQueryBuilder('clip').where('clip.isPublic'), 'clip', 'clip.name', null, 'clip.lastClippedAt'),
			latest(this.flashsRepository.createQueryBuilder('flash').where('flash.visibility = \'public\''), 'flash', 'flash.title', null, 'flash.updatedAt'),
			latest(this.pagesRepository.createQueryBuilder('page').where('page.visibility = \'public\''), 'page', 'page.title', 'page.name', 'page.updatedAt'),
		]);
		return updates.flat().sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id < b.id ? 1 : -1)).slice(0, limit);
	}
}

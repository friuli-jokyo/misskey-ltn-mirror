/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DI } from '@/di-symbols.js';
import { type Config, FulltextSearchProvider } from '@/config.js';
import { bindThis } from '@/decorators.js';
import { MiNote } from '@/models/Note.js';
import type { FollowingsRepository, MiMeta, NotesRepository } from '@/models/_.js';
import { MiUser } from '@/models/_.js';
import { sqlLikeEscape } from '@/misc/sql-like-escape.js';
import { isUserRelated } from '@/misc/is-user-related.js';
import { groupByPrefix } from '@/misc/partition.js';
import { CacheService } from '@/core/CacheService.js';
import { QueryService } from '@/core/QueryService.js';
import { IdService } from '@/core/IdService.js';
import { LoggerService } from '@/core/LoggerService.js';
import type { Index, Meilisearch } from 'meilisearch';

type K = string;
type V = string | number | boolean;
type Q =
	{ op: '=', k: K, v: V } |
	{ op: '!=', k: K, v: V } |
	{ op: '>', k: K, v: number } |
	{ op: '<', k: K, v: number } |
	{ op: '>=', k: K, v: number } |
	{ op: '<=', k: K, v: number } |
	{ op: 'is null', k: K } |
	{ op: 'is not null', k: K } |
	{ op: 'and', qs: Q[] } |
	{ op: 'or', qs: Q[] } |
	{ op: 'not', q: Q };

export type SearchOpts = {
	userId?: MiNote['userId'] | null;
	channelId?: MiNote['channelId'] | null;
	host?: string | null;
	rangeStartAt?: number | null;
	rangeEndAt?: number | null;
	onlyFollows?: boolean;
	onlyMentioned?: boolean;
	onlySpecified?: boolean;
	minRenoteCount?: number | null;
	maxRenoteCount?: number | null;
	minRepliesCount?: number | null;
	maxRepliesCount?: number | null;
	minReactionsCount?: number | null;
	maxReactionsCount?: number | null;
};

export type SearchPagination = {
	untilId?: MiNote['id'];
	sinceId?: MiNote['id'];
	limit: number;
};

function compileValue(value: V): string {
	if (typeof value === 'string') {
		return `'${value.replaceAll('\\', '\\\\').replaceAll('\'', '\\\'')}'`;
	} else if (typeof value === 'number') {
		return value.toString();
	} else if (typeof value === 'boolean') {
		return value.toString();
	}
	throw new Error('unrecognized value');
}

function compileQuery(q: Q): string {
	switch (q.op) {
		case '=': return `(${q.k} = ${compileValue(q.v)})`;
		case '!=': return `(${q.k} != ${compileValue(q.v)})`;
		case '>': return `(${q.k} > ${compileValue(q.v)})`;
		case '<': return `(${q.k} < ${compileValue(q.v)})`;
		case '>=': return `(${q.k} >= ${compileValue(q.v)})`;
		case '<=': return `(${q.k} <= ${compileValue(q.v)})`;
		case 'and': return q.qs.length === 0 ? '' : `(${ q.qs.map(_q => compileQuery(_q)).join(' AND ') })`;
		case 'or': return q.qs.length === 0 ? '' : `(${ q.qs.map(_q => compileQuery(_q)).join(' OR ') })`;
		case 'is null': return `(${q.k} IS NULL)`;
		case 'is not null': return `(${q.k} IS NOT NULL)`;
		case 'not': return `(NOT ${compileQuery(q.q)})`;
		default: throw new Error('unrecognized query operator');
	}
}

@Injectable()
export class SearchService {
	private readonly meilisearchIndexScope: 'local' | 'global' | string[] = 'local';
	private readonly meilisearchNoteIndex: Index | null = null;
	private readonly provider: FulltextSearchProvider;
	private pgroongaAvailabilityCache: boolean | null = null;

	constructor(
		@Inject(DI.config)
		private config: Config,

		@Inject(DI.db)
		private db: DataSource,

		@Inject(DI.meilisearch)
		private meilisearch: Meilisearch | null,

		@Inject(DI.notesRepository)
		private notesRepository: NotesRepository,

		@Inject(DI.followingsRepository)
		private followingsRepository: FollowingsRepository,

		private cacheService: CacheService,
		private queryService: QueryService,
		private idService: IdService,
		private loggerService: LoggerService,

		@Inject(DI.meta)
		private meta: MiMeta,
	) {
		const meilisearchConfig = config.meilisearch;

		if (meilisearch && meilisearchConfig) {
			this.meilisearchNoteIndex = meilisearch.index(`${meilisearchConfig.index}---notes`);
			this.meilisearchNoteIndex.updateSettings({
				searchableAttributes: [
					'text',
					'cw',
				],
				sortableAttributes: [
					'createdAt',
				],
				filterableAttributes: [
					'createdAt',
					'userId',
					'userHost',
					'channelId',
					'tags',
				],
				typoTolerance: {
					enabled: false,
				},
				pagination: {
					maxTotalHits: 10000,
				},
			});
		}

		if (config.meilisearch?.scope) {
			this.meilisearchIndexScope = config.meilisearch.scope;
		}

		this.provider = config.fulltextSearch?.provider ?? 'auto';
		this.loggerService.getLogger('SearchService').info(`-- Provider: ${this.provider}`);
	}

	@bindThis
	public async indexNote(note: MiNote): Promise<void> {
		if (!this.meilisearch) return;
		if (note.text == null && note.cw == null) return;
		if (!['home', 'public'].includes(note.visibility)) return;
		if (note.anonymouslySendToUserId || note.anonymousChannelUsername) return;

		switch (this.meilisearchIndexScope) {
			case 'global':
				break;

			case 'local':
				if (note.userHost == null) break;
				return;

			default: {
				if (note.userHost == null) break;
				if (this.meilisearchIndexScope.includes(note.userHost)) break;
				return;
			}
		}

		await this.meilisearchNoteIndex?.addDocuments([{
			id: note.id,
			createdAt: this.idService.parse(note.id).date.getTime(),
			userId: note.userId,
			userHost: note.userHost,
			channelId: note.channelId,
			cw: note.cw,
			text: note.text,
			tags: note.tags,
		}], {
			primaryKey: 'id',
		});
	}

	@bindThis
	public async unindexNote(note: MiNote): Promise<void> {
		if (!this.meilisearch) return;
		if (!['home', 'public'].includes(note.visibility)) return;

		await this.meilisearchNoteIndex?.deleteDocument(note.id);
	}

	@bindThis
	public async searchNote(
		q: string,
		me: MiUser | null,
		opts: SearchOpts,
		pagination: SearchPagination,
	): Promise<MiNote[]> {
		if ((opts.onlyFollows || opts.onlyMentioned || opts.onlySpecified) && me == null) {
			return [];
		}

		switch (this.provider) {
			case 'auto': {
				return this.searchNoteBySql(q, me, opts, pagination, await this.isPgroongaAvailable());
			}
			case 'sqlLike':
				return this.searchNoteBySql(q, me, opts, pagination, false);
			case 'sqlPgroonga': {
				return this.searchNoteBySql(q, me, opts, pagination, true);
			}
			case 'meilisearch': {
				if (this.hasDetailedSqlFilters(opts)) {
					return this.searchNoteBySql(q, me, opts, pagination, false);
				}

				if (opts.onlyFollows || opts.onlyMentioned || opts.onlySpecified) {
					return this.searchNoteBySql(q, me, opts, pagination, false);
				}

				return this.searchNoteByMeilisearch(q, me, opts, pagination);
			}
			default: {
				const _: never = this.provider;
				return [];
			}
		}
	}

	@bindThis
	private hasDetailedSqlFilters(opts: SearchOpts): boolean {
		return opts.minRenoteCount != null
			|| opts.maxRenoteCount != null
			|| opts.minRepliesCount != null
			|| opts.maxRepliesCount != null
			|| opts.minReactionsCount != null
			|| opts.maxReactionsCount != null;
	}

	@bindThis
	private async isPgroongaAvailable(): Promise<boolean> {
		if (this.pgroongaAvailabilityCache != null) {
			return this.pgroongaAvailabilityCache;
		}

		this.pgroongaAvailabilityCache = (await this.db.query('SELECT 0 FROM pg_extension WHERE extname = \'pgroonga\' LIMIT 1')).length > 0;
		return this.pgroongaAvailabilityCache;
	}

	@bindThis
	private async searchNoteBySql(
		q: string,
		me: MiUser | null,
		opts: SearchOpts,
		pagination: SearchPagination,
		usePgroonga: boolean,
	): Promise<MiNote[]> {
		const { query, floorKey, ceilingKey } = this.queryNoteBySql(q, me, opts, usePgroonga);
		this.queryService.makePaginationQuery(query, pagination.sinceId, pagination.untilId);
		const sequentialQuery = usePgroonga ? this.queryNoteBySql(q, me, opts, usePgroonga, true).query : undefined;
		if (sequentialQuery != null) this.queryService.makePaginationQuery(sequentialQuery, pagination.sinceId, pagination.untilId);

		return this.queryService.fetchPaginationQueryAcrossPartitions(query, pagination, pagination.limit, { floorKey, ceilingKey, stopAfterPartitionWithHits: true, sequentialQuery });
	}

	@bindThis
	private queryNoteBySql(
		q: string,
		me: MiUser | null,
		opts: SearchOpts,
		usePgroonga: boolean,
		sequential = false,
	) {
		const query = this.notesRepository.createQueryBuilder('note');
		let floorKey: string | undefined;
		let ceilingKey: string | undefined;

		if (opts.userId) {
			query.andWhere('note.userId = :userId', { userId: opts.userId });
		} else if (opts.channelId) {
			query.andWhere('note.channelId = :channelId', { channelId: opts.channelId });
			if (/^[0-9a-z]{2}/.test(opts.channelId)) floorKey = opts.channelId;
		}

		query
			.innerJoinAndSelect('note.user', 'user');

		if (usePgroonga) {
			query.andWhere(sequential ? '(concat_ws_unsafe_immutable(\' \', note.cw, note.text) &@~ :q) IS TRUE' : 'concat_ws_unsafe_immutable(\' \', note.cw, note.text) &@~ :q', { q });
		} else {
			query.andWhere('LOWER(concat_ws_unsafe_immutable(\' \', note.cw, note.text)) LIKE :q', { q: `%${ sqlLikeEscape(q.toLowerCase()) }%` });
		}

		query
			.andWhere('note.anonymouslySendToUserId IS NULL')
			.andWhere('note.anonymousChannelUsername IS NULL');

		if (opts.host) {
			if (opts.host === '.') {
				query.andWhere('note.userHost IS NULL');
			} else {
				query.andWhere('note.userHost = :host', { host: opts.host });
			}
		}

		if (opts.rangeStartAt != null) {
			const date = this.idService.gen(opts.rangeStartAt - 1, true);
			query.andWhere('note.id > :rangeStartAt', { rangeStartAt: date });
			if (floorKey == null || date > floorKey) floorKey = date;
		}

		if (opts.rangeEndAt != null) {
			const date = this.idService.gen(opts.rangeEndAt + 1, true);
			query.andWhere('note.id < :rangeEndAt', { rangeEndAt: date });
			ceilingKey = date;
		}

		if (opts.onlyFollows) {
			if (!me) {
				query.andWhere('1 = 0');
			} else {
				const followingQuery = this.followingsRepository.createQueryBuilder('following')
					.select('following.followeeId')
					.where('following.followerId = :followerId', { followerId: me.id });

				query.andWhere(`note.userId IN (${followingQuery.getQuery()})`);
				query.setParameters(followingQuery.getParameters());
			}
		}

		if (opts.onlyMentioned) {
			if (!me) {
				query.andWhere('1 = 0');
			} else {
				query.andWhere(':mentionedUserId = ANY(note.mentions)', { mentionedUserId: me.id });
			}
		}

		if (opts.onlySpecified) {
			if (!me) {
				query.andWhere('1 = 0');
			} else {
				query.andWhere(':visibleUserId = ANY(note.visibleUserIds)', { visibleUserId: me.id });
			}
		}

		if (opts.minRenoteCount != null) {
			query.andWhere('note.renoteCount >= :minRenoteCount', { minRenoteCount: opts.minRenoteCount });
		}

		if (opts.maxRenoteCount != null) {
			query.andWhere('note.renoteCount <= :maxRenoteCount', { maxRenoteCount: opts.maxRenoteCount });
		}

		if (opts.minRepliesCount != null) {
			query.andWhere('note.repliesCount >= :minRepliesCount', { minRepliesCount: opts.minRepliesCount });
		}

		if (opts.maxRepliesCount != null) {
			query.andWhere('note.repliesCount <= :maxRepliesCount', { maxRepliesCount: opts.maxRepliesCount });
		}

		if (opts.minReactionsCount != null) {
			query.andWhere('COALESCE((SELECT SUM(value::INTEGER) FROM LATERAL jsonb_each(note.reactions)), 0) >= :minReactionsCount', { minReactionsCount: opts.minReactionsCount });
		}

		if (opts.maxReactionsCount != null) {
			query.andWhere('COALESCE((SELECT SUM(value::INTEGER) FROM LATERAL jsonb_each(note.reactions)), 0) <= :maxReactionsCount', { maxReactionsCount: opts.maxReactionsCount });
		}

		this.queryService.generateVisibilityQuery(query, me);
		if (me == null) this.queryService.generateUgcVisibilityQueryForVisitor(query);
		this.queryService.generateBaseNoteFilteringQuery(query, me);

		return { query, floorKey, ceilingKey };
	}

	@bindThis
	private async searchNoteByMeilisearch(
		q: string,
		me: MiUser | null,
		opts: SearchOpts,
		pagination: SearchPagination,
	): Promise<MiNote[]> {
		if (!this.meilisearch || !this.meilisearchNoteIndex) {
			throw new Error('Meilisearch is not available');
		}

		const filter: Q = {
			op: 'and',
			qs: [],
		};
		if (pagination.untilId) filter.qs.push({
			op: '<',
			k: 'createdAt',
			v: this.idService.parse(pagination.untilId).date.getTime(),
		});
		if (opts.rangeEndAt) filter.qs.push({
			op: '<=',
			k: 'createdAt',
			v: opts.rangeEndAt,
		});
		if (pagination.sinceId) filter.qs.push({
			op: '>',
			k: 'createdAt',
			v: this.idService.parse(pagination.sinceId).date.getTime(),
		});
		if (opts.rangeStartAt) filter.qs.push({
			op: '>=',
			k: 'createdAt',
			v: opts.rangeStartAt,
		});
		if (opts.userId) filter.qs.push({ op: '=', k: 'userId', v: opts.userId });
		if (opts.channelId) filter.qs.push({ op: '=', k: 'channelId', v: opts.channelId });
		if (opts.host) {
			if (opts.host === '.') {
				filter.qs.push({ op: 'is null', k: 'userHost' });
			} else {
				filter.qs.push({ op: '=', k: 'userHost', v: opts.host });
			}
		}
		if (me == null) {
			if (this.meta.ugcVisibilityForVisitor === 'none') return [];
			if (this.meta.ugcVisibilityForVisitor === 'local') filter.qs.push({ op: 'is null', k: 'userHost' });
		}

		const res = await this.meilisearchNoteIndex.search(q, {
			sort: ['createdAt:desc'],
			matchingStrategy: 'all',
			attributesToRetrieve: ['id', 'createdAt'],
			filter: compileQuery(filter),
			limit: pagination.limit,
		});
		if (res.hits.length === 0) {
			return [];
		}

		const [
			userIdsWhoMeMuting,
			userIdsWhoBlockingMe,
		] = me
			? await Promise.all([
				this.cacheService.userMutingsCache.fetch(me.id),
				this.cacheService.userBlockedCache.fetch(me.id),
			])
			: [new Set<string>(), new Set<string>()];

		const fetchedNotes: MiNote[] = [];
		for (const group of groupByPrefix(res.hits.map(x => x.id)).values()) {
			const query = this.notesRepository.createQueryBuilder('note')
				.innerJoinAndSelect('note.user', 'user');

			query.where('note.id IN (:...noteIds)', { noteIds: group });

			this.queryService.generateBlockedHostQueryForNote(query);
			this.queryService.generateSuspendedUserQueryForNote(query);

			fetchedNotes.push(...await query.getMany());
		}
		await this.queryService.attachReplyAndRenote(fetchedNotes);

		const notes = fetchedNotes.filter(note => {
			if (me && isUserRelated(note, userIdsWhoBlockingMe)) return false;
			if (me && isUserRelated(note, userIdsWhoMeMuting)) return false;
			return true;
		});

		return notes.sort((a, b) => a.id > b.id ? -1 : 1);
	}
}

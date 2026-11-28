/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

process.env.NODE_ENV = 'test';

import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { In } from 'typeorm';
import { GlobalModule } from '@/GlobalModule.js';
import { CoreModule } from '@/core/CoreModule.js';
import { IdService } from '@/core/IdService.js';
import { QueryService } from '@/core/QueryService.js';
import { SearchService } from '@/core/SearchService.js';
import { NoteEntityService } from '@/core/entities/NoteEntityService.js';
import { UserEntityService } from '@/core/entities/UserEntityService.js';
import { DI } from '@/di-symbols.js';
import { nextPrefix, prefixOf } from '@/misc/partition.js';
import { secureRndstr } from '@/misc/secure-rndstr.js';
import { GetterService } from '@/server/api/GetterService.js';
import UsersGetFrequentlyRepliedUsers from '@/server/api/endpoints/users/get-frequently-replied-users.js';
import type { MiMeta, MiNote, MiUser, NotesRepository, UserNotePiningsRepository, UserProfilesRepository, UsersRepository } from '@/models/_.js';
import type { MiLocalUser } from '@/models/User.js';
import type { TestingModule } from '@nestjs/testing';
import type { DataSource, EntitySubscriberInterface } from 'typeorm';

const day = 1000 * 60 * 60 * 24;

describe('Fetching notes by id', () => {
	let app: TestingModule;
	let db: DataSource;
	let meta: MiMeta;
	let idService: IdService;
	let queryService: QueryService;
	let searchService: SearchService;
	let noteEntityService: NoteEntityService;
	let userEntityService: UserEntityService;
	let usersRepository: UsersRepository;
	let userProfilesRepository: UserProfilesRepository;
	let notesRepository: NotesRepository;
	let userNotePiningsRepository: UserNotePiningsRepository;
	let usersGetFrequentlyRepliedUsers: UsersGetFrequentlyRepliedUsers;

	async function createUser(): Promise<MiUser> {
		const id = idService.gen();
		const username = secureRndstr(16);
		await usersRepository.insert({ id, username, usernameLower: username.toLowerCase() });
		await userProfilesRepository.insert({ userId: id });
		return await usersRepository.findOneByOrFail({ id });
	}

	async function createNote(user: MiUser, data: Partial<MiNote> = {}, time?: number): Promise<MiNote> {
		const id = idService.gen(time);
		await notesRepository.insert({ id, text: `note_${id}`, userId: user.id, userHost: user.host, visibility: 'public', ...data });
		return await notesRepository.findOneByOrFail({ id });
	}

	async function fetchedNoteIds<T>(run: () => Promise<T>): Promise<{ result: T; fetched: string[][] }> {
		const fetched: string[][] = [];
		const subscriber: EntitySubscriberInterface = {
			beforeQuery: event => {
				if (/FROM "note" "MiNote" WHERE \(\("MiNote"\."id" IN \(/.test(event.query) && Array.isArray(event.parameters)) fetched.push(event.parameters.filter((parameter): parameter is string => typeof parameter === 'string'));
			},
		};
		db.subscribers.push(subscriber);
		try {
			return { result: await run(), fetched };
		} finally {
			db.subscribers.splice(db.subscribers.indexOf(subscriber), 1);
		}
	}

	function prefixesPerStatement(fetched: string[][]): number[] {
		return fetched.map(ids => new Set(ids.map(id => prefixOf(id))).size);
	}

	async function statementsFor<T>(ugcVisibilityForVisitor: MiMeta['ugcVisibilityForVisitor'], run: () => Promise<T>): Promise<{ result: T; statements: string[] }> {
		const previous = meta.ugcVisibilityForVisitor;
		const statements: string[] = [];
		const subscriber: EntitySubscriberInterface = {
			beforeQuery: event => {
				statements.push(event.query);
			},
		};
		meta.ugcVisibilityForVisitor = ugcVisibilityForVisitor;
		db.subscribers.push(subscriber);
		try {
			return { result: await run(), statements };
		} finally {
			db.subscribers.splice(db.subscribers.indexOf(subscriber), 1);
			meta.ugcVisibilityForVisitor = previous;
		}
	}

	beforeAll(async () => {
		app = await Test.createTestingModule({
			imports: [GlobalModule, CoreModule],
			providers: [
				GetterService,
				{ provide: 'ep:users/get-frequently-replied-users', useClass: UsersGetFrequentlyRepliedUsers },
			],
		}).compile();
		await app.init();
		app.enableShutdownHooks();

		db = app.get(DI.db);
		meta = app.get(DI.meta);
		idService = app.get(IdService);
		queryService = app.get(QueryService);
		searchService = app.get(SearchService);
		noteEntityService = app.get(NoteEntityService);
		userEntityService = app.get(UserEntityService);
		usersRepository = app.get(DI.usersRepository);
		userProfilesRepository = app.get(DI.userProfilesRepository);
		notesRepository = app.get(DI.notesRepository);
		userNotePiningsRepository = app.get(DI.userNotePiningsRepository);
		usersGetFrequentlyRepliedUsers = app.get('ep:users/get-frequently-replied-users');
	});

	afterAll(async () => {
		await app.close();
	});

	test('NoteEntityService.packMany fetches the replies and renotes it lacks one partition at a time', async () => {
		const author = await createUser();
		const replied = await createNote(author, {}, Date.now() - 200 * day);
		const renoted = await createNote(author, {}, Date.now() - 100 * day);
		const reply = await createNote(author, { replyId: replied.id, threadId: replied.id });
		const renote = await createNote(author, { renoteId: renoted.id, text: null });
		expect(prefixOf(replied.id)).not.toBe(prefixOf(renoted.id));
		const notes = await notesRepository.findBy({ id: In([reply.id, renote.id]) });

		const { result: packed, fetched } = await fetchedNoteIds(async () => await noteEntityService.packMany(notes, null, { detail: true }));

		expect(fetched.flat().sort()).toEqual([replied.id, renoted.id].sort());
		expect(prefixesPerStatement(fetched)).toEqual(fetched.map(() => 1));
		expect(packed.find(note => note.id === reply.id)?.reply?.id).toBe(replied.id);
		expect(packed.find(note => note.id === renote.id)?.renote?.id).toBe(renoted.id);
	});

	test('UserEntityService fetches the pinned notes one partition at a time', async () => {
		const me = await createUser();
		const users = [await createUser(), await createUser()];
		const pinned: Record<string, string[]> = {};
		for (const [i, user] of users.entries()) {
			const notes = [await createNote(user, {}, Date.now() - (300 - i) * day), await createNote(user, {}, Date.now() - (100 - i) * day)];
			expect(prefixOf(notes[0].id)).not.toBe(prefixOf(notes[1].id));
			for (const note of notes) await userNotePiningsRepository.insert({ id: idService.gen(), userId: user.id, noteId: note.id });
			pinned[user.id] = notes.map(note => note.id);
		}

		const one = await fetchedNoteIds(async () => await userEntityService.pack(users[0], me, { schema: 'UserDetailed' }));
		const many = await fetchedNoteIds(async () => await userEntityService.packMany(users, me, { schema: 'UserDetailed' }));

		expect([...new Set(one.fetched.flat())].sort()).toEqual([...pinned[users[0].id]].sort());
		expect(prefixesPerStatement(one.fetched)).toEqual(one.fetched.map(() => 1));
		expect(one.result.pinnedNoteIds.toSorted()).toEqual([...pinned[users[0].id]].sort());
		expect([...new Set(many.fetched.flat())].sort()).toEqual(users.flatMap(user => pinned[user.id]).sort());
		expect(prefixesPerStatement(many.fetched)).toEqual(many.fetched.map(() => 1));
		expect(many.result.map(user => user.pinnedNoteIds.toSorted())).toEqual(users.map(user => [...pinned[user.id]].sort()));
	});

	describe('QueryService.fetchPaginationQueryAcrossPartitions with a sequential query', () => {
		async function authorWithNote() {
			const author = await createUser();
			const note = await createNote(author);
			const queryOf = (...conditions: string[]) => {
				const query = notesRepository.createQueryBuilder('note').where('note.userId = :userId', { userId: author.id }).orderBy('note.id', 'DESC');
				for (const condition of conditions) query.andWhere(condition);
				return query;
			};
			return { note, queryOf };
		}

		async function runningStatements(marker: string): Promise<number> {
			const [{ count }]: { count: string }[] = await db.query('SELECT count(*) FROM pg_stat_activity WHERE state = \'active\' AND pid <> pg_backend_pid() AND query LIKE $1', [`%${marker}%`]);
			return Number(count);
		}

		test('returns the sequential result without waiting for a slower index query', async () => {
			const { note, queryOf } = await authorWithNote();
			const started = Date.now();

			const found = await queryService.fetchPaginationQueryAcrossPartitions(queryOf('(SELECT 1 FROM pg_sleep(1.5)) = 1'), {}, 10, { floorKey: note.id, sequentialQuery: queryOf() });

			expect(found.map(row => row.id)).toEqual([note.id]);
			expect(Date.now() - started).toBeLessThan(1000);
		});

		test('runs the sequential query with jit off and does not leave that on the connection', async () => {
			const { note, queryOf } = await authorWithNote();

			const found = await queryService.fetchPaginationQueryAcrossPartitions(queryOf('(SELECT 1 FROM pg_sleep(1.5)) = 1'), {}, 10, { floorKey: note.id, sequentialQuery: queryOf('current_setting(\'jit\') = \'off\'') });

			expect(found.map(row => row.id)).toEqual([note.id]);
			const settings: { jit: string }[] = await Promise.all(Array.from({ length: 5 }, () => db.query('SHOW jit').then(([row]) => row)));
			expect(settings.map(row => row.jit)).not.toContain('off');
		});

		test('cancels the sequential query when the index query finishes first', async () => {
			const { note, queryOf } = await authorWithNote();
			const started = Date.now();

			const found = await queryService.fetchPaginationQueryAcrossPartitions(queryOf(), {}, 10, { floorKey: note.id, sequentialQuery: queryOf('(SELECT 1 FROM pg_sleep(29.5)) = 1') });

			expect(found.map(row => row.id)).toEqual([note.id]);
			expect(Date.now() - started).toBeLessThan(5000);
			await expect.poll(() => runningStatements('pg_sleep(29.5)'), { timeout: 5000 }).toBe(0);
		});

		test('does not roll back while a cancel is on its way', async () => {
			const { note, queryOf } = await authorWithNote();
			const query = db.query.bind(db);
			let cancelsOnTheirWay = 0;
			const spy = vi.spyOn(db, 'query').mockImplementation(async (...args: Parameters<DataSource['query']>) => {
				if (!args[0].includes('pg_cancel_backend')) return await query(...args);
				cancelsOnTheirWay++;
				await new Promise(resolve => setTimeout(resolve, 200));
				cancelsOnTheirWay--;
				return [];
			});
			const cancelsAtRollback: number[] = [];
			const sequentialRunners = new WeakSet<object>();
			const subscriber: EntitySubscriberInterface = {
				beforeQuery: event => {
					if (event.query.includes('pg_sleep(0.1)')) sequentialRunners.add(event.queryRunner);
				},
				beforeTransactionRollback: event => {
					if (sequentialRunners.has(event.queryRunner)) cancelsAtRollback.push(cancelsOnTheirWay);
				},
			};
			db.subscribers.push(subscriber);
			try {
				await queryService.fetchPaginationQueryAcrossPartitions(queryOf('(SELECT 1 FROM pg_sleep(0.03)) = 1'), { sinceId: prefixOf(note.id), untilId: nextPrefix(prefixOf(note.id)) ?? undefined }, 10, { sequentialQuery: queryOf('(SELECT 1 FROM pg_sleep(0.1)) = 1') });
				await expect.poll(() => cancelsAtRollback.length, { timeout: 3000 }).toBe(1);
			} finally {
				db.subscribers.splice(db.subscribers.indexOf(subscriber), 1);
				spy.mockRestore();
			}

			expect(cancelsAtRollback).toEqual([0]);
		});

		test('uses the index result when the sequential query fails', async () => {
			const { note, queryOf } = await authorWithNote();

			const found = await queryService.fetchPaginationQueryAcrossPartitions(queryOf('(SELECT 1 FROM pg_sleep(0.2)) = 1'), {}, 10, { floorKey: note.id, sequentialQuery: queryOf('no_such_function() = 1') });

			expect(found.map(row => row.id)).toEqual([note.id]);
		});

		test('rejects with the index error when both queries fail', async () => {
			const { note, queryOf } = await authorWithNote();

			await expect(queryService.fetchPaginationQueryAcrossPartitions(queryOf('no_such_index_function() = 1'), {}, 10, { floorKey: note.id, sequentialQuery: queryOf('no_such_sequential_function() = 1') })).rejects.toThrow('no_such_index_function');
		});
	});

	test('UserEntityService.packMany reads only what UserLite needs when no schema is given', async () => {
		const me = await createUser();
		const users = [await createUser(), await createUser()];
		const detailedReads = (statements: string[]) => statements.filter(statement => /FROM "(user_profile|user_memo|user_note_pining|following)"/.test(statement));

		const none = await statementsFor('all', () => userEntityService.packMany(users, me));
		const lite = await statementsFor('all', () => userEntityService.packMany(users, me, { schema: 'UserLite' }));
		const detailed = await statementsFor('all', () => userEntityService.packMany(users, me, { schema: 'UserDetailed' }));

		expect(detailedReads(none.statements)).toEqual([]);
		expect(detailedReads(lite.statements)).toEqual([]);
		expect(detailedReads(detailed.statements)).not.toEqual([]);
		expect(none.result).toEqual(lite.result);
	});

	test('users/get-frequently-replied-users looks up the notes replied to at most 100 in a statement', async () => {
		const me = await createUser();
		const authors = [await createUser(), await createUser(), await createUser()];
		const replied: MiNote[] = [];
		for (const [author, count] of [[authors[0], 100], [authors[1], 30], [authors[2], 20]] as const) {
			for (let i = 0; i < count; i++) replied.push(await createNote(author));
		}
		for (const note of [...replied, replied[0], replied[100]]) {
			await createNote(me, { replyId: note.id, threadId: note.id });
		}
		const repliedIds = new Set(replied.map(note => note.id));
		const lookups: string[][] = [];
		const subscriber: EntitySubscriberInterface = {
			beforeQuery: event => {
				if (/ FROM "note" "note" WHERE "note"\."id" IN \(/.test(event.query) && Array.isArray(event.parameters)) lookups.push(event.parameters.filter((parameter): parameter is string => typeof parameter === 'string' && repliedIds.has(parameter)));
			},
		};

		db.subscribers.push(subscriber);
		const result: { user: { id: string }; weight: number }[] = await usersGetFrequentlyRepliedUsers.exec({ userId: me.id }, me as MiLocalUser, null).finally(() => {
			db.subscribers.splice(db.subscribers.indexOf(subscriber), 1);
		});

		expect(result.map(({ user, weight }) => [user.id, weight])).toEqual([[authors[0].id, 1], [authors[1].id, 0.3], [authors[2].id, 0.2]]);
		expect(lookups.map(ids => ids.length)).toEqual([100, 50]);
		expect(lookups.flat().sort()).toEqual([...repliedIds].sort());
	});

	test('QueryService.fetchPaginationQueryAcrossPartitions does not read the partition whose lower bound is the untilId', async () => {
		const author = await createUser();
		const time = Date.now() - 100 * day;
		const older = await createNote(author, {}, time);
		const newer = await createNote(author, {}, time + 1000);
		const prefix = prefixOf(older.id);
		expect(prefixOf(newer.id)).toBe(prefix);
		const walk = (untilId: string) => {
			const query = notesRepository.createQueryBuilder('note').where('note.userId = :userId', { userId: author.id });
			queryService.makePaginationQuery(query, prefix, untilId);
			return queryService.fetchPaginationQueryAcrossPartitions(query, { sinceId: prefix, untilId }, 10);
		};
		const noteStatements = (statements: string[]) => statements.filter(statement => statement.includes('FROM "note" "note"'));

		const boundary = await statementsFor('all', () => walk(nextPrefix(prefix) ?? prefix));
		const cursor = await statementsFor('all', () => walk(newer.id));

		expect(boundary.result.map(found => found.id)).toEqual([newer.id, older.id]);
		expect(noteStatements(boundary.statements)).toHaveLength(1);
		expect(cursor.result.map(found => found.id)).toEqual([older.id]);
		expect(noteStatements(cursor.statements)).toHaveLength(1);
	});

	describe('for a visitor of a server that shows nothing to visitors', () => {
		test('QueryService.fetchPaginationQueryAcrossPartitions returns nothing without walking the partitions', async () => {
			const author = await createUser();
			const note = await createNote(author);
			const walk = () => {
				const query = notesRepository.createQueryBuilder('note').where('note.userId = :userId', { userId: author.id });
				queryService.generateVisibilityQuery(query, null);
				queryService.generateUgcVisibilityQueryForVisitor(query);
				return queryService.fetchPaginationQueryAcrossPartitions(query, {}, 10);
			};

			const all = await statementsFor('all', walk);
			const none = await statementsFor('none', walk);

			expect(all.result.map(found => found.id)).toEqual([note.id]);
			expect(all.statements.length).toBeGreaterThan(1);
			expect(none.result).toEqual([]);
			expect(none.statements).toEqual([]);
		});

		test('QueryService.fetchNotesByRelation returns nothing without reading the relations or the notes', async () => {
			const author = await createUser();
			const note = await createNote(author);
			const reply = await createNote(author, { replyId: note.id, threadId: note.id });
			await db.query('INSERT INTO "note_relation" ("childId", "parentId", "kind") VALUES ($1, $2, 0)', [reply.id, note.id]);
			const fetch = () => queryService.fetchNotesByRelation(note.id, [0], { limit: 10 }, null);

			const all = await statementsFor('all', fetch);
			const none = await statementsFor('none', fetch);

			expect(all.result.map(found => found.id)).toEqual([reply.id]);
			expect(all.statements.length).toBeGreaterThan(1);
			expect(none.result).toEqual([]);
			expect(none.statements).toEqual([]);
		});

		test('SearchService.searchNote returns nothing without reading the notes', async () => {
			const { result, statements } = await statementsFor('none', () => searchService.searchNote('note', null, {}, { limit: 10 }));

			expect(result).toEqual([]);
			expect(statements.filter(statement => statement.includes('"note"'))).toEqual([]);
		});
	});
});

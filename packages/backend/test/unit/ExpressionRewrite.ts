/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

process.env.NODE_ENV = 'test';

import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { GlobalModule } from '@/GlobalModule.js';
import { CoreModule } from '@/core/CoreModule.js';
import { DI } from '@/di-symbols.js';
import { PartitionMigrationProcessorService } from '@/queue/processors/PartitionMigrationProcessorService.js';
import { QueueLoggerService } from '@/queue/QueueLoggerService.js';
import { insertEmojiExpression } from '@/misc/expression.js';

type Phase = (job: unknown, deadline: number) => Promise<boolean>;

describe('expression rewrite phases', () => {
	let db: DataSource;
	let processor: PartitionMigrationProcessorService;

	beforeAll(async () => {
		const app = await Test.createTestingModule({
			imports: [GlobalModule, CoreModule],
			providers: [
				PartitionMigrationProcessorService,
				{
					provide: QueueLoggerService,
					useFactory: () => ({
						logger: {
							createSubLogger: () => ({ info: vi.fn(), warn: vi.fn(), succ: vi.fn(), error: vi.fn() }),
						},
					}),
				},
			],
		}).compile();
		db = app.get<DataSource>(DI.db);
		processor = app.get(PartitionMigrationProcessorService);
	});

	afterEach(async () => {
		for (const table of ['partition_migration_state', 'note_reaction', 'note', 'channel', 'chat_message', 'emoji', 'expression', 'user_profile', 'user']) {
			await db.query(`DELETE FROM "${table}"`);
		}
	});

	async function run(name: string): Promise<void> {
		const phase = (processor as unknown as Record<string, Phase>)[name];
		expect(await phase({}, Date.now() + 60_000)).toBe(true);
	}

	async function seed() {
		await db.query(`INSERT INTO "user" ("id", "username", "usernameLower") VALUES ('0u1', 'a', 'a')`);
		await db.query(`INSERT INTO "user" ("id", "username", "usernameLower", "host", "emojis") VALUES ('0u2', 'b', 'b', 'remote.example', '{bar}')`);
		await insertEmojiExpression(db, { id: 'l1', name: 'foo', host: null, originalUrl: 'u' }, true);
		await insertEmojiExpression(db, { id: 'r1', name: 'bar', host: 'remote.example', originalUrl: 'u' });
		await insertEmojiExpression(db, { id: 'r2', name: 'bar', host: 'remote.example', originalUrl: '0u2' });
	}

	test('ノートの名前から対応表を作り、リアクションの鍵を絵文字 id で指す形にする', async () => {
		await seed();
		await db.query(`INSERT INTO "note" ("id", "userId", "visibility", "emojis", "reactions", "reactionAndUserPairCache") VALUES ('0n1', '0u1', 'public', '{foo,missing}', '{":foo:": 2, ":bar@remote.example:": 1, ":_l1:": 1}', '{0u1/:foo:}')`);
		await db.query(`INSERT INTO "note" ("id", "userId", "userHost", "visibility", "emojis") VALUES ('0n2', '0u2', 'remote.example', 'public', '{bar}')`);
		await db.query(`INSERT INTO "note_reaction" ("id", "noteId", "userId", "reaction") VALUES ('0nr1', '0n1', '0u1', ':foo:'), ('0nr2', '0n1', '0u2', ':bar@remote.example:')`);

		await run('runExpressionNoteEmojiIds');
		await run('runExpressionNoteReactionKeys');
		await run('runExpressionReactionRows');
		await run('runExpressionUserEmojiIds');

		const notes = await db.query('SELECT "id", "emojiIds", "reactions", "reactionAndUserPairCache" FROM "note" ORDER BY "id"');
		expect(notes).toEqual([
			{ id: '0n1', emojiIds: { foo: 'l1' }, reactions: { ':_l1:': 3, ':_r2@remote.example:': 1 }, reactionAndUserPairCache: ['0u1/:_l1:'] },
			{ id: '0n2', emojiIds: { bar: 'r2' }, reactions: {}, reactionAndUserPairCache: [] },
		]);
		expect(await db.query('SELECT "id", "reaction" FROM "note_reaction" ORDER BY "id"')).toEqual([
			{ id: '0nr1', reaction: ':_l1:' },
			{ id: '0nr2', reaction: ':_r2@remote.example:' },
		]);
		expect((await db.query(`SELECT "emojiIds" FROM "user" WHERE "id" = '0u2'`))[0].emojiIds).toEqual({ bar: 'r2' });
	});

	async function setState(name: string, state: Record<string, unknown>): Promise<void> {
		await db.query('INSERT INTO "partition_migration_state" ("name", "state") VALUES ($1, $2)', [name, state]);
	}

	test('ノートとリアクションはパーティションごとに、最初から上限のない最後のパーティションまで書き換える', async () => {
		await seed();
		for (const name of ['expressionNoteEmojiIds', 'expressionNoteReactionKeys', 'expressionReactionRows']) {
			await setState(name, { watermark: 'zzzzzzzzzzzzzzzz', batchSize: 1 });
		}
		for (const id of ['00n1', 'a5n1', 'a5n2', 'zzn1']) {
			await db.query(`INSERT INTO "note" ("id", "userId", "visibility", "emojis", "reactions") VALUES ($1, '0u1', 'public', '{foo}', '{":foo:": 1}')`, [id]);
		}
		await db.query(`INSERT INTO "note_reaction" ("id", "noteId", "userId", "reaction") VALUES ('00r1', 'zzn1', '0u1', ':foo:'), ('a5r1', 'a5n2', '0u1', ':foo:'), ('zzr1', '00n1', '0u1', ':foo:')`);

		await run('runExpressionNoteEmojiIds');
		await run('runExpressionNoteReactionKeys');
		await run('runExpressionReactionRows');

		expect(await db.query('SELECT "id", "emojiIds", "reactions" FROM "note" ORDER BY "id"')).toEqual(['00n1', 'a5n1', 'a5n2', 'zzn1'].map(id => ({ id, emojiIds: { foo: 'l1' }, reactions: { ':_l1:': 1 } })));
		expect(await db.query('SELECT "id", "reaction" FROM "note_reaction" ORDER BY "id"')).toEqual(['00r1', 'a5r1', 'zzr1'].map(id => ({ id, reaction: ':_l1:' })));
	});

	test('以前の版が残した進み具合からは、ノートはカーソルの続きから、リアクションは最初からやり直す', async () => {
		await seed();
		await setState('expressionNoteEmojiIds', { watermark: 'zzzzzzzzzzzzzzzz', cursor: '0n1', batchSize: 100 });
		await setState('expressionReactionRows', { watermark: 'zzzzzzzzzzzzzzzz', cursor: '0nr2', batchSize: 100 });
		for (const id of ['0n1', '0n2', 'a0n1']) {
			await db.query(`INSERT INTO "note" ("id", "userId", "visibility", "emojis") VALUES ($1, '0u1', 'public', '{foo}')`, [id]);
		}
		await db.query(`INSERT INTO "note_reaction" ("id", "noteId", "userId", "reaction") VALUES ('0nr1', 'a0n1', '0u1', ':foo:'), ('0nr2', '0n1', '0u1', ':foo:'), ('0nr3', '0n2', '0u1', ':foo:')`);

		await run('runExpressionNoteEmojiIds');
		await run('runExpressionReactionRows');

		expect(await db.query('SELECT "id", "emojiIds" FROM "note" ORDER BY "id"')).toEqual([
			{ id: '0n1', emojiIds: null },
			{ id: '0n2', emojiIds: { foo: 'l1' } },
			{ id: 'a0n1', emojiIds: { foo: 'l1' } },
		]);
		expect(await db.query('SELECT "id", "reaction" FROM "note_reaction" ORDER BY "id"')).toEqual(['0nr1', '0nr2', '0nr3'].map(id => ({ id, reaction: ':_l1:' })));
	});

	test('ノート以外の文章は MFM から対応表を作る', async () => {
		await seed();
		await db.query(`INSERT INTO "channel" ("id", "userId", "name", "description") VALUES ('c1', '0u1', ':foo: room', 'about **:foo:** and :missing:')`);
		await db.query(`INSERT INTO "chat_message" ("id", "fromUserId", "toUserId", "text", "reactions") VALUES ('m1', '0u1', '0u1', 'hi :foo:', '{0u1/:foo:}')`);

		await run('runExpressionTextEmojiIds');

		expect((await db.query(`SELECT "emojiIds" FROM "channel" WHERE "id" = 'c1'`))[0].emojiIds).toEqual({ foo: 'l1' });
		expect(await db.query(`SELECT "emojiIds", "reactions" FROM "chat_message" WHERE "id" = 'm1'`)).toEqual([{ emojiIds: { foo: 'l1' }, reactions: ['0u1/:_l1:'] }]);
	});
});

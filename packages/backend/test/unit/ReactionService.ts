/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import * as assert from 'assert';
import { beforeAll, describe, test, vi } from 'vitest';
import { Test } from '@nestjs/testing';

import { DataSource } from 'typeorm';
import { CoreModule } from '@/core/CoreModule.js';
import { ReactionService } from '@/core/ReactionService.js';
import { GlobalModule } from '@/GlobalModule.js';
import { DI } from '@/di-symbols.js';
import { insertEmojiExpression } from '@/misc/expression.js';
import { CustomEmojiService } from '@/core/CustomEmojiService.js';

describe('ReactionService', () => {
	let reactionService: ReactionService;
	let customEmojiService: CustomEmojiService;
	let db: DataSource;

	beforeAll(async () => {
		const app = await Test.createTestingModule({
			imports: [GlobalModule, CoreModule],
		}).compile();
		reactionService = app.get<ReactionService>(ReactionService);
		customEmojiService = app.get<CustomEmojiService>(CustomEmojiService);
		db = app.get<DataSource>(DI.db);
	});

	describe('toIdReactions', () => {
		test('旧来の名前の鍵を絵文字 id の鍵にし、同じ絵文字の枠をまとめる', async () => {
			const local = await insertEmojiExpression(db, { id: 'reactlocal1', name: 'react_local', host: null, originalUrl: 'https://example.com/l.png' }, true);
			const remote = await insertEmojiExpression(db, { id: 'reactremote1', name: 'react_remote', host: 'remote.example', originalUrl: 'https://remote.example/r.png' });
			await customEmojiService.localEmojisCache.refresh();

			const actual = await reactionService.toIdReactions({
				':react_local:': 1,
				[`:_${local.id}:`]: 2,
				':react_remote@remote.example:': 3,
				':unknown@.:': 4,
				'👍': 5,
				'like': 6,
			});

			assert.deepStrictEqual(actual, {
				[`:_${local.id}@.:`]: 3,
				[`:_${remote.id}@remote.example:`]: 3,
				':unknown@.:': 4,
				'👍': 11,
			});
		});

		test('絵文字 id の鍵から、同じ絵文字を名前で指す旧来の鍵を引ける', async () => {
			assert.deepStrictEqual(await reactionService.legacyKeysOf(':_reactlocal1@.:'), [':react_local:']);
			assert.deepStrictEqual(await reactionService.legacyKeysOf(':_reactremote1@remote.example:'), [':react_remote@remote.example:']);
			assert.deepStrictEqual(await reactionService.legacyKeysOf(':react_local@.:'), []);
		});
	});

	describe('normalize', () => {
		test('絵文字リアクションはそのまま', () => {
			assert.strictEqual(reactionService.normalize('👍'), '👍');
			assert.strictEqual(reactionService.normalize('🍅'), '🍅');
		});

		test('既存のリアクションは絵文字化する pudding', () => {
			assert.strictEqual(reactionService.normalize('pudding'), '🍮');
		});

		test('既存のリアクションは絵文字化する like', () => {
			assert.strictEqual(reactionService.normalize('like'), '👍');
		});

		test('既存のリアクションは絵文字化する love', () => {
			assert.strictEqual(reactionService.normalize('love'), '❤');
		});

		test('既存のリアクションは絵文字化する laugh', () => {
			assert.strictEqual(reactionService.normalize('laugh'), '😆');
		});

		test('既存のリアクションは絵文字化する hmm', () => {
			assert.strictEqual(reactionService.normalize('hmm'), '🤔');
		});

		test('既存のリアクションは絵文字化する surprise', () => {
			assert.strictEqual(reactionService.normalize('surprise'), '😮');
		});

		test('既存のリアクションは絵文字化する congrats', () => {
			assert.strictEqual(reactionService.normalize('congrats'), '🎉');
		});

		test('既存のリアクションは絵文字化する angry', () => {
			assert.strictEqual(reactionService.normalize('angry'), '💢');
		});

		test('既存のリアクションは絵文字化する confused', () => {
			assert.strictEqual(reactionService.normalize('confused'), '😥');
		});

		test('既存のリアクションは絵文字化する rip', () => {
			assert.strictEqual(reactionService.normalize('rip'), '😇');
		});

		test('既存のリアクションは絵文字化する star', () => {
			assert.strictEqual(reactionService.normalize('star'), '⭐');
		});

		test('異体字セレクタ除去', () => {
			assert.strictEqual(reactionService.normalize('㊗️'), '㊗');
		});

		test('異体字セレクタ除去 必要なし', () => {
			assert.strictEqual(reactionService.normalize('㊗'), '㊗');
		});

		test('fallback - null', () => {
			assert.strictEqual(reactionService.normalize(null), '❤');
		});

		test('fallback - empty', () => {
			assert.strictEqual(reactionService.normalize(''), '❤');
		});

		test('fallback - unknown', () => {
			assert.strictEqual(reactionService.normalize('unknown'), '❤');
		});
	});

	describe('convertLegacyReactions', () => {
		test('空の入力に対しては何もしない', () => {
			const input = {};
			assert.deepStrictEqual(reactionService.convertLegacyReactions(input), input);
		});

		test('Unicode絵文字リアクションを変換してしまわない', () => {
			const input = { '👍': 1, '🍮': 2 };
			assert.deepStrictEqual(reactionService.convertLegacyReactions(input), input);
		});

		test('カスタム絵文字リアクションを変換してしまわない', () => {
			const input = { ':like@.:': 1, ':pudding@example.tld:': 2 };
			assert.deepStrictEqual(reactionService.convertLegacyReactions(input), input);
		});

		test('文字列によるレガシーなリアクションを変換する', () => {
			const input = { 'like': 1, 'pudding': 2 };
			const output = { '👍': 1, '🍮': 2 };
			assert.deepStrictEqual(reactionService.convertLegacyReactions(input), output);
		});

		test('host部分が省略されたレガシーなカスタム絵文字リアクションを変換する', () => {
			const input = { ':custom_emoji:': 1 };
			const output = { ':custom_emoji@.:': 1 };
			assert.deepStrictEqual(reactionService.convertLegacyReactions(input), output);
		});

		test('「0個のリアクション」情報を削除する', () => {
			const input = { 'angry': 0 };
			const output = {};
			assert.deepStrictEqual(reactionService.convertLegacyReactions(input), output);
		});

		test('host部分の有無によりデコードすると同じ表記になるカスタム絵文字リアクションの個数情報を正しく足し合わせる', () => {
			const input = { ':custom_emoji:': 1, ':custom_emoji@.:': 2 };
			const output = { ':custom_emoji@.:': 3 };
			assert.deepStrictEqual(reactionService.convertLegacyReactions(input), output);
		});
	});

	describe('create', () => {
		function createMockedService(inserted: Array<{ reaction: string }>, customEmojiService: unknown): ReactionService {
			return new ReactionService(
				{ enableReactionsBuffering: false, enableChartsForRemoteUser: false, mediaSilencedHosts: [] } as never,
				{
					transaction: vi.fn(async (_isolationLevel: string, run: (transactionalEntityManager: unknown) => Promise<void>) => await run({
						query: vi.fn(async (query: string, parameters: string[]) => {
							if (!query.includes('INSERT INTO "note_reaction"')) return [{}];
							inserted.push({ reaction: parameters[2] });
							return [{ id: parameters[0] }];
						}),
					})),
				} as never,
				{ findOneBy: vi.fn().mockResolvedValue({ id: 'remote-user', host: 'remote.example' }) } as never,
				{
					createQueryBuilder: () => ({
						update: () => ({
							set: () => ({
								where: () => ({
									setParameters: () => ({
										execute: vi.fn().mockResolvedValue(undefined),
									}),
								}),
							}),
						}),
					}),
				} as never,
				{
					insert: vi.fn(async (record: { reaction: string }) => {
						inserted.push(record);
					}),
				} as never,
				{ findOne: vi.fn() } as never,
				{ toPunyNullable: (host: string | null) => host, isMediaSilencedHost: () => false } as never,
				customEmojiService as never,
				{ getUserRoles: vi.fn() } as never,
				{ isLocalUser: (user: { host: string | null }) => user.host == null } as never,
				{ isVisibleForMe: vi.fn().mockResolvedValue(true) } as never,
				{ checkBlocked: vi.fn().mockResolvedValue(false) } as never,
				{ create: vi.fn(), delete: vi.fn() } as never,
				{ gen: vi.fn(() => 'reaction-id'), parse: vi.fn(() => ({ date: new Date() })) } as never,
				{ updateInChannelNotesRanking: vi.fn(), updateGlobalNotesRanking: vi.fn(), updatePerUserNotesRanking: vi.fn() } as never,
				{ publishNoteStream: vi.fn() } as never,
				{
					addContext: (content: unknown) => content,
					renderLike: vi.fn().mockResolvedValue({}),
				} as never,
				{
					createDeliverManager: vi.fn(() => ({
						addDirectRecipe: vi.fn(),
						addFollowersRecipe: vi.fn(),
						execute: vi.fn().mockResolvedValue(undefined),
					})),
				} as never,
				{ createNotification: vi.fn() } as never,
				{ update: vi.fn() } as never,
			);
		}

		function note(overrides: Record<string, unknown> = {}): never {
			return {
				id: 'note',
				userId: 'remote-user',
				userHost: 'remote.example',
				renoteId: null,
				renote: null,
				renoteUserHost: null,
				reactionAcceptance: null,
				reactionAndUserPairCache: [],
				reactions: {},
				localOnly: false,
				visibility: 'public',
				replyId: null,
				channelId: null,
				visibleUserIds: [],
				...overrides,
			} as never;
		}

		function emoji(id: string, overrides: Record<string, unknown> = {}) {
			return {
				id,
				name: id,
				host: null,
				localOnly: false,
				isSensitive: false,
				roleIdsThatCanBeUsedThisEmojiAsReaction: [],
				...overrides,
			};
		}

		test('ローカル限定カスタム絵文字はリモートノートへのリアクションではハートにフォールバックする', async () => {
			const inserted: Array<{ reaction: string }> = [];
			const service = createMockedService(inserted, {
				getUsableEmojiCodes: vi.fn().mockResolvedValue(new Map([['localonly', 'localonly-id']])),
				getEmojisByIds: vi.fn().mockResolvedValue(new Map([['localonly-id', emoji('localonly-id', { localOnly: true })]])),
			});

			await service.create({ id: 'local-user', host: null, isBot: false }, note(), ':localonly:');

			assert.strictEqual(inserted[0].reaction, '❤');
		});

		test('使える絵文字は code でも _<id> でも、絵文字 id の鍵になる', async () => {
			const inserted: Array<{ reaction: string }> = [];
			const service = createMockedService(inserted, {
				getUsableEmojiCodes: vi.fn().mockResolvedValue(new Map([['code', 'emoji-id']])),
				getEmojisByIds: vi.fn().mockResolvedValue(new Map([['emoji-id', emoji('emoji-id')]])),
			});

			await service.create({ id: 'local-user', host: null, isBot: false }, note({ userHost: null }), ':code:');
			await service.create({ id: 'local-user', host: null, isBot: false }, note({ userHost: null }), ':_emoji-id@.:');

			assert.strictEqual(inserted[0].reaction, ':_emoji-id:');
			assert.strictEqual(inserted[1].reaction, ':_emoji-id:');
		});

		test('使えない絵文字は、ノートに枠があり現在の承認版にあるときだけ押せる', async () => {
			const inserted: Array<{ reaction: string }> = [];
			const isInCurrentVersion = vi.fn().mockResolvedValue(true);
			const service = createMockedService(inserted, {
				getUsableEmojiCodes: vi.fn().mockResolvedValue(new Map()),
				getEmojisByIds: vi.fn().mockResolvedValue(new Map([['emoji-id', emoji('emoji-id')]])),
				localEmojisCache: { fetch: vi.fn().mockResolvedValue(new Map()) },
				isInCurrentVersion,
			});

			await service.create({ id: 'local-user', host: null, isBot: false }, note({ userHost: null }), ':_emoji-id@.:');
			await service.create({ id: 'local-user', host: null, isBot: false }, note({ userHost: null, reactions: { ':_emoji-id:': 1 } }), ':_emoji-id@.:');
			isInCurrentVersion.mockResolvedValue(false);
			await service.create({ id: 'local-user', host: null, isBot: false }, note({ userHost: null, reactions: { ':_emoji-id:': 1 } }), ':_emoji-id@.:');

			assert.deepStrictEqual(inserted.map(x => x.reaction), ['❤', ':_emoji-id:', '❤']);
		});
	});
});

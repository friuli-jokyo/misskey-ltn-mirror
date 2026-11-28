/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeAll, describe, test, expect } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { CustomEmojiService } from '@/core/CustomEmojiService.js';
import { EmojiEntityService } from '@/core/entities/EmojiEntityService.js';
import { GlobalEventService } from '@/core/GlobalEventService.js';
import { IdService } from '@/core/IdService.js';
import { ModerationLogService } from '@/core/ModerationLogService.js';
import { UtilityService } from '@/core/UtilityService.js';
import { DI } from '@/di-symbols.js';
import { GlobalModule } from '@/GlobalModule.js';
import { EmojisRepository } from '@/models/_.js';
import { MiEmoji } from '@/models/Emoji.js';
import { MiExpression } from '@/models/Expression.js';
import { MiExpressionPack } from '@/models/ExpressionPack.js';
import { MiExpressionPackVersion } from '@/models/ExpressionPackVersion.js';
import { MiExpressionPackVersionItem } from '@/models/ExpressionPackVersionItem.js';
import { MiExpressionPackVersionEmoji } from '@/models/ExpressionPackVersionEmoji.js';
import { insertEmojiExpression } from '@/misc/expression.js';

describe('CustomEmojiService', () => {
	let app: TestingModule;
	let service: CustomEmojiService;

	let db: DataSource;
	let emojisRepository: EmojisRepository;
	let idService: IdService;

	beforeAll(async () => {
		app = await Test
			.createTestingModule({
				imports: [
					GlobalModule,
				],
				providers: [
					CustomEmojiService,
					UtilityService,
					IdService,
					EmojiEntityService,
					ModerationLogService,
					GlobalEventService,
				],
			})
			.compile();
		app.enableShutdownHooks();

		service = app.get<CustomEmojiService>(CustomEmojiService);
		db = app.get<DataSource>(DI.db);
		emojisRepository = app.get<EmojisRepository>(DI.emojisRepository);
		idService = app.get<IdService>(IdService);
	});

	describe('fetchEmojis', () => {
		async function insert(data: Partial<MiEmoji>[]) {
			for (const d of data) {
				const id = idService.gen();
				await insertEmojiExpression(db, {
					id: id,
					updatedAt: new Date(),
					name: '',
					host: null,
					originalUrl: '',
					...d,
				});
			}
		}

		function call(params: Parameters<CustomEmojiService['fetchEmojis']>['0']) {
			return service.fetchEmojis(
				params,
				{
					// テスト向けに
					sortKeys: ['+id'],
				},
			);
		}

		function defaultData(suffix: string, override?: Partial<MiEmoji>): Partial<MiEmoji> {
			return {
				name: `emoji${suffix}`,
				host: null,
				category: 'default',
				originalUrl: `https://example.com/emoji${suffix}.png`,
				publicUrl: `https://example.com/emoji${suffix}.png`,
				type: 'image/png',
				aliases: [`emoji${suffix}`],
				license: 'CC0',
				isSensitive: false,
				localOnly: false,
				roleIdsThatCanBeUsedThisEmojiAsReaction: [],
				...override,
			};
		}

		afterEach(async () => {
			await emojisRepository.createQueryBuilder().delete().execute();
			await db.getRepository(MiExpression).createQueryBuilder().delete().execute();
		});

		describe('単独', () => {
			test('updatedAtFrom', async () => {
				await insert([
					defaultData('001', { updatedAt: new Date('2021-01-01T00:00:00.000Z') }),
					defaultData('002', { updatedAt: new Date('2021-01-02T00:00:00.000Z') }),
					defaultData('003', { updatedAt: new Date('2021-01-03T00:00:00.000Z') }),
				]);

				const actual = await call({
					query: {
						updatedAtFrom: '2021-01-02T00:00:00.000Z',
					},
				});

				expect(actual.allCount).toBe(2);
				expect(actual.emojis[0].name).toBe('emoji002');
				expect(actual.emojis[1].name).toBe('emoji003');
			});

			test('updatedAtTo', async () => {
				await insert([
					defaultData('001', { updatedAt: new Date('2021-01-01T00:00:00.000Z') }),
					defaultData('002', { updatedAt: new Date('2021-01-02T00:00:00.000Z') }),
					defaultData('003', { updatedAt: new Date('2021-01-03T00:00:00.000Z') }),
				]);

				const actual = await call({
					query: {
						updatedAtTo: '2021-01-02T00:00:00.000Z',
					},
				});

				expect(actual.allCount).toBe(2);
				expect(actual.emojis[0].name).toBe('emoji001');
				expect(actual.emojis[1].name).toBe('emoji002');
			});

			describe('name', () => {
				test('single', async () => {
					await insert([
						defaultData('001'),
						defaultData('002'),
					]);

					const actual = await call({
						query: {
							name: 'emoji001',
						},
					});

					expect(actual.allCount).toBe(1);
					expect(actual.emojis[0].name).toBe('emoji001');
				});

				test('multi', async () => {
					await insert([
						defaultData('001'),
						defaultData('002'),
					]);

					const actual = await call({
						query: {
							name: 'emoji001 emoji002',
						},
					});

					expect(actual.allCount).toBe(2);
					expect(actual.emojis[0].name).toBe('emoji001');
					expect(actual.emojis[1].name).toBe('emoji002');
				});

				test('keyword', async () => {
					await insert([
						defaultData('001'),
						defaultData('002'),
						defaultData('003', { name: 'em003' }),
					]);

					const actual = await call({
						query: {
							name: 'oji',
						},
					});

					expect(actual.allCount).toBe(2);
					expect(actual.emojis[0].name).toBe('emoji001');
					expect(actual.emojis[1].name).toBe('emoji002');
				});

				test('escape', async () => {
					await insert([
						defaultData('001'),
					]);

					const actual = await call({
						query: {
							name: '%',
						},
					});

					expect(actual.allCount).toBe(0);
				});
			});

			describe('host', () => {
				test('single', async () => {
					await insert([
						defaultData('001', { host: 'example.com' }),
						defaultData('002', { host: 'example.com' }),
						defaultData('003', { host: '1.example.com' }),
						defaultData('004', { host: '2.example.com' }),
					]);

					const actual = await call({
						query: {
							host: 'example.com',
							hostType: 'remote',
						},
					});

					expect(actual.allCount).toBe(4);
				});

				test('multi', async () => {
					await insert([
						defaultData('001', { host: 'example.com' }),
						defaultData('002', { host: 'example.com' }),
						defaultData('003', { host: '1.example.com' }),
						defaultData('004', { host: '2.example.com' }),
					]);

					const actual = await call({
						query: {
							host: '1.example.com 2.example.com',
							hostType: 'remote',
						},
					});

					expect(actual.allCount).toBe(2);
					expect(actual.emojis[0].name).toBe('emoji003');
					expect(actual.emojis[1].name).toBe('emoji004');
				});

				test('keyword', async () => {
					await insert([
						defaultData('001', { host: 'example.com' }),
						defaultData('002', { host: 'example.com' }),
						defaultData('003', { host: '1.example.com' }),
						defaultData('004', { host: '2.example.com' }),
					]);

					const actual = await call({
						query: {
							host: 'example',
							hostType: 'remote',
						},
					});

					expect(actual.allCount).toBe(4);
				});

				test('escape', async () => {
					await insert([
						defaultData('001', { host: 'example.com' }),
					]);

					const actual = await call({
						query: {
							host: '%',
							hostType: 'remote',
						},
					});

					expect(actual.allCount).toBe(0);
				});
			});

			describe('uri', () => {
				test('single', async () => {
					await insert([
						defaultData('001', { uri: 'uri001' }),
						defaultData('002', { uri: 'uri002' }),
						defaultData('003', { uri: 'uri003' }),
					]);

					const actual = await call({
						query: {
							uri: 'uri002',
						},
					});

					expect(actual.allCount).toBe(1);
					expect(actual.emojis[0].name).toBe('emoji002');
				});

				test('multi', async () => {
					await insert([
						defaultData('001', { uri: 'uri001' }),
						defaultData('002', { uri: 'uri002' }),
						defaultData('003', { uri: 'uri003' }),
					]);

					const actual = await call({
						query: {
							uri: 'uri001 uri003',
						},
					});

					expect(actual.allCount).toBe(2);
					expect(actual.emojis[0].name).toBe('emoji001');
					expect(actual.emojis[1].name).toBe('emoji003');
				});

				test('keyword', async () => {
					await insert([
						defaultData('001', { uri: 'uri001' }),
						defaultData('002', { uri: 'uri002' }),
						defaultData('003', { uri: 'uri003' }),
					]);

					const actual = await call({
						query: {
							uri: 'ri',
						},
					});

					expect(actual.allCount).toBe(3);
				});

				test('escape', async () => {
					await insert([
						defaultData('001', { uri: 'uri001' }),
					]);

					const actual = await call({
						query: {
							uri: '%',
						},
					});

					expect(actual.allCount).toBe(0);
				});
			});

			describe('publicUrl', () => {
				test('single', async () => {
					await insert([
						defaultData('001', { publicUrl: 'publicUrl001' }),
						defaultData('002', { publicUrl: 'publicUrl002' }),
						defaultData('003', { publicUrl: 'publicUrl003' }),
					]);

					const actual = await call({
						query: {
							publicUrl: 'publicUrl002',
						},
					});

					expect(actual.allCount).toBe(1);
					expect(actual.emojis[0].name).toBe('emoji002');
				});

				test('multi', async () => {
					await insert([
						defaultData('001', { publicUrl: 'publicUrl001' }),
						defaultData('002', { publicUrl: 'publicUrl002' }),
						defaultData('003', { publicUrl: 'publicUrl003' }),
					]);

					const actual = await call({
						query: {
							publicUrl: 'publicUrl001 publicUrl003',
						},
					});

					expect(actual.allCount).toBe(2);
					expect(actual.emojis[0].name).toBe('emoji001');
					expect(actual.emojis[1].name).toBe('emoji003');
				});

				test('keyword', async () => {
					await insert([
						defaultData('001', { publicUrl: 'publicUrl001' }),
						defaultData('002', { publicUrl: 'publicUrl002' }),
						defaultData('003', { publicUrl: 'publicUrl003' }),
					]);

					const actual = await call({
						query: {
							publicUrl: 'Url',
						},
					});

					expect(actual.allCount).toBe(3);
				});

				test('escape', async () => {
					await insert([
						defaultData('001', { publicUrl: 'publicUrl001' }),
					]);

					const actual = await call({
						query: {
							publicUrl: '%',
						},
					});

					expect(actual.allCount).toBe(0);
				});
			});

			describe('type', () => {
				test('single', async () => {
					await insert([
						defaultData('001', { type: 'type001' }),
						defaultData('002', { type: 'type002' }),
						defaultData('003', { type: 'type003' }),
					]);

					const actual = await call({
						query: {
							type: 'type002',
						},
					});

					expect(actual.allCount).toBe(1);
					expect(actual.emojis[0].name).toBe('emoji002');
				});

				test('multi', async () => {
					await insert([
						defaultData('001', { type: 'type001' }),
						defaultData('002', { type: 'type002' }),
						defaultData('003', { type: 'type003' }),
					]);

					const actual = await call({
						query: {
							type: 'type001 type003',
						},
					});

					expect(actual.allCount).toBe(2);
					expect(actual.emojis[0].name).toBe('emoji001');
					expect(actual.emojis[1].name).toBe('emoji003');
				});

				test('keyword', async () => {
					await insert([
						defaultData('001', { type: 'type001' }),
						defaultData('002', { type: 'type002' }),
						defaultData('003', { type: 'type003' }),
					]);

					const actual = await call({
						query: {
							type: 'pe',
						},
					});

					expect(actual.allCount).toBe(3);
				});

				test('escape', async () => {
					await insert([
						defaultData('001', { type: 'type001' }),
					]);

					const actual = await call({
						query: {
							type: '%',
						},
					});

					expect(actual.allCount).toBe(0);
				});
			});

			describe('aliases', () => {
				test('single', async () => {
					await insert([
						defaultData('001', { aliases: ['alias001', 'alias002'] }),
						defaultData('002', { aliases: ['alias002'] }),
						defaultData('003', { aliases: ['alias003'] }),
					]);

					const actual = await call({
						query: {
							aliases: 'alias002',
						},
					});

					expect(actual.allCount).toBe(2);
					expect(actual.emojis[0].name).toBe('emoji001');
					expect(actual.emojis[1].name).toBe('emoji002');
				});

				test('multi', async () => {
					await insert([
						defaultData('001', { aliases: ['alias001', 'alias002'] }),
						defaultData('002', { aliases: ['alias002', 'alias004'] }),
						defaultData('003', { aliases: ['alias003'] }),
						defaultData('004', { aliases: ['alias004'] }),
					]);

					const actual = await call({
						query: {
							aliases: 'alias001 alias004',
						},
					});

					expect(actual.allCount).toBe(3);
					expect(actual.emojis[0].name).toBe('emoji001');
					expect(actual.emojis[1].name).toBe('emoji002');
					expect(actual.emojis[2].name).toBe('emoji004');
				});

				test('keyword', async () => {
					await insert([
						defaultData('001', { aliases: ['alias001', 'alias002'] }),
						defaultData('002', { aliases: ['alias002', 'alias004'] }),
						defaultData('003', { aliases: ['alias003'] }),
						defaultData('004', { aliases: ['alias004'] }),
					]);

					const actual = await call({
						query: {
							aliases: 'ias',
						},
					});

					expect(actual.allCount).toBe(4);
				});

				test('escape', async () => {
					await insert([
						defaultData('001', { aliases: ['alias001', 'alias002'] }),
					]);

					const actual = await call({
						query: {
							aliases: '%',
						},
					});

					expect(actual.allCount).toBe(0);
				});
			});

			describe('category', () => {
				test('single', async () => {
					await insert([
						defaultData('001', { category: 'category001' }),
						defaultData('002', { category: 'category002' }),
						defaultData('003', { category: 'category003' }),
					]);

					const actual = await call({
						query: {
							category: 'category002',
						},
					});

					expect(actual.allCount).toBe(1);
					expect(actual.emojis[0].name).toBe('emoji002');
				});

				test('multi', async () => {
					await insert([
						defaultData('001', { category: 'category001' }),
						defaultData('002', { category: 'category002' }),
						defaultData('003', { category: 'category003' }),
					]);

					const actual = await call({
						query: {
							category: 'category001 category003',
						},
					});

					expect(actual.allCount).toBe(2);
					expect(actual.emojis[0].name).toBe('emoji001');
					expect(actual.emojis[1].name).toBe('emoji003');
				});

				test('keyword', async () => {
					await insert([
						defaultData('001', { category: 'category001' }),
						defaultData('002', { category: 'category002' }),
						defaultData('003', { category: 'category003' }),
					]);

					const actual = await call({
						query: {
							category: 'egory',
						},
					});

					expect(actual.allCount).toBe(3);
				});

				test('escape', async () => {
					await insert([
						defaultData('001', { category: 'category001' }),
					]);

					const actual = await call({
						query: {
							category: '%',
						},
					});

					expect(actual.allCount).toBe(0);
				});
			});

			describe('license', () => {
				test('single', async () => {
					await insert([
						defaultData('001', { license: 'license001' }),
						defaultData('002', { license: 'license002' }),
						defaultData('003', { license: 'license003' }),
					]);

					const actual = await call({
						query: {
							license: 'license002',
						},
					});

					expect(actual.allCount).toBe(1);
					expect(actual.emojis[0].name).toBe('emoji002');
				});

				test('multi', async () => {
					await insert([
						defaultData('001', { license: 'license001' }),
						defaultData('002', { license: 'license002' }),
						defaultData('003', { license: 'license003' }),
					]);

					const actual = await call({
						query: {
							license: 'license001 license003',
						},
					});

					expect(actual.allCount).toBe(2);
					expect(actual.emojis[0].name).toBe('emoji001');
					expect(actual.emojis[1].name).toBe('emoji003');
				});

				test('keyword', async () => {
					await insert([
						defaultData('001', { license: 'license001' }),
						defaultData('002', { license: 'license002' }),
						defaultData('003', { license: 'license003' }),
					]);

					const actual = await call({
						query: {
							license: 'cense',
						},
					});

					expect(actual.allCount).toBe(3);
				});

				test('escape', async () => {
					await insert([
						defaultData('001', { license: 'license001' }),
					]);

					const actual = await call({
						query: {
							license: '%',
						},
					});

					expect(actual.allCount).toBe(0);
				});
			});

			describe('isSensitive', () => {
				test('true', async () => {
					await insert([
						defaultData('001', { isSensitive: true }),
						defaultData('002', { isSensitive: false }),
						defaultData('003', { isSensitive: true }),
					]);

					const actual = await call({
						query: {
							isSensitive: true,
						},
					});

					expect(actual.allCount).toBe(2);
					expect(actual.emojis[0].name).toBe('emoji001');
					expect(actual.emojis[1].name).toBe('emoji003');
				});

				test('false', async () => {
					await insert([
						defaultData('001', { isSensitive: true }),
						defaultData('002', { isSensitive: false }),
						defaultData('003', { isSensitive: true }),
					]);

					const actual = await call({
						query: {
							isSensitive: false,
						},
					});

					expect(actual.allCount).toBe(1);
					expect(actual.emojis[0].name).toBe('emoji002');
				});

				test('null', async () => {
					await insert([
						defaultData('001', { isSensitive: true }),
						defaultData('002', { isSensitive: false }),
						defaultData('003', { isSensitive: true }),
					]);

					const actual = await call({
						query: {},
					});

					expect(actual.allCount).toBe(3);
				});
			});

			describe('localOnly', () => {
				test('true', async () => {
					await insert([
						defaultData('001', { localOnly: true }),
						defaultData('002', { localOnly: false }),
						defaultData('003', { localOnly: true }),
					]);

					const actual = await call({
						query: {
							localOnly: true,
						},
					});

					expect(actual.allCount).toBe(2);
					expect(actual.emojis[0].name).toBe('emoji001');
					expect(actual.emojis[1].name).toBe('emoji003');
				});

				test('false', async () => {
					await insert([
						defaultData('001', { localOnly: true }),
						defaultData('002', { localOnly: false }),
						defaultData('003', { localOnly: true }),
					]);

					const actual = await call({
						query: {
							localOnly: false,
						},
					});

					expect(actual.allCount).toBe(1);
					expect(actual.emojis[0].name).toBe('emoji002');
				});

				test('null', async () => {
					await insert([
						defaultData('001', { localOnly: true }),
						defaultData('002', { localOnly: false }),
						defaultData('003', { localOnly: true }),
					]);

					const actual = await call({
						query: {},
					});

					expect(actual.allCount).toBe(3);
				});
			});

			describe('roleId', () => {
				test('single', async () => {
					await insert([
						defaultData('001', { roleIdsThatCanBeUsedThisEmojiAsReaction: ['role001'] }),
						defaultData('002', { roleIdsThatCanBeUsedThisEmojiAsReaction: ['role002'] }),
						defaultData('003', { roleIdsThatCanBeUsedThisEmojiAsReaction: ['role003'] }),
					]);

					const actual = await call({
						query: {
							roleIds: ['role002'],
						},
					});

					expect(actual.allCount).toBe(1);
					expect(actual.emojis[0].name).toBe('emoji002');
				});

				test('multi', async () => {
					await insert([
						defaultData('001', { roleIdsThatCanBeUsedThisEmojiAsReaction: ['role001'] }),
						defaultData('002', { roleIdsThatCanBeUsedThisEmojiAsReaction: ['role002', 'role003'] }),
						defaultData('003', { roleIdsThatCanBeUsedThisEmojiAsReaction: ['role003'] }),
						defaultData('004', { roleIdsThatCanBeUsedThisEmojiAsReaction: ['role004'] }),
					]);

					const actual = await call({
						query: {
							roleIds: ['role001', 'role003'],
						},
					});

					expect(actual.allCount).toBe(3);
					expect(actual.emojis[0].name).toBe('emoji001');
					expect(actual.emojis[1].name).toBe('emoji002');
					expect(actual.emojis[2].name).toBe('emoji003');
				});
			});
		});
	});

	describe('delete', () => {
		afterEach(async () => {
			await db.getRepository(MiExpressionPackVersionItem).createQueryBuilder().delete().execute();
			await db.getRepository(MiExpressionPackVersion).createQueryBuilder().delete().execute();
			await db.getRepository(MiExpressionPack).createQueryBuilder().delete().execute();
			await emojisRepository.createQueryBuilder().delete().execute();
			await db.getRepository(MiExpression).createQueryBuilder().delete().execute();
		});

		async function insertEmoji(name: string) {
			return await insertEmojiExpression(db, {
				id: idService.gen(),
				name,
				host: null,
				originalUrl: `https://example.com/${name}.png`,
			}, true);
		}

		test('版に含まれない絵文字は expression ごと消える', async () => {
			const emoji = await insertEmoji('a');

			await service.delete(emoji.id);

			expect(await emojisRepository.existsBy({ id: emoji.id })).toBe(false);
			expect(await db.getRepository(MiExpression).existsBy({ id: emoji.id })).toBe(false);
		});

		test('版に含まれる絵文字は expression を残して表示を止め、版の中身は変えない', async () => {
			const emoji = await insertEmoji('b');
			const packId = idService.gen();
			await db.getRepository(MiExpressionPack).insert({ id: packId, userId: null, name: '' });
			await db.getRepository(MiExpressionPackVersion).insert({ id: packId, packId, number: 1, status: 'approved', statusChangedAt: new Date(), updatedAt: new Date(), approvedAt: new Date() });
			await db.getRepository(MiExpressionPackVersionItem).insert({ versionId: packId, expressionId: emoji.id, name: 'b' });

			await service.delete(emoji.id);

			expect(await emojisRepository.existsBy({ id: emoji.id })).toBe(false);
			const expression = await db.getRepository(MiExpression).findOneByOrFail({ id: emoji.id });
			expect(expression.revokedAt).not.toBeNull();
			expect(await db.getRepository(MiExpressionPackVersionItem).existsBy({ versionId: packId, expressionId: emoji.id })).toBe(true);
		});
	});

	describe('システムのパックへの反映', () => {
		afterEach(async () => {
			await db.getRepository(MiExpressionPackVersionEmoji).createQueryBuilder().delete().execute();
			await db.getRepository(MiExpressionPackVersionItem).createQueryBuilder().delete().execute();
			await db.getRepository(MiExpressionPack).createQueryBuilder().update().set({ currentVersionId: null }).execute();
			await db.getRepository(MiExpressionPackVersion).createQueryBuilder().delete().execute();
			await db.getRepository(MiExpressionPack).createQueryBuilder().delete().execute();
			await emojisRepository.createQueryBuilder().delete().execute();
			await db.getRepository(MiExpression).createQueryBuilder().delete().execute();
		});

		async function addEmoji(name: string, category: string | null) {
			return await service.add({
				originalUrl: `https://example.com/${name}.png`,
				publicUrl: `https://example.com/${name}.png`,
				fileType: 'image/png',
				name,
				category,
				aliases: [],
				host: null,
				license: null,
				isSensitive: false,
				localOnly: false,
				hidden: false,
				conspicuousScale: 1,
				roleIdsThatCanBeUsedThisEmojiAsReaction: [],
			});
		}

		async function placementsOf(emojiId: string): Promise<{ packName: string; code: string; aliases: string[]; name: string; license: string | null; isCurrent: boolean }[]> {
			return await db.query(`
				SELECT "p"."name" AS "packName", "ve"."code", "ve"."aliases", "i"."name", "i"."license", coalesce("p"."currentVersionId" = "v"."id", false) AS "isCurrent"
				FROM "expression_pack_version_emoji" "ve"
				JOIN "expression_pack_version_item" "i" ON "i"."versionId" = "ve"."versionId" AND "i"."expressionId" = "ve"."emojiId"
				JOIN "expression_pack_version" "v" ON "v"."id" = "ve"."versionId"
				JOIN "expression_pack" "p" ON "p"."id" = "v"."packId"
				WHERE "ve"."emojiId" = $1
			`, [emojiId]);
		}

		async function resolve(codes: string[]) {
			await (service as any).systemPackEmojiCodesCache.refresh();
			return await service.resolveEmojiCodes(null, codes);
		}

		test('追加した絵文字は、カテゴリと同じ名前のシステムのパックの現在の版に載せ、パックが無ければ作る', async () => {
			const a = await addEmoji('a', 'cat');
			const b = await addEmoji('b', 'cat');
			const c = await addEmoji('c', null);

			expect(await placementsOf(a.id)).toEqual([{ packName: 'cat', code: 'a', aliases: [], name: 'a', license: null, isCurrent: true }]);
			expect(await placementsOf(b.id)).toEqual([{ packName: 'cat', code: 'b', aliases: [], name: 'b', license: null, isCurrent: true }]);
			expect(await placementsOf(c.id)).toEqual([{ packName: '', code: 'c', aliases: [], name: 'c', license: null, isCurrent: true }]);
			expect(await db.getRepository(MiExpressionPack).countBy({ name: 'cat' })).toBe(1);
			expect(await resolve(['a', 'b', 'c'])).toEqual({ a: a.id, b: b.id, c: c.id });
		});

		test('名前・エイリアス・ライセンスを変えると現在の版に反映し、古い名前では解決しなくなる', async () => {
			const a = await addEmoji('a', 'cat');

			expect(await service.update({ id: a.id, name: 'a2', aliases: ['x'], license: 'CC0' })).toBeNull();

			expect(await placementsOf(a.id)).toEqual([{ packName: 'cat', code: 'a2', aliases: ['x'], name: 'a2', license: 'CC0', isCurrent: true }]);
			expect(await resolve(['a', 'a2'])).toEqual({ a2: a.id });
		});

		test('カテゴリを変えると、そのカテゴリのシステムのパックに移す', async () => {
			const a = await addEmoji('a', 'cat');
			const b = await addEmoji('b', 'cat');

			expect(await service.update({ id: a.id, category: 'dog' })).toBeNull();
			expect(await service.setCategoryBulk([b.id], 'dog')).toBeNull();

			expect(await placementsOf(a.id)).toEqual([{ packName: 'dog', code: 'a', aliases: [], name: 'a', license: null, isCurrent: true }]);
			expect(await placementsOf(b.id)).toEqual([{ packName: 'dog', code: 'b', aliases: [], name: 'b', license: null, isCurrent: true }]);
			expect(await resolve(['a', 'b'])).toEqual({ a: a.id, b: b.id });
		});

		test('一括でのエイリアスとライセンスの変更も現在の版に反映する', async () => {
			const a = await addEmoji('a', 'cat');

			expect(await service.addAliasesBulk([a.id], ['x', 'y'])).toBeNull();
			expect(await service.removeAliasesBulk([a.id], ['x'])).toBeNull();
			expect(await service.setLicenseBulk([a.id], 'CC0')).toBeNull();

			expect(await placementsOf(a.id)).toEqual([{ packName: 'cat', code: 'a', aliases: ['y'], name: 'a', license: 'CC0', isCurrent: true }]);
		});

		test('取り下げたシステムのパックに載っていた絵文字は、編集しても載せ直さない', async () => {
			const a = await addEmoji('a', 'cat');
			const [version] = await db.getRepository(MiExpressionPackVersion).findBy({});
			await db.getRepository(MiExpressionPackVersion).update(version.id, { status: 'graveyard' });
			await db.getRepository(MiExpressionPack).update(version.packId, { currentVersionId: null });

			expect(await service.update({ id: a.id, aliases: ['x'] })).toBeNull();

			expect(await placementsOf(a.id)).toEqual([{ packName: 'cat', code: 'a', aliases: [], name: 'a', license: null, isCurrent: false }]);
			expect(await db.getRepository(MiExpressionPackVersion).countBy({})).toBe(1);
		});

		test('取り下げたシステムのパックのカテゴリに追加すると、そのパックに新しい版を作る', async () => {
			await addEmoji('a', 'cat');
			const [version] = await db.getRepository(MiExpressionPackVersion).findBy({});
			await db.getRepository(MiExpressionPackVersion).update(version.id, { status: 'graveyard' });
			await db.getRepository(MiExpressionPack).update(version.packId, { currentVersionId: null });

			const b = await addEmoji('b', 'cat');

			const pack = await db.getRepository(MiExpressionPack).findOneByOrFail({ id: version.packId });
			const current = await db.getRepository(MiExpressionPackVersion).findOneByOrFail({ id: pack.currentVersionId! });
			expect(current.number).toBe(2);
			expect(current.status).toBe('approved');
			expect(await placementsOf(b.id)).toEqual([{ packName: 'cat', code: 'b', aliases: [], name: 'b', license: null, isCurrent: true }]);
		});

		test('消した絵文字と同じ名前の絵文字を同じカテゴリに追加できる', async () => {
			const a = await addEmoji('a', 'cat');
			await service.delete(a.id);

			const a2 = await addEmoji('a', 'cat');

			expect(await resolve(['a'])).toEqual({ a: a2.id });
		});
	});

	describe('resolveEmojiCodes', () => {
		afterEach(async () => {
			await db.getRepository(MiExpressionPackVersionEmoji).createQueryBuilder().delete().execute();
			await db.getRepository(MiExpressionPackVersionItem).createQueryBuilder().delete().execute();
			await db.getRepository(MiExpressionPackVersion).createQueryBuilder().delete().execute();
			await db.getRepository(MiExpressionPack).createQueryBuilder().delete().execute();
			await emojisRepository.createQueryBuilder().delete().execute();
			await db.getRepository(MiExpression).createQueryBuilder().delete().execute();
		});

		async function insertSystemPack(entries: { code: string; name: string }[]) {
			const packId = idService.gen();
			await db.getRepository(MiExpressionPack).insert({ id: packId, userId: null, name: '', currentVersionId: packId, autoSubscribe: true });
			await db.getRepository(MiExpressionPackVersion).insert({ id: packId, packId, number: 1, status: 'approved', statusChangedAt: new Date(), updatedAt: new Date(), approvedAt: new Date() });
			const emojis: MiEmoji[] = [];
			for (const entry of entries) {
				const emoji = await insertEmojiExpression(db, {
					id: idService.gen(),
					name: entry.name,
					host: null,
					originalUrl: `https://example.com/${entry.name}.png`,
					publicUrl: `https://example.com/${entry.name}.png`,
				}, true);
				await db.getRepository(MiExpressionPackVersionItem).insert({ versionId: packId, expressionId: emoji.id, name: entry.name });
				await db.getRepository(MiExpressionPackVersionEmoji).insert({ versionId: packId, emojiId: emoji.id, code: entry.code });
				emojis.push(emoji);
			}
			await service.localEmojisCache.refresh();
			await (service as any).systemPackEmojiCodesCache.refresh();
			return emojis;
		}

		async function insertUserPack(entries: { code: string; name: string }[]) {
			const packId = idService.gen();
			await db.getRepository(MiExpressionPack).insert({ id: packId, userId: 'owner', name: '', currentVersionId: packId });
			await db.getRepository(MiExpressionPackVersion).insert({ id: packId, packId, number: 1, status: 'approved', statusChangedAt: new Date(), updatedAt: new Date(), approvedAt: new Date() });
			const emojis: MiEmoji[] = [];
			for (const entry of entries) {
				const emoji = await insertEmojiExpression(db, {
					id: idService.gen(),
					name: entry.name,
					host: null,
					originalUrl: `https://example.com/${entry.name}.png`,
				});
				await db.getRepository(MiExpressionPackVersionItem).insert({ versionId: packId, expressionId: emoji.id, name: entry.name });
				await db.getRepository(MiExpressionPackVersionEmoji).insert({ versionId: packId, emojiId: emoji.id, code: entry.code });
				emojis.push(emoji);
			}
			await service.localEmojisCache.refresh();
			await (service as any).systemPackEmojiCodesCache.refresh();
			return emojis;
		}

		test('パックの code で解決し、解決できないものは含めない', async () => {
			const [a] = await insertSystemPack([{ code: 'a_code', name: 'a_name' }]);

			const actual = await service.resolveEmojiCodes('user', ['a_code', 'unknown']);

			expect(actual).toEqual({ a_code: a.id });
		});

		test('購読していないパックの絵文字は、code でも名前でも _<id> でも解決しない。どの版にも入っていない旧絵文字は名前で解決する', async () => {
			const [a] = await insertUserPack([{ code: 'a_code', name: 'a_name' }]);
			const legacy = await insertEmojiExpression(db, { id: idService.gen(), name: 'legacy', host: null, originalUrl: 'https://example.com/legacy.png' }, true);
			await service.localEmojisCache.refresh();
			await (service as any).systemPackEmojiCodesCache.refresh();

			const actual = await service.resolveEmojiCodes('user', ['a_code', 'a_name', `_${a.id}`, 'legacy']);

			expect(actual).toEqual({ legacy: legacy.id });
		});

		test('_<id> は使える絵文字の id なら解決する', async () => {
			const [a] = await insertSystemPack([{ code: 'a_code', name: 'a_name' }]);

			const actual = await service.resolveEmojiCodes('user', [`_${a.id}`, '_0000000000']);

			expect(actual).toEqual({ [`_${a.id}`]: a.id });
		});

		test('表示を止められた絵文字は解決しない', async () => {
			const [a] = await insertSystemPack([{ code: 'a_code', name: 'a_name' }]);
			await service.delete(a.id);
			await (service as any).systemPackEmojiCodesCache.refresh();

			const actual = await service.resolveEmojiCodes('user', ['a_code', 'a_name']);

			expect(actual).toEqual({});
		});

		test('複数の欄の MFM から code を集めて解決する', async () => {
			const [a, b] = await insertSystemPack([{ code: 'a_code', name: 'a_name' }, { code: 'b_code', name: 'b_name' }]);

			const actual = await service.resolveTextEmojiIds('user', ['x :a_code: y', null, '**:b_code:** :unknown:', undefined]);

			expect(actual).toEqual({ a_code: a.id, b_code: b.id });
		});

		test('code と URL の対応表にする', async () => {
			const [a] = await insertSystemPack([{ code: 'a_code', name: 'a_name' }]);

			const actual = await service.populateEmojiIds({ x: a.id, y: 'missing' });

			expect(actual).toEqual({ x: 'https://example.com/a_name.png' });
		});
	});
});

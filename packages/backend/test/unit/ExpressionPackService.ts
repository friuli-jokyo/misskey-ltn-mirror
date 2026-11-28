/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

process.env.NODE_ENV = 'test';

import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { Test } from '@nestjs/testing';
import { DataSource, In } from 'typeorm';
import { GlobalModule } from '@/GlobalModule.js';
import { CoreModule } from '@/core/CoreModule.js';
import { DI } from '@/di-symbols.js';
import { CustomEmojiService } from '@/core/CustomEmojiService.js';
import { ExpressionPackEntityService } from '@/core/entities/ExpressionPackEntityService.js';
import { ExpressionPackService, nextFreeCode } from '@/core/ExpressionPackService.js';
import { IdService } from '@/core/IdService.js';
import { insertEmojiExpression } from '@/misc/expression.js';
import { MiEmoji } from '@/models/Emoji.js';
import { MiExpression } from '@/models/Expression.js';
import { MiExpressionCode } from '@/models/ExpressionCode.js';
import { MiExpressionPack } from '@/models/ExpressionPack.js';
import { MiExpressionPackSubscription } from '@/models/ExpressionPackSubscription.js';
import { MiExpressionPackVersion } from '@/models/ExpressionPackVersion.js';
import { MiExpressionPackVersionEmoji } from '@/models/ExpressionPackVersionEmoji.js';
import { MiExpressionPackVersionItem } from '@/models/ExpressionPackVersionItem.js';
import { MiUser } from '@/models/User.js';

describe('nextFreeCode', () => {
	test('空いていればそのまま', () => {
		expect(nextFreeCode('foo', new Set(['bar']))).toBe('foo');
	});

	test('重なったら空いている次の番号を付ける', () => {
		expect(nextFreeCode('foo', new Set(['foo']))).toBe('foo_2');
		expect(nextFreeCode('foo', new Set(['foo', 'foo_2', 'foo_3']))).toBe('foo_4');
	});
});

describe('ExpressionPackService', () => {
	let db: DataSource;
	let service: ExpressionPackService;
	let customEmojiService: CustomEmojiService;
	let idService: IdService;
	let entityService: ExpressionPackEntityService;

	beforeAll(async () => {
		const app = await Test.createTestingModule({
			imports: [GlobalModule, CoreModule],
		}).compile();
		await app.init();
		db = app.get<DataSource>(DI.db);
		service = app.get<ExpressionPackService>(ExpressionPackService);
		customEmojiService = app.get<CustomEmojiService>(CustomEmojiService);
		idService = app.get<IdService>(IdService);
		entityService = app.get<ExpressionPackEntityService>(ExpressionPackEntityService);
	});

	afterEach(async () => {
		for (const entity of [MiExpressionCode, MiExpressionPackSubscription, MiExpressionPackVersionEmoji, MiExpressionPackVersionItem]) {
			await db.getRepository(entity).createQueryBuilder().delete().execute();
		}
		await db.getRepository(MiExpressionPack).createQueryBuilder().update().set({ currentVersionId: null }).execute();
		for (const entity of [MiExpressionPackVersion, MiExpressionPack, MiEmoji, MiExpression]) {
			await db.getRepository(entity).createQueryBuilder().delete().execute();
		}
		await customEmojiService.localEmojisCache.refresh();
		await (customEmojiService as any).systemPackEmojiCodesCache.refresh();
		await customEmojiService.refreshUserEmojiCodes('alice');
	});

	async function publishVersion(packId: string, number: number, codes: string[]): Promise<Record<string, string>> {
		const versionId = idService.gen();
		await db.getRepository(MiExpressionPackVersion).insert({ id: versionId, packId, number, status: 'approved', statusChangedAt: new Date(), updatedAt: new Date(), approvedAt: new Date() });
		const ids: Record<string, string> = {};
		for (const code of codes) {
			const emoji = await insertEmojiExpression(db, { id: idService.gen(), name: code, host: null, originalUrl: `https://example.com/${code}.png` });
			await db.getRepository(MiExpressionPackVersionItem).insert({ versionId, expressionId: emoji.id, name: code });
			await db.getRepository(MiExpressionPackVersionEmoji).insert({ versionId, emojiId: emoji.id, code });
			ids[code] = emoji.id;
		}
		await db.getRepository(MiExpressionPack).update(packId, { currentVersionId: versionId });
		return ids;
	}

	async function createUser(): Promise<string> {
		const id = idService.gen();
		await db.getRepository(MiUser).insert({ id, username: id, usernameLower: id });
		return id;
	}

	async function createPack(autoSubscribe: boolean, codes: string[]) {
		const packId = idService.gen();
		await db.getRepository(MiExpressionPack).insert({ id: packId, userId: autoSubscribe ? null : 'owner', name: packId, autoSubscribe });
		const ids = await publishVersion(packId, 1, codes);
		await (customEmojiService as any).systemPackEmojiCodesCache.refresh();
		return { packId, ids };
	}

	test('後から購読したパックの重なる code には番号を付け、どちらも使える', async () => {
		const system = await createPack(true, ['foo']);
		const a = await createPack(false, ['foo', 'only_a']);

		await service.subscribe('alice', a.packId);

		expect(await customEmojiService.resolveEmojiCodes('alice', ['foo', 'foo_2', 'only_a'])).toEqual({
			foo: system.ids.foo,
			foo_2: a.ids.foo,
			only_a: a.ids.only_a,
		});
	});

	test('番号は空いている次のものを使う', async () => {
		await createPack(true, ['foo', 'foo_2']);
		const a = await createPack(false, ['foo']);

		await service.subscribe('alice', a.packId);

		expect(await customEmojiService.resolveEmojiCodes('alice', ['foo_3'])).toEqual({ foo_3: a.ids.foo });
	});

	test('版の更新で増えた code も、すでに使っている code と重なれば番号を付け、決めた code は振り直さない', async () => {
		const a = await createPack(false, ['foo']);
		const b = await createPack(false, ['bar']);
		await service.subscribe('alice', a.packId);
		await service.subscribe('alice', b.packId);

		const a2 = await publishVersion(a.packId, 2, ['foo', 'bar']);
		await service.assignCodesForSubscribers(a.packId);

		expect(await customEmojiService.resolveEmojiCodes('alice', ['foo', 'bar', 'bar_2'])).toEqual({
			foo: a2.foo,
			bar: b.ids.bar,
			bar_2: a2.bar,
		});
	});

	test('購読をやめると、そのパックの code は使えなくなる', async () => {
		const a = await createPack(false, ['foo']);
		await service.subscribe('alice', a.packId);

		await service.unsubscribe('alice', a.packId);

		expect(await customEmojiService.resolveEmojiCodes('alice', ['foo'])).toEqual({});
	});

	test('パックをまとめて組み立てても、内容は 1 件ずつのときと同じになる', async () => {
		const ownerId = await createUser();
		const meId = await createUser();
		const system = await createPack(true, ['b', 'a']);
		const subscribed = await createPack(false, ['foo']);
		const other = await createPack(false, ['bar']);
		const draft = idService.gen();
		await db.getRepository(MiExpressionPack).insert({ id: draft, userId: ownerId, name: 'draft' });
		await db.getRepository(MiExpressionPack).update(subscribed.packId, { userId: ownerId });
		await db.getRepository(MiExpressionPackVersion).insert({ id: idService.gen(), packId: subscribed.packId, number: 2, status: 'wip', statusChangedAt: new Date(), updatedAt: new Date() });
		await service.subscribe(meId, subscribed.packId);
		const packs = await db.getRepository(MiExpressionPack).findBy({ id: In([system.packId, subscribed.packId, other.packId, draft]) });

		const many = await entityService.packMany(packs, { id: meId }, { detail: true });
		const one = await Promise.all(packs.map(pack => entityService.pack(pack, { id: meId }, { detail: true })));

		expect(many).toEqual(one);
		const byId = new Map(many.map(pack => [pack.id, pack]));
		expect(byId.get(system.packId)?.isFollowing).toBe(true);
		expect(byId.get(system.packId)?.emojis?.map(emoji => [emoji.code, emoji.userCode])).toEqual([['a', 'a'], ['b', 'b']]);
		expect(byId.get(subscribed.packId)?.isFollowing).toBe(true);
		expect(byId.get(subscribed.packId)?.user?.id).toBe(ownerId);
		expect(byId.get(subscribed.packId)?.status).toBe('wip');
		expect(byId.get(subscribed.packId)?.currentVersion?.number).toBe(1);
		expect(byId.get(subscribed.packId)?.emojis?.map(emoji => [emoji.code, emoji.userCode])).toEqual([['foo', 'foo']]);
		expect(byId.get(other.packId)?.isFollowing).toBe(false);
		expect(byId.get(other.packId)?.user).toBeNull();
		expect(byId.get(other.packId)?.emojis?.map(emoji => [emoji.code, emoji.userCode])).toEqual([['bar', undefined]]);
		expect(byId.get(draft)?.status).toBeNull();
		expect(byId.get(draft)?.currentVersion).toBeNull();
		expect(byId.get(draft)?.emojis).toBeUndefined();
	});

	test('パックの数が増えても問い合わせの本数は増えない', async () => {
		const meId = await createUser();
		const created = [await createPack(false, ['a']), await createPack(false, ['b']), await createPack(false, ['c']), await createPack(false, ['d'])];
		const packs = await db.getRepository(MiExpressionPack).findBy({ id: In(created.map(pack => pack.packId)) });
		const statementsOf = async (target: MiExpressionPack[]) => {
			let statements = 0;
			const subscriber = { beforeQuery: () => { statements++; } };
			db.subscribers.push(subscriber);
			try {
				await entityService.packMany(target, { id: meId }, { detail: true });
			} finally {
				db.subscribers.splice(db.subscribers.indexOf(subscriber), 1);
			}
			return statements;
		};
		await statementsOf(packs);

		expect(await statementsOf(packs)).toBe(await statementsOf(packs.slice(0, 1)));
	});

	test('承認された版の無いパックと全員が購読している扱いのパックは購読できない', async () => {
		const draft = idService.gen();
		await db.getRepository(MiExpressionPack).insert({ id: draft, userId: 'owner', name: 'draft' });
		const system = await createPack(true, ['foo']);

		await expect(service.subscribe('alice', draft)).rejects.toThrow(ExpressionPackService.NotApprovedError);
		await expect(service.subscribe('alice', system.packId)).rejects.toThrow(ExpressionPackService.AlreadySubscribedError);
	});
});

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

process.env.NODE_ENV = 'test';

import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { GlobalModule } from '@/GlobalModule.js';
import { CoreModule } from '@/core/CoreModule.js';
import { DI } from '@/di-symbols.js';
import { ExpressionRequestService } from '@/core/ExpressionRequestService.js';
import { RoleService } from '@/core/RoleService.js';
import { NotificationService } from '@/core/NotificationService.js';
import { genAidx } from '@/misc/id/aidx.js';
import { secureRndstr } from '@/misc/secure-rndstr.js';
import { MiExpressionPack } from '@/models/ExpressionPack.js';
import { MiExpressionRequestRegulation, MiExpressionRequestRegulationVersion } from '@/models/ExpressionRequest.js';
import { MiExpressionDiscussionPost } from '@/models/ExpressionDiscussion.js';
import { ExpressionDiscussionService } from '@/core/ExpressionDiscussionService.js';
import { MiRole } from '@/models/Role.js';
import { MiRoleAssignment } from '@/models/RoleAssignment.js';
import { MiUser } from '@/models/User.js';
import { MiUserProfile } from '@/models/UserProfile.js';

describe('ExpressionRequestService', () => {
	let db: DataSource;
	let service: ExpressionRequestService;
	let roleService: RoleService;
	let discussionService: ExpressionDiscussionService;
	let notificationService: NotificationService;

	beforeAll(async () => {
		const app = await Test.createTestingModule({
			imports: [GlobalModule, CoreModule],
		}).compile();
		await app.init();
		db = app.get<DataSource>(DI.db);
		service = app.get(ExpressionRequestService);
		roleService = app.get(RoleService);
		discussionService = app.get(ExpressionDiscussionService);
		notificationService = app.get(NotificationService);
	});

	beforeEach(() => {
		vi.spyOn(notificationService, 'createNotification').mockResolvedValue(null);
	});

	afterEach(async () => {
		for (const entity of [MiExpressionDiscussionPost, MiExpressionPack, MiExpressionRequestRegulationVersion, MiExpressionRequestRegulation, MiRoleAssignment, MiRole, MiUserProfile, MiUser]) {
			await db.getRepository(entity).createQueryBuilder().delete().execute();
		}
	});

	async function createUser(policies: Record<string, unknown> = {}, isModerator = false): Promise<MiUser> {
		const un = secureRndstr(16);
		const id = genAidx(Date.now());
		await db.getRepository(MiUser).insert({ id, username: un, usernameLower: un });
		await db.getRepository(MiUserProfile).insert({ userId: id });
		const user = await db.getRepository(MiUser).findOneByOrFail({ id });
		if (Object.keys(policies).length > 0 || isModerator) {
			const role = await roleService.create({
				name: un,
				description: '',
				target: 'manual',
				condFormula: { id: un, type: 'isLocal' },
				isPublic: false,
				isModerator,
				isAdministrator: false,
				asBadge: false,
				canEditMembersByModerator: false,
				displayOrder: 0,
				policies: Object.fromEntries(Object.entries(policies).map(([k, v]) => [k, { useDefault: false, priority: 0, value: v }])),
			});
			await roleService.assign(user.id, role.id);
			(roleService as any).rolesCache.delete();
			(roleService as any).roleAssignmentByUserIdCache.delete(user.id);
		}
		return user;
	}

	async function setup(reviewMode: 'public' | 'owner' = 'public') {
		const owner = await createUser({ canCreateExpressionPackRequestRegulation: true });
		const regulation = await service.createRegulation(owner, { name: 'r', items: [{ id: 'item', text: 'item' }], reviewMode, abandonPeriodDays: 7 });
		const packId = genAidx(Date.now());
		await db.getRepository(MiExpressionPack).insert({ id: packId, userId: owner.id, name: 'p', requestRegulationId: regulation.id });
		const requester = await createUser({ canRequestExpressionPack: true, expressionPackRequestLimit: 1 });
		return { owner, regulation, packId, requester };
	}

	const met = [{ itemId: 'item', met: true, expressionIds: [] }];

	async function requestOf(requestId: string) {
		return await db.getRepository(MiExpressionDiscussionPost).findOneByOrFail({ id: requestId });
	}

	async function statusOf(requestId: string) {
		return (await requestOf(requestId)).requestStatus;
	}

	async function heartsOf(requestId: string) {
		const request = await requestOf(requestId);
		return (await discussionService.hearts(db, { parentId: requestId }, request.listVersionId, [])).length;
	}

	test('レギュレーションを付けていないパックには出せず、未完了の数に上限がある', async () => {
		const { owner, packId, requester } = await setup();
		const request = await service.create(requester, packId, 'please');

		await expect(service.create(requester, packId, 'again')).rejects.toThrow(ExpressionRequestService.TooManyRequestsError);
		await service.withdraw(requester, request.id);
		await service.setPackRegulation(owner, packId, null);
		await expect(service.create(requester, packId, 'again')).rejects.toThrow(ExpressionRequestService.InvalidRequestError);
	});

	test('公衆レビューではレビュワーがハートを付けられ、依頼の文を書き換えるとハートが外れる', async () => {
		const { packId, requester } = await setup();
		const reviewer = await createUser({ canReviewExpressionPack: true });
		const request = await service.create(requester, packId, 'please');

		await service.review(reviewer, request.id, met, null);
		expect(await heartsOf(request.id)).toBe(1);

		await service.update(requester, request.id, 'please, again');
		expect(await heartsOf(request.id)).toBe(0);
	});

	test('作成者モードでは持ち主だけがレビューできる', async () => {
		const { owner, packId, requester } = await setup('owner');
		const reviewer = await createUser({ canReviewExpressionPack: true });
		const request = await service.create(requester, packId, 'please');

		await expect(service.review(reviewer, request.id, met, null)).rejects.toThrow(ExpressionRequestService.NotOwnerError);
		await service.review(owner, request.id, met, null);
		expect(await statusOf(request.id)).toBe('qualified');
	});

	test('持ち主が全項目を満たすとレビューすると採用になり、完了は持ち主だけが行う', async () => {
		const { owner, packId, requester } = await setup();
		const request = await service.create(requester, packId, 'please');

		await expect(service.complete(requester, request.id)).rejects.toThrow(ExpressionRequestService.NotOwnerError);
		await service.review(owner, request.id, met, null);
		expect(await statusOf(request.id)).toBe('qualified');
		await service.complete(owner, request.id);
		expect(await statusOf(request.id)).toBe('approved');
	});

	test('レギュレーションを改訂すると、付けているパックの未対応のリクエストのハートが外れ、外したパックのものは前の版のまま', async () => {
		const { owner, regulation, packId, requester } = await setup();
		const reviewer = await createUser({ canReviewExpressionPack: true });
		const request = await service.create(requester, packId, 'please');
		await service.review(reviewer, request.id, met, null);

		await service.updateRegulation(owner, regulation.id, { items: [{ id: 'item2', text: 'item2' }] });

		expect(await heartsOf(request.id)).toBe(0);
		const updated = await requestOf(request.id);
		expect((await db.getRepository(MiExpressionRequestRegulation).findOneByOrFail({ id: regulation.id })).currentVersionId).toBe(updated.listVersionId);

		await service.setPackRegulation(owner, packId, null);
		await service.updateRegulation(owner, regulation.id, { items: [{ id: 'item3', text: 'item3' }] });
		expect((await requestOf(request.id)).listVersionId).toBe(updated.listVersionId);
	});

	test('放置の期間を過ぎた未対応のリクエストは放置になる', async () => {
		const { packId, requester } = await setup();
		const request = await service.create(requester, packId, 'please');

		await service.tick(new Date(Date.now() + 8 * 24 * 60 * 60 * 1000));

		expect(await statusOf(request.id)).toBe('graveyard');
	});

	describe('moderator', () => {
		test('createRegulation / updateRegulation / setPackRegulation / create / update / review(owner mode) / complete (others\')', async () => {
			const { regulation, packId, requester } = await setup('owner');
			const moderator = await createUser({}, true);

			await service.createRegulation(moderator, { name: 'm', items: [{ id: 'item', text: 'item' }], reviewMode: 'public', abandonPeriodDays: null });
			await service.updateRegulation(moderator, regulation.id, { name: 'renamed' });
			await service.setPackRegulation(moderator, packId, regulation.id);

			await service.create(moderator, packId, 'm1');
			await service.create(moderator, packId, 'm2');
			const request = await service.create(requester, packId, 'please');
			await service.update(moderator, request.id, 'edited');
			expect((await requestOf(request.id)).text).toBe('edited');

			await service.review(moderator, request.id, met, null);
			expect(await statusOf(request.id)).toBe('qualified');
			await service.complete(moderator, request.id);
			expect(await statusOf(request.id)).toBe('approved');

			const second = await service.create(requester, packId, 'again');
			await service.reject(moderator, second.id);
			expect(await statusOf(second.id)).toBe('graveyard');

			const third = await service.create(requester, packId, 'third');
			await service.withdraw(moderator, third.id);
			expect(await statusOf(third.id)).toBe('graveyard');
		});
	});
});

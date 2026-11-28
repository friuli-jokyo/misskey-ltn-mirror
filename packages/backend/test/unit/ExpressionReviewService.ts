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
import { ExpressionReviewService, isValidExpressionCode } from '@/core/ExpressionReviewService.js';
import { ExpressionPackService } from '@/core/ExpressionPackService.js';
import { CustomEmojiService } from '@/core/CustomEmojiService.js';
import { EmojiEntityService } from '@/core/entities/EmojiEntityService.js';
import { DriveService } from '@/core/DriveService.js';
import { RoleService } from '@/core/RoleService.js';
import { NotificationService } from '@/core/NotificationService.js';
import { genAidx } from '@/misc/id/aidx.js';
import { secureRndstr } from '@/misc/secure-rndstr.js';
import { MiDriveFile } from '@/models/DriveFile.js';
import { MiEmoji } from '@/models/Emoji.js';
import { MiExpression } from '@/models/Expression.js';
import { MiExpressionChecklistVersion } from '@/models/ExpressionChecklistVersion.js';
import { MiExpressionCode } from '@/models/ExpressionCode.js';
import { MiExpressionPack } from '@/models/ExpressionPack.js';
import { MiExpressionPackSubscription } from '@/models/ExpressionPackSubscription.js';
import { MiExpressionPackVersion } from '@/models/ExpressionPackVersion.js';
import { MiExpressionPackVersionRead } from '@/models/ExpressionPackVersionRead.js';
import { MiExpressionPackVersionEmoji } from '@/models/ExpressionPackVersionEmoji.js';
import { MiExpressionPackVersionItem } from '@/models/ExpressionPackVersionItem.js';
import { MiExpressionReviewerRecord } from '@/models/ExpressionReview.js';
import { MiExpressionDiscussionPost } from '@/models/ExpressionDiscussion.js';
import { ExpressionDiscussionService } from '@/core/ExpressionDiscussionService.js';
import { MiRole } from '@/models/Role.js';
import { MiRoleAssignment } from '@/models/RoleAssignment.js';
import { MiUser } from '@/models/User.js';
import { MiUserProfile } from '@/models/UserProfile.js';
import type { MiMeta } from '@/models/_.js';

describe('isValidExpressionCode', () => {
	test('使える文字だけの code は通す', () => {
		expect(isValidExpressionCode('foo_bar-1+2')).toBe(true);
	});

	test('`_` で始まるものと末尾が `_<数字>` のものは予約', () => {
		expect(isValidExpressionCode('_foo')).toBe(false);
		expect(isValidExpressionCode('foo_2')).toBe(false);
		expect(isValidExpressionCode('foo_bar')).toBe(true);
	});

	test('使えない文字を含むものは通さない', () => {
		expect(isValidExpressionCode('foo bar')).toBe(false);
		expect(isValidExpressionCode('')).toBe(false);
	});
});

describe('ExpressionReviewService', () => {
	let db: DataSource;
	let meta: MiMeta;
	let service: ExpressionReviewService;
	let expressionPackService: ExpressionPackService;
	let customEmojiService: CustomEmojiService;
	let emojiEntityService: EmojiEntityService;
	let driveService: DriveService;
	let roleService: RoleService;
	let discussionService: ExpressionDiscussionService;
	let notificationService: NotificationService;

	beforeAll(async () => {
		const app = await Test.createTestingModule({
			imports: [GlobalModule, CoreModule],
		}).compile();
		await app.init();
		db = app.get<DataSource>(DI.db);
		meta = app.get<MiMeta>(DI.meta);
		service = app.get(ExpressionReviewService);
		expressionPackService = app.get(ExpressionPackService);
		customEmojiService = app.get(CustomEmojiService);
		emojiEntityService = app.get(EmojiEntityService);
		driveService = app.get(DriveService);
		roleService = app.get(RoleService);
		discussionService = app.get(ExpressionDiscussionService);
		notificationService = app.get(NotificationService);
	});

	beforeEach(() => {
		vi.spyOn(notificationService, 'createNotification').mockResolvedValue(null);
	});

	afterEach(async () => {
		for (const entity of [MiExpressionReviewerRecord, MiExpressionDiscussionPost, MiExpressionCode, MiExpressionPackSubscription, MiExpressionPackVersionRead, MiExpressionPackVersionEmoji, MiExpressionPackVersionItem]) {
			await db.getRepository(entity).createQueryBuilder().delete().execute();
		}
		await db.getRepository(MiExpressionPack).createQueryBuilder().update().set({ currentVersionId: null }).execute();
		for (const entity of [MiExpressionPackVersion, MiExpressionPack, MiEmoji, MiExpression, MiExpressionChecklistVersion, MiDriveFile, MiRoleAssignment, MiRole, MiUserProfile, MiUser]) {
			await db.getRepository(entity).createQueryBuilder().delete().execute();
		}
		await customEmojiService.localEmojisCache.refresh();
		await customEmojiService.refreshAutoSubscribedEmojiCodes();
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

	async function createFile(user: MiUser): Promise<MiDriveFile> {
		const id = genAidx(Date.now());
		await db.getRepository(MiDriveFile).insert({ id, userId: user.id, userHost: null, md5: secureRndstr(32), name: `${id}.png`, type: 'image/png', size: 1, storedInternal: true, url: `https://example.com/${id}.png`, accessKey: secureRndstr(16) });
		return await db.getRepository(MiDriveFile).findOneByOrFail({ id });
	}

	async function createChecklist() {
		return await db.getRepository(MiExpressionChecklistVersion).save({ id: genAidx(Date.now()), items: [{ id: 'item', text: 'item', kinds: ['emoji'] }] });
	}

	const creatorPolicies = { canCreateExpressionPack: true, expressionPackDraftLimit: 2, emojiEachExpressionPackVersionsLimit: 10 };

	async function setup() {
		await createChecklist();
		const owner = await createUser(creatorPolicies);
		const pack = await service.createPack(owner, { name: 'pack', description: null });
		const file = await createFile(owner);
		const version = await service.createDraft(owner, pack.id, [{ fileId: file.id, code: 'foo', name: 'foo' }]);
		return { owner, pack, file, version };
	}

	const met = [{ itemId: 'item', met: true, expressionIds: [] }];
	const unmet = [{ itemId: 'item', met: false, expressionIds: [] }];

	async function heartsOf(versionId: string) {
		const checklist = await service.getCurrentChecklist();
		return (await discussionService.hearts(db, { versionId }, checklist!.id, [])).length;
	}

	async function statusOf(versionId: string) {
		return (await db.getRepository(MiExpressionPackVersion).findOneByOrFail({ id: versionId })).status;
	}

	test('チェックリストが無いあいだはパックを作れない', async () => {
		const owner = await createUser(creatorPolicies);
		await expect(service.createPack(owner, { name: 'pack', description: null })).rejects.toThrow(ExpressionReviewService.NoChecklistError);
	});

	test('新しい版は作業中から始まり、作業中の版にはハートが付かない', async () => {
		const { version } = await setup();
		const reviewer = await createUser({ canReviewExpressionPack: true });

		expect(version.status).toBe('wip');
		await expect(service.review(reviewer, version.id, met, null)).rejects.toThrow(ExpressionReviewService.InvalidStatusError);
	});

	test('下書きの上限は作業中と審査待ちの合計で数え、同じパックの置き換えは数えない', async () => {
		const { owner, pack, file, version } = await setup();
		const pack2 = await service.createPack(owner, { name: 'pack2', description: null });
		const pack3 = await service.createPack(owner, { name: 'pack3', description: null });
		const v2 = await service.createDraft(owner, pack2.id, [{ fileId: file.id, code: 'bar', name: 'bar' }]);
		await service.submit(owner, v2.id);

		await expect(service.createDraft(owner, pack3.id, [{ fileId: file.id, code: 'baz', name: 'baz' }])).rejects.toThrow(ExpressionReviewService.TooManyDraftsError);
		await service.submit(owner, version.id);
		const replaced = await service.createDraft(owner, pack.id, [{ fileId: file.id, code: 'foo', name: 'foo' }]);
		expect(replaced.number).toBe(2);
	});

	test('作業中の版を直しても番号も経緯も増えず、外した絵文字は消える', async () => {
		const { owner, pack, version } = await setup();
		const [foo] = await db.getRepository(MiExpressionPackVersionItem).findBy({ versionId: version.id });
		const file2 = await createFile(owner);
		await service.createDraft(owner, pack.id, [{ expressionId: foo.expressionId, code: 'foo', name: 'foo' }, { fileId: file2.id, code: 'bar', name: 'bar' }]);
		const items = await db.getRepository(MiExpressionPackVersionItem).findBy({ versionId: version.id });
		const barId = items.find(x => x.expressionId !== foo.expressionId)!.expressionId;

		const edited = await service.createDraft(owner, pack.id, [{ expressionId: foo.expressionId, code: 'foo', name: 'foo2' }]);

		expect(edited.id).toBe(version.id);
		expect(edited.number).toBe(1);
		expect((await db.getRepository(MiExpressionPackVersionItem).findBy({ versionId: version.id })).map(x => x.name)).toEqual(['foo2']);
		expect(await db.getRepository(MiExpression).existsBy({ id: barId })).toBe(false);
		expect(await db.getRepository(MiEmoji).existsBy({ id: barId })).toBe(false);
		expect(await db.getRepository(MiExpression).existsBy({ id: foo.expressionId })).toBe(true);
		const events = await db.getRepository(MiExpressionDiscussionPost).findBy({ packId: pack.id, kind: 'event' });
		expect(events.map(x => x.event)).toEqual(['created']);
	});

	test('作業中の版を直すと、放置の期限は直した時点から測る', async () => {
		const { owner, pack, version } = await setup();
		const [foo] = await db.getRepository(MiExpressionPackVersionItem).findBy({ versionId: version.id });
		const period = meta.expressionGraveyardPeriodDays * 24 * 60 * 60 * 1000;
		await db.getRepository(MiExpressionPackVersion).update(version.id, { updatedAt: new Date(Date.now() - period - 1000) });

		await service.createDraft(owner, pack.id, [{ expressionId: foo.expressionId, code: 'foo', name: 'foo2' }]);
		await service.tick();
		expect(await statusOf(version.id)).toBe('wip');

		await service.tick(new Date(Date.now() + period + 1000));
		expect(await statusOf(version.id)).toBe('graveyard');
	});

	test('審査待ちの版を元にすると番号の増えた新しい版になり、元の版は置き換えられる', async () => {
		const { owner, pack, version } = await setup();
		const [foo] = await db.getRepository(MiExpressionPackVersionItem).findBy({ versionId: version.id });
		await service.submit(owner, version.id);

		const created = await service.createDraft(owner, pack.id, [{ expressionId: foo.expressionId, code: 'foo', name: 'foo' }]);

		expect(created.number).toBe(2);
		expect(await statusOf(version.id)).toBe('graveyard');
		expect(await db.getRepository(MiExpression).existsBy({ id: foo.expressionId })).toBe(true);
		const events = await db.getRepository(MiExpressionDiscussionPost).findBy({ packId: pack.id, kind: 'event' });
		expect(events.map(x => x.event).sort()).toEqual(['created', 'created', 'replaced', 'submitted']);
	});

	test('ハートは各人の最新のレビューで決まり、作業中に戻すとすべて外れる', async () => {
		const { owner, version } = await setup();
		const reviewer = await createUser({ canReviewExpressionPack: true });
		await service.submit(owner, version.id);

		await service.review(reviewer, version.id, unmet, null);
		expect(await heartsOf(version.id)).toBe(0);
		await service.review(reviewer, version.id, met, null);
		expect(await heartsOf(version.id)).toBe(1);

		await service.unsubmit(owner, version.id);
		expect(await statusOf(version.id)).toBe('wip');
		expect(await heartsOf(version.id)).toBe(0);
	});

	test('ノミネータの指摘で版のハートはすべて外れる', async () => {
		const { owner, version } = await setup();
		const reviewer = await createUser({ canReviewExpressionPack: true });
		const nominator = await createUser({ canNominateExpressionPack: true });
		await service.submit(owner, version.id);
		await service.review(reviewer, version.id, met, null);

		await service.review(nominator, version.id, unmet, null);

		expect(await heartsOf(version.id)).toBe(0);
	});

	test('持ち主のハートは数えず、足りればノミネートで猶予期間に入り、期間を過ぎると公開して画像をシステムに移す', async () => {
		const { owner, version, file } = await setup();
		const ownerReviewer = owner;
		await roleService.assign(owner.id, (await roleService.create({ name: 'r', description: '', target: 'manual', condFormula: { id: 'r', type: 'isLocal' }, isPublic: false, isModerator: false, isAdministrator: false, asBadge: false, canEditMembersByModerator: false, displayOrder: 0, policies: { canReviewExpressionPack: { useDefault: false, priority: 0, value: true } } })).id);
		(roleService as any).rolesCache.delete();
		(roleService as any).roleAssignmentByUserIdCache.delete(owner.id);
		const nominator = await createUser({ canNominateExpressionPack: true });
		await service.submit(owner, version.id);
		await service.review(ownerReviewer, version.id, met, null);

		await expect(service.review(nominator, version.id, met, null)).rejects.toThrow(ExpressionReviewService.NotEnoughHeartsError);

		const reviewer = await createUser({ canReviewExpressionPack: true });
		await service.review(reviewer, version.id, met, null);
		await service.review(nominator, version.id, met, null);
		expect(await statusOf(version.id)).toBe('qualified');
		const platinumHearted = await db.getRepository(MiExpressionDiscussionPost).findOneByOrFail({ versionId: version.id, event: 'platinumHearted' });
		expect((await db.getRepository(MiExpressionDiscussionPost).findOneByOrFail({ id: platinumHearted.data?.reviewId as string })).kind).toBe('review');

		await service.tick(new Date(Date.now() + (meta.expressionQualifyPeriodHours + 1) * 60 * 60 * 1000));
		expect(await statusOf(version.id)).toBe('approved');
		expect((await db.getRepository(MiExpressionPack).findOneByOrFail({ id: version.packId })).currentVersionId).toBe(version.id);
		expect((await db.getRepository(MiDriveFile).findOneByOrFail({ id: file.id })).userId).toBeNull();
	});

	test('猶予期間中に失格にすると審査待ちに戻りハートが外れる', async () => {
		const { owner, version } = await setup();
		const reviewer = await createUser({ canReviewExpressionPack: true });
		const nominator = await createUser({ canNominateExpressionPack: true });
		await service.submit(owner, version.id);
		await service.review(reviewer, version.id, met, null);
		await service.review(nominator, version.id, met, null);

		await service.review(nominator, version.id, unmet, null);

		expect(await statusOf(version.id)).toBe('pending');
		expect(await heartsOf(version.id)).toBe(0);
	});

	test('チェックリストを改訂すると、猶予期間中の版は審査待ちに戻り、ハートが外れる', async () => {
		const { owner, version } = await setup();
		const reviewer = await createUser({ canReviewExpressionPack: true });
		const nominator = await createUser({ canNominateExpressionPack: true });
		await service.submit(owner, version.id);
		await service.review(reviewer, version.id, met, null);
		await service.review(nominator, version.id, met, null);

		await service.reviseChecklist(nominator, [{ id: 'item', text: 'item2', kinds: ['emoji'] }]);

		expect(await statusOf(version.id)).toBe('pending');
		expect(await heartsOf(version.id)).toBe(0);
	});

	test('更新されないまま期間を過ぎた下書きは放置になる', async () => {
		const { version } = await setup();

		await service.tick(new Date(Date.now() + (meta.expressionGraveyardPeriodDays + 1) * 24 * 60 * 60 * 1000));

		expect(await statusOf(version.id)).toBe('graveyard');
	});

	test('公開までは画像を消せない', async () => {
		const { file } = await setup();

		expect(await driveService.isLockedByExpression(file.id)).toBe(true);
	});

	test('公開した版の code はフォローしている利用者に割り当てる', async () => {
		const { owner, pack, version } = await setup();
		const reviewer = await createUser({ canReviewExpressionPack: true });
		const nominator = await createUser({ canNominateExpressionPack: true });
		await service.submit(owner, version.id);
		await service.review(reviewer, version.id, met, null);
		await service.review(nominator, version.id, met, null);
		await db.getRepository(MiExpressionPackVersion).update(version.id, { statusChangedAt: new Date(0) });
		await service.tick();

		const follower = await createUser();
		await expressionPackService.subscribe(follower.id, pack.id);

		const [emoji] = await db.getRepository(MiExpressionPackVersionEmoji).findBy({ versionId: version.id });
		expect(await customEmojiService.resolveEmojiCodes(follower.id, ['foo'])).toEqual({ foo: emoji.emojiId });
	});

	test('ノミネータが判断した時点で、レビュワーの版への判断を記録し、κ と件数をロールの条件に使える', async () => {
		const { owner, pack, file, version } = await setup();
		const hearter = await createUser({ canReviewExpressionPack: true });
		const issuer = await createUser({ canReviewExpressionPack: true });
		const nominator = await createUser({ canNominateExpressionPack: true });
		await service.submit(owner, version.id);
		await service.review(hearter, version.id, met, null);
		await service.review(issuer, version.id, unmet, null);
		await service.review(nominator, version.id, unmet, null);

		const v2 = await service.createDraft(owner, pack.id, [{ fileId: file.id, code: 'foo', name: 'foo' }]);
		await service.submit(owner, v2.id);
		await service.review(hearter, v2.id, met, null);
		await service.review(nominator, v2.id, met, null);

		const records = await db.getRepository(MiExpressionReviewerRecord).find();
		expect(Object.fromEntries(records.map(r => [r.userId, r.history]))).toEqual({
			[hearter.id]: 'ab',
			[issuer.id]: 'd',
		});

		const role = await roleService.create({
			name: 'kappa',
			description: '',
			target: 'conditional',
			condFormula: { id: 'k', type: 'and', values: [
				{ id: 'k1', type: 'expressionReviewKappaMoreThanOrEq', alpha: 0.01, value: 0.5 },
				{ id: 'k2', type: 'expressionReviewCountMoreThanOrEq', value: 2 },
			] },
			isPublic: false,
			isModerator: false,
			isAdministrator: false,
			asBadge: false,
			canEditMembersByModerator: false,
			displayOrder: 0,
			policies: {},
		});
		(roleService as any).rolesCache.delete();

		const hearterRoles = await roleService.getUserRoles(hearter.id);
		const issuerRoles = await roleService.getUserRoles(issuer.id);
		const members = (await roleService.getRoleAssigns(role.id) ?? []).map(x => x.userId);

		expect(hearterRoles.some(r => r.id === role.id)).toBe(false);
		expect(issuerRoles.some(r => r.id === role.id)).toBe(false);
		expect(members).toEqual([]);

		await db.getRepository(MiExpressionReviewerRecord).update(hearter.id, { history: 'adad', count: 4 });
		(roleService as any).rolesCache.delete();
		expect((await roleService.getUserRoles(hearter.id)).some(r => r.id === role.id)).toBe(true);
		expect((await roleService.getRoleAssigns(role.id) ?? []).map(x => x.userId)).toEqual([hearter.id]);
	});

	async function publishVersion(owner: MiUser, versionId: string) {
		const reviewer = await createUser({ canReviewExpressionPack: true });
		const nominator = await createUser({ canNominateExpressionPack: true });
		await service.submit(owner, versionId);
		await service.review(reviewer, versionId, met, null);
		await service.review(nominator, versionId, met, null);
		await db.getRepository(MiExpressionPackVersion).update(versionId, { statusChangedAt: new Date(0) });
		await service.tick();
	}

	test('公開済みの版を差し戻すと、パックの現在の版は差し戻されていない最新の公開済みの版に戻る', async () => {
		const { owner, pack, version } = await setup();
		await publishVersion(owner, version.id);
		const file2 = await createFile(owner);
		const v2 = await service.createDraft(owner, pack.id, [{ fileId: file2.id, code: 'bar', name: 'bar' }]);
		await publishVersion(owner, v2.id);
		const moderator = await createUser();

		await service.withdraw(moderator, v2.id);

		expect(await statusOf(v2.id)).toBe('graveyard');
		expect((await db.getRepository(MiExpressionPack).findOneByOrFail({ id: pack.id })).currentVersionId).toBe(version.id);
	});

	describe('changeStatus', () => {
		test('approved → graveyard → approved', async () => {
			const { owner, pack, version } = await setup();
			await publishVersion(owner, version.id);
			const file2 = await createFile(owner);
			const v2 = await service.createDraft(owner, pack.id, [{ fileId: file2.id, code: 'bar', name: 'bar' }]);
			await publishVersion(owner, v2.id);
			const approvedAt = (await db.getRepository(MiExpressionPackVersion).findOneByOrFail({ id: v2.id })).approvedAt;
			const moderator = await createUser();

			await service.changeStatus(moderator, v2.id, 'graveyard');
			expect(await statusOf(v2.id)).toBe('graveyard');
			expect((await db.getRepository(MiExpressionPack).findOneByOrFail({ id: pack.id })).currentVersionId).toBe(version.id);

			await service.changeStatus(moderator, v2.id, 'approved');
			expect(await statusOf(v2.id)).toBe('approved');
			expect((await db.getRepository(MiExpressionPackVersion).findOneByOrFail({ id: v2.id })).approvedAt).toEqual(approvedAt);
			expect((await db.getRepository(MiExpressionPack).findOneByOrFail({ id: pack.id })).currentVersionId).toBe(v2.id);
			const events = await db.getRepository(MiExpressionDiscussionPost).find({ where: { versionId: v2.id, event: 'statusChanged' }, order: { id: 'ASC' } });
			expect(events.map(x => x.data)).toEqual([{ from: 'approved', to: 'graveyard' }, { from: 'graveyard', to: 'approved' }]);
			expect(events.every(x => x.userId === moderator.id)).toBe(true);
		});

		test('graveyard(period) → wip', async () => {
			const { version } = await setup();
			const later = Date.now() + (meta.expressionGraveyardPeriodDays + 1) * 24 * 60 * 60 * 1000;
			await service.tick(new Date(later));
			expect(await statusOf(version.id)).toBe('graveyard');

			await service.changeStatus(await createUser(), version.id, 'wip');
			await service.tick();

			expect(await statusOf(version.id)).toBe('wip');
		});

		test('wip → qualified → (tick) approved', async () => {
			const { version, file } = await setup();
			const moderator = await createUser();

			await service.changeStatus(moderator, version.id, 'qualified');
			expect((await db.getRepository(MiExpressionPackVersion).findOneByOrFail({ id: version.id })).nominatorId).toBe(moderator.id);
			await service.tick(new Date(Date.now() + (meta.expressionQualifyPeriodHours + 1) * 60 * 60 * 1000));

			expect(await statusOf(version.id)).toBe('approved');
			expect((await db.getRepository(MiExpressionPack).findOneByOrFail({ id: version.packId })).currentVersionId).toBe(version.id);
			expect((await db.getRepository(MiDriveFile).findOneByOrFail({ id: file.id })).userId).toBeNull();
		});

		test('qualified → pending', async () => {
			const { version } = await setup();
			const moderator = await createUser();
			await service.changeStatus(moderator, version.id, 'qualified');

			await service.changeStatus(moderator, version.id, 'pending');

			expect(await statusOf(version.id)).toBe('pending');
			expect((await db.getRepository(MiExpressionPackVersion).findOneByOrFail({ id: version.id })).nominatorId).toBeNull();
		});

		test('wip → approved', async () => {
			const { version, file } = await setup();

			await service.changeStatus(await createUser(), version.id, 'approved');

			expect(await statusOf(version.id)).toBe('approved');
			expect((await db.getRepository(MiExpressionPack).findOneByOrFail({ id: version.packId })).currentVersionId).toBe(version.id);
			expect((await db.getRepository(MiDriveFile).findOneByOrFail({ id: file.id })).userId).toBeNull();
		});

		test('graveyard(revoke) → approved', async () => {
			const { owner, version } = await setup();
			await publishVersion(owner, version.id);
			const [item] = await db.getRepository(MiExpressionPackVersionItem).findBy({ versionId: version.id });
			const moderator = await createUser();
			await service.revoke(moderator, item.expressionId);

			await service.changeStatus(moderator, version.id, 'approved');

			expect(await statusOf(version.id)).toBe('approved');
			expect((await db.getRepository(MiExpressionPack).findOneByOrFail({ id: version.packId })).currentVersionId).toBe(version.id);
		});

		test('same status', async () => {
			const { version } = await setup();

			await service.changeStatus(await createUser(), version.id, 'wip');

			expect(await db.getRepository(MiExpressionDiscussionPost).countBy({ versionId: version.id, event: 'statusChanged' })).toBe(0);
		});
	});

	describe('moderator', () => {
		test('createPack / createDraft / updatePack / submit / unsubmit (others\' pack)', async () => {
			const { pack, version } = await setup();
			const moderator = await createUser({}, true);

			const own = await service.createPack(moderator, { name: 'own', description: null });
			expect(own.userId).toBe(moderator.id);

			await service.updatePack(moderator, pack.id, { name: 'renamed' });
			expect((await db.getRepository(MiExpressionPack).findOneByOrFail({ id: pack.id })).name).toBe('renamed');

			const items: { fileId: string; code: string; name: string }[] = [];
			for (let i = 0; i <= creatorPolicies.emojiEachExpressionPackVersionsLimit; i++) {
				items.push({ fileId: (await createFile(moderator)).id, code: `m${i}`, name: `m${i}` });
			}
			await service.createDraft(moderator, pack.id, items);
			expect(await db.getRepository(MiExpressionPackVersionItem).countBy({ versionId: version.id })).toBe(items.length);

			await service.submit(moderator, version.id);
			expect(await statusOf(version.id)).toBe('pending');
			await service.unsubmit(moderator, version.id);
			expect(await statusOf(version.id)).toBe('wip');
		});

		test('review → qualified (hearts 0)', async () => {
			const { owner, version, file } = await setup();
			const moderator = await createUser({}, true);
			await service.submit(owner, version.id);

			await service.review(moderator, version.id, met, null);

			expect(await statusOf(version.id)).toBe('qualified');
			await service.tick(new Date(Date.now() + (meta.expressionQualifyPeriodHours + 1) * 60 * 60 * 1000));
			expect(await statusOf(version.id)).toBe('approved');
			expect((await db.getRepository(MiDriveFile).findOneByOrFail({ id: file.id })).userId).toBeNull();
		});

		test('hasUnreadExpressionPack', async () => {
			const { owner, version } = await setup();
			const moderator = await createUser({}, true);

			await service.submit(owner, version.id);

			expect(await discussionService.hasUnreadExpressionPack(moderator.id)).toBe(true);
		});
	});

	describe('hasUnreadExpressionPack', () => {
		test('submitted → read → qualified → disqualified', async () => {
			const { owner, version } = await setup();
			const reviewer = await createUser({ canReviewExpressionPack: true });
			const nominator = await createUser({ canNominateExpressionPack: true });
			expect(await discussionService.hasUnreadExpressionPack(reviewer.id)).toBe(false);

			await service.submit(owner, version.id);
			expect(await discussionService.hasUnreadExpressionPack(reviewer.id)).toBe(true);
			expect(await discussionService.hasUnreadExpressionPack(nominator.id)).toBe(true);

			await discussionService.readVersion(reviewer.id, version.id);
			expect(await discussionService.hasUnreadExpressionPack(reviewer.id)).toBe(false);
			expect(await discussionService.hasUnreadExpressionPack(nominator.id)).toBe(true);

			await service.review(reviewer, version.id, met, null);
			await service.review(nominator, version.id, met, null);
			expect(await discussionService.hasUnreadExpressionPack(nominator.id)).toBe(false);

			await service.review(nominator, version.id, unmet, null);
			expect(await statusOf(version.id)).toBe('pending');
			expect(await discussionService.hasUnreadExpressionPack(reviewer.id)).toBe(true);
		});

		test('owner / no review policy', async () => {
			await createChecklist();
			const owner = await createUser({ ...creatorPolicies, canReviewExpressionPack: true });
			const pack = await service.createPack(owner, { name: 'pack', description: null });
			const file = await createFile(owner);
			const version = await service.createDraft(owner, pack.id, [{ fileId: file.id, code: 'foo', name: 'foo' }]);
			const user = await createUser();

			await service.submit(owner, version.id);

			expect(await discussionService.hasUnreadExpressionPack(owner.id)).toBe(false);
			expect(await discussionService.hasUnreadExpressionPack(user.id)).toBe(false);
		});
	});

	test('表示を妨げる差し戻しは、その絵文字を含む公開済みの版を差し戻し、公開されていない版を放置にする', async () => {
		const { owner, pack, version } = await setup();
		await publishVersion(owner, version.id);
		const [item] = await db.getRepository(MiExpressionPackVersionItem).findBy({ versionId: version.id });
		const v2 = await service.createDraft(owner, pack.id, [{ expressionId: item.expressionId, code: 'foo', name: 'foo' }]);
		const moderator = await createUser();

		await service.revoke(moderator, item.expressionId);

		expect(await statusOf(version.id)).toBe('graveyard');
		expect(await statusOf(v2.id)).toBe('graveyard');
		expect((await db.getRepository(MiExpression).findOneByOrFail({ id: item.expressionId })).revokedAt).not.toBeNull();
		expect((await db.getRepository(MiExpressionPack).findOneByOrFail({ id: pack.id })).currentVersionId).toBeNull();
	});

	test('持ち主のアカウントを消すときは、公開されていない版を放置にして画像のロックを外す', async () => {
		const { owner, file, version } = await setup();

		await service.graveyardAllOf(owner.id);

		expect(await statusOf(version.id)).toBe('graveyard');
		expect(await driveService.isLockedByExpression(file.id)).toBe(false);
	});

	test('物理的な削除は表示を止めたうえで、絵文字の中身と画像を消す', async () => {
		const { owner, file, version } = await setup();
		await publishVersion(owner, version.id);
		const [item] = await db.getRepository(MiExpressionPackVersionItem).findBy({ versionId: version.id });
		const moderator = await createUser();

		await service.delete(moderator, item.expressionId);

		expect(await statusOf(version.id)).toBe('graveyard');
		expect(await db.getRepository(MiEmoji).existsBy({ id: item.expressionId })).toBe(false);
		expect((await db.getRepository(MiExpression).findOneByOrFail({ id: item.expressionId })).revokedAt).not.toBeNull();
		expect(await db.getRepository(MiDriveFile).existsBy({ id: file.id })).toBe(false);
	});

	describe('管理画面からの編集', () => {
		async function published() {
			const { owner, pack, file, version } = await setup();
			await publishVersion(owner, version.id);
			const [item] = await db.getRepository(MiExpressionPackVersionItem).findBy({ versionId: version.id });
			return { owner, pack, file, version, emojiId: item.expressionId };
		}

		test('名前を変えると現在の版の code を変え、フォローしている利用者の code も付け直す。絵文字そのものの名前は変えない', async () => {
			const { pack, version, emojiId } = await published();
			const follower = await createUser();
			await expressionPackService.subscribe(follower.id, pack.id);
			const moderator = await createUser();

			expect(await customEmojiService.update({ id: emojiId, name: 'bar' }, moderator)).toBeNull();

			expect((await db.getRepository(MiExpressionPackVersionEmoji).findOneByOrFail({ versionId: version.id, emojiId })).code).toBe('bar');
			expect((await db.getRepository(MiEmoji).findOneByOrFail({ id: emojiId })).name).toBe(`_${emojiId}`);
			expect(await customEmojiService.resolveEmojiCodes(follower.id, ['foo', 'bar'])).toEqual({ bar: emojiId });
		});

		test('パックの code として使えない名前や、同じ版のほかの code には変えられない', async () => {
			await createChecklist();
			const owner = await createUser(creatorPolicies);
			const pack = await service.createPack(owner, { name: 'pack', description: null });
			const version = await service.createDraft(owner, pack.id, [
				{ fileId: (await createFile(owner)).id, code: 'foo', name: 'foo' },
				{ fileId: (await createFile(owner)).id, code: 'bar', name: 'bar' },
			]);
			await publishVersion(owner, version.id);
			const foo = await db.getRepository(MiExpressionPackVersionEmoji).findOneByOrFail({ versionId: version.id, code: 'foo' });

			expect(await customEmojiService.update({ id: foo.emojiId, name: '_foo' })).toBe('INVALID_EXPRESSION_CODE');
			expect(await customEmojiService.update({ id: foo.emojiId, name: 'foo_2' })).toBe('INVALID_EXPRESSION_CODE');
			expect(await customEmojiService.update({ id: foo.emojiId, name: 'bar' })).toBe('SAME_NAME_EMOJI_EXISTS');
		});

		test('カテゴリはパックそのものなので変えられない。現在の版に載っていない絵文字は中身を変えられないが、フラグは変えられる', async () => {
			const { owner, version } = await setup();
			const [item] = await db.getRepository(MiExpressionPackVersionItem).findBy({ versionId: version.id });

			expect(await customEmojiService.update({ id: item.expressionId, name: 'bar' })).toBe('EXPRESSION_NOT_IN_CURRENT_VERSION');
			expect(await customEmojiService.update({ id: item.expressionId, isSensitive: true })).toBeNull();
			expect((await db.getRepository(MiEmoji).findOneByOrFail({ id: item.expressionId })).isSensitive).toBe(true);

			await publishVersion(owner, version.id);

			expect(await customEmojiService.update({ id: item.expressionId, category: 'other' })).toBe('EXPRESSION_CATEGORY_IS_PACK');
			expect(await customEmojiService.setCategoryBulk([item.expressionId], 'other')).toBe('EXPRESSION_CATEGORY_IS_PACK');
			expect(await customEmojiService.update({ id: item.expressionId, category: 'pack' })).toBeNull();
		});

		test('エイリアスとライセンスの一括変更は現在の版に反映する', async () => {
			const { version, emojiId } = await published();

			expect(await customEmojiService.setAliasesBulk([emojiId], ['x'])).toBeNull();
			expect(await customEmojiService.setLicenseBulk([emojiId], 'CC0')).toBeNull();

			expect((await db.getRepository(MiExpressionPackVersionEmoji).findOneByOrFail({ versionId: version.id, emojiId })).aliases).toEqual(['x']);
			expect((await db.getRepository(MiExpressionPackVersionItem).findOneByOrFail({ versionId: version.id, expressionId: emojiId })).license).toBe('CC0');
		});

		test('消すときは版を差し戻したうえで、絵文字と画像を消す', async () => {
			const { file, version, emojiId } = await published();
			const moderator = await createUser();

			await customEmojiService.delete(emojiId, moderator);

			expect(await statusOf(version.id)).toBe('graveyard');
			expect(await db.getRepository(MiEmoji).existsBy({ id: emojiId })).toBe(false);
			expect(await db.getRepository(MiDriveFile).existsBy({ id: file.id })).toBe(false);
		});

		test('一覧ではパックの code とパック名を見せ、それで探せる', async () => {
			const { owner, pack, version, emojiId } = await published();

			const result = await customEmojiService.fetchEmojis({ query: { name: 'foo', category: 'pack' } });
			expect(result.emojis.map(x => x.id)).toEqual([emojiId]);
			expect((await customEmojiService.fetchEmojis({ query: { name: emojiId } })).emojis).toEqual([]);

			const [admin] = await emojiEntityService.packDetailedAdminMany(result.emojis);
			expect(admin).toMatchObject({
				name: 'foo',
				category: 'pack',
				userPack: { id: pack.id, name: 'pack', userId: owner.id, versionId: version.id, versionStatus: 'approved', isCurrentVersion: true, isRevoked: false },
			});
			const [detailed] = await emojiEntityService.packDetailedForModerationMany(result.emojis);
			expect(detailed).toMatchObject({ name: 'foo', category: 'pack', userPack: { id: pack.id } });
		});
	});
});

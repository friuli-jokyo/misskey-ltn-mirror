/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

process.env.NODE_ENV = 'test';

import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { GlobalModule } from '@/GlobalModule.js';
import { CoreModule } from '@/core/CoreModule.js';
import { DI } from '@/di-symbols.js';
import { ExpressionDiscussionService } from '@/core/ExpressionDiscussionService.js';
import { RoleService } from '@/core/RoleService.js';
import { genAidx } from '@/misc/id/aidx.js';
import { secureRndstr } from '@/misc/secure-rndstr.js';
import { MiExpressionPack } from '@/models/ExpressionPack.js';
import { MiExpressionPackVersion } from '@/models/ExpressionPackVersion.js';
import { MiExpressionRequestRegulation, MiExpressionRequestRegulationVersion } from '@/models/ExpressionRequest.js';
import { MiExpressionDiscussionPost } from '@/models/ExpressionDiscussion.js';
import { MiRole } from '@/models/Role.js';
import { MiRoleAssignment } from '@/models/RoleAssignment.js';
import { MiUser } from '@/models/User.js';
import { MiUserProfile } from '@/models/UserProfile.js';

describe('ExpressionDiscussionService', () => {
	let db: DataSource;
	let service: ExpressionDiscussionService;
	let roleService: RoleService;
	let seq = 0;

	beforeAll(async () => {
		const app = await Test.createTestingModule({
			imports: [GlobalModule, CoreModule],
		}).compile();
		await app.init();
		db = app.get<DataSource>(DI.db);
		service = app.get(ExpressionDiscussionService);
		roleService = app.get(RoleService);
	});

	afterEach(async () => {
		for (const entity of [MiExpressionDiscussionPost, MiExpressionPackVersion, MiExpressionPack, MiExpressionRequestRegulationVersion, MiExpressionRequestRegulation, MiRoleAssignment, MiRole, MiUserProfile, MiUser]) {
			await db.getRepository(entity).createQueryBuilder().delete().execute();
		}
	});

	function nextId(): string {
		return genAidx(Date.now() - 100_000 + 10 * seq++);
	}

	async function createUser(policies: Record<string, unknown> = {}): Promise<MiUser> {
		const un = secureRndstr(16);
		const id = nextId();
		await db.getRepository(MiUser).insert({ id, username: un, usernameLower: un });
		await db.getRepository(MiUserProfile).insert({ userId: id });
		if (Object.keys(policies).length > 0) {
			const role = await roleService.create({
				name: un,
				description: '',
				target: 'manual',
				condFormula: { id: un, type: 'isLocal' },
				isPublic: false,
				isModerator: false,
				isAdministrator: false,
				asBadge: false,
				canEditMembersByModerator: false,
				displayOrder: 0,
				policies: Object.fromEntries(Object.entries(policies).map(([k, v]) => [k, { useDefault: false, priority: 0, value: v }])),
			});
			await roleService.assign(id, role.id);
			(roleService as any).rolesCache.delete();
			(roleService as any).roleAssignmentByUserIdCache.delete(id);
		}
		return await db.getRepository(MiUser).findOneByOrFail({ id });
	}

	async function setup() {
		const owner = await createUser();
		const reviewer = await createUser({ canReviewExpressionPack: true });
		const requester = await createUser({ canRequestExpressionPack: true });
		const packId = nextId();
		await db.getRepository(MiExpressionPack).insert({ id: packId, userId: owner.id, name: 'p' });
		const versionId = nextId();
		await db.getRepository(MiExpressionPackVersion).insert({ id: versionId, packId, number: 1, status: 'pending', statusChangedAt: new Date(), updatedAt: new Date() });
		const regulationId = nextId();
		await db.getRepository(MiExpressionRequestRegulation).insert({ id: regulationId, userId: owner.id, name: 'r' });
		const regulationVersionId = nextId();
		await db.getRepository(MiExpressionRequestRegulationVersion).insert({ id: regulationVersionId, regulationId, number: 1, items: [], reviewMode: 'public', abandonPeriodDays: null });
		await db.getRepository(MiExpressionRequestRegulation).update(regulationId, { currentVersionId: regulationVersionId });
		return { owner, reviewer, requester, packId, versionId, regulationVersionId };
	}

	async function post(values: Partial<MiExpressionDiscussionPost>): Promise<string> {
		const id = nextId();
		await db.getRepository(MiExpressionDiscussionPost).insert({ id, kind: 'comment', ...values });
		return id;
	}

	test('最上段の投稿を新しい順に返し、その下に連なる投稿を深さによらずすべて返す', async () => {
		const { owner, reviewer, requester, packId, versionId, regulationVersionId } = await setup();
		const submitted = await post({ packId, userId: owner.id, kind: 'event', versionId, event: 'submitted' });
		await post({ packId, userId: reviewer.id, kind: 'event', versionId, event: 'judged' });
		const review = await post({ packId, userId: reviewer.id, kind: 'review', versionId, listVersionId: nextId(), judgements: [{ itemId: 'item', met: false, expressionIds: [] }] });
		const request = await post({ packId, userId: requester.id, kind: 'request', listVersionId: regulationVersionId, requestStatus: 'pending', updatedAt: new Date(), text: 'please' });
		const adopted = await post({ packId, userId: owner.id, parentId: request, kind: 'event', event: 'platinumHearted' });

		const comment = await service.comment(requester, packId, 'hello', null);
		const reply = await service.comment(owner, packId, 'fixed', review);
		const replyToReply = await service.comment(reviewer, packId, 'thanks', reply.id);
		const replyToEvent = await service.comment(requester, packId, 'yay', adopted);

		const timeline = await service.timeline(reviewer, packId, { limit: 10 });
		expect(timeline.map(x => x.id)).toEqual([comment.id, request, review, submitted, adopted, reply.id, replyToReply.id, replyToEvent.id]);
		expect(timeline.find(x => x.id === replyToReply.id)?.parentId).toBe(reply.id);
	});

	test('中身を消したレビューはハートに数えず、行と返信は残る', async () => {
		const { owner, reviewer, packId, versionId } = await setup();
		const listVersionId = nextId();
		const review = await post({ packId, userId: reviewer.id, kind: 'review', versionId, listVersionId, judgements: [{ itemId: 'item', met: true, expressionIds: [] }], text: 'ok' });
		const reply = await service.comment(owner, packId, 'thanks', review);
		expect(await service.hearts(db, { versionId }, listVersionId, [])).toEqual([reviewer.id]);

		await service.delete(review);

		expect(await service.hearts(db, { versionId }, listVersionId, [])).toEqual([]);
		const timeline = await service.timeline(owner, packId, { limit: 10 });
		expect(timeline.map(x => [x.id, x.isDeleted, x.text])).toEqual([[review, true, null], [reply.id, false, 'thanks']]);
	});

	test('別のパックの投稿には返信できない', async () => {
		const { owner, packId } = await setup();
		const otherPackId = nextId();
		await db.getRepository(MiExpressionPack).insert({ id: otherPackId, userId: owner.id, name: 'q' });
		const other = await post({ packId: otherPackId, userId: owner.id, text: 'x' });

		await expect(service.comment(owner, packId, 'hi', other)).rejects.toThrow(ExpressionDiscussionService.InvalidParentError);
	});

	test('持ち主・レビュワー・リクエストできる人だけが見られる', async () => {
		const { requester, packId } = await setup();
		const passerby = await createUser();

		await expect(service.timeline(requester, packId, { limit: 10 })).resolves.toEqual([]);
		await expect(service.timeline(passerby, packId, { limit: 10 })).rejects.toThrow(ExpressionDiscussionService.NoSuchPackError);
		await expect(service.comment(passerby, packId, 'hi', null)).rejects.toThrow(ExpressionDiscussionService.NoSuchPackError);
	});
});

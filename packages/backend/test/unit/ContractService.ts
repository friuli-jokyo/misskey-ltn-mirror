/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

process.env.NODE_ENV = 'test';

import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { Test } from '@nestjs/testing';
import { GlobalModule } from '@/GlobalModule.js';
import { CoreModule } from '@/core/CoreModule.js';
import { DI } from '@/di-symbols.js';
import { ContractService } from '@/core/ContractService.js';
import { genAidx } from '@/misc/id/aidx.js';
import { secureRndstr } from '@/misc/secure-rndstr.js';
import type { ContractVersionsRepository, MiUser, RoleAssignmentsRepository, RolesRepository, UsersRepository } from '@/models/_.js';

describe('ContractService', () => {
	let service: ContractService;
	let usersRepository: UsersRepository;
	let rolesRepository: RolesRepository;
	let roleAssignmentsRepository: RoleAssignmentsRepository;
	let contractVersionsRepository: ContractVersionsRepository;

	async function createUser(): Promise<MiUser> {
		const un = secureRndstr(16);
		const x = await usersRepository.insert({ id: genAidx(Date.now()), username: un, usernameLower: un });
		return await usersRepository.findOneByOrFail(x.identifiers[0]);
	}

	beforeAll(async () => {
		const app = await Test.createTestingModule({
			imports: [GlobalModule, CoreModule],
		}).compile();
		service = app.get<ContractService>(ContractService);
		usersRepository = app.get(DI.usersRepository);
		rolesRepository = app.get(DI.rolesRepository);
		roleAssignmentsRepository = app.get(DI.roleAssignmentsRepository);
		contractVersionsRepository = app.get(DI.contractVersionsRepository);
	});

	afterEach(async () => {
		await roleAssignmentsRepository.createQueryBuilder().delete().execute();
		await contractVersionsRepository.createQueryBuilder().delete().execute();
		await rolesRepository.createQueryBuilder().delete().execute();
		await usersRepository.createQueryBuilder().delete().execute();
	});

	test('版を作ると、ポリシーを持たない手動のロールが一緒にできる', async () => {
		const admin = await createUser();

		const contract = await service.create('expressionCreator', { title: 'v1', text: 'text' }, admin);

		const role = await rolesRepository.findOneByOrFail({ id: contract.roleId });
		expect(role.target).toBe('manual');
		expect(role.policies).toEqual({});
		expect(role.isPublic).toBe(false);
	});

	test('同意すると版のロールが付き、同意した利用者がいる版は変えられない', async () => {
		const admin = await createUser();
		const alice = await createUser();
		const contract = await service.create('expressionCreator', { title: 'v1', text: 'text' }, admin);

		await service.update(contract.id, { text: 'fixed' });
		await service.agree(alice.id, contract.id);

		expect(await service.hasAgreed(alice.id, contract)).toBe(true);
		await expect(service.update(contract.id, { text: 'changed' })).rejects.toThrow(ContractService.AlreadyAgreedByUsersError);
		await expect(service.agree(alice.id, contract.id)).rejects.toThrow(ContractService.AlreadyAgreedError);
		expect((await contractVersionsRepository.findOneByOrFail({ id: contract.id })).text).toBe('fixed');
	});

	test('同意できるのは最新の版だけ', async () => {
		const admin = await createUser();
		const alice = await createUser();
		const v1 = await service.create('expressionCreator', { title: 'v1', text: 'text' }, admin);
		const v2 = await service.create('expressionCreator', { title: 'v2', text: 'text' }, admin);

		await expect(service.agree(alice.id, v1.id)).rejects.toThrow(ContractService.NotLatestError);
		await service.agree(alice.id, v2.id);
		expect((await service.getLatest('expressionCreator'))?.id).toBe(v2.id);
	});

	test('種類が違えば別のコントラクトとして最新の版を決める', async () => {
		const admin = await createUser();
		const a1 = await service.create('a', { title: 'a1', text: 'text' }, admin);
		const b1 = await service.create('b', { title: 'b1', text: 'text' }, admin);
		const a2 = await service.create('a', { title: 'a2', text: 'text' }, admin);

		expect((await service.getLatest('a'))?.id).toBe(a2.id);
		expect((await service.getLatest('b'))?.id).toBe(b1.id);
		expect(a1.id).not.toBe(a2.id);
	});
});

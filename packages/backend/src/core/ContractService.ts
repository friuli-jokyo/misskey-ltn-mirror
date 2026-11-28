/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { DI } from '@/di-symbols.js';
import { bindThis } from '@/decorators.js';
import { IdService } from '@/core/IdService.js';
import { RoleService } from '@/core/RoleService.js';
import type { MiContractVersion } from '@/models/ContractVersion.js';
import type { ContractVersionsRepository, MiUser, RoleAssignmentsRepository } from '@/models/_.js';
import type { Packed } from '@/misc/json-schema.js';

@Injectable()
export class ContractService {
	public static NoSuchContractError = class extends Error {};
	public static AlreadyAgreedByUsersError = class extends Error {};
	public static NotLatestError = class extends Error {};
	public static AlreadyAgreedError = class extends Error {};

	constructor(
		@Inject(DI.contractVersionsRepository)
		private contractVersionsRepository: ContractVersionsRepository,

		@Inject(DI.roleAssignmentsRepository)
		private roleAssignmentsRepository: RoleAssignmentsRepository,

		private idService: IdService,
		private roleService: RoleService,
	) {
	}

	@bindThis
	public async create(kind: string, values: { title: string; text: string }, moderator: MiUser): Promise<MiContractVersion> {
		const role = await this.roleService.create({
			name: `${values.title}`,
			description: '',
			color: null,
			iconUrl: null,
			target: 'manual',
			condFormula: { id: this.idService.gen(), type: 'isLocal' },
			isPublic: false,
			isModerator: false,
			isAdministrator: false,
			isExplorable: false,
			asBadge: false,
			preserveAssignmentOnMoveAccount: true,
			canEditMembersByModerator: false,
			displayOrder: 0,
			tags: ['contract'],
			policies: {},
		}, moderator);

		return await this.contractVersionsRepository.insertOne({
			id: this.idService.gen(),
			kind,
			roleId: role.id,
			title: values.title,
			text: values.text,
		});
	}

	@bindThis
	public async update(id: MiContractVersion['id'], values: { title?: string; text?: string }): Promise<void> {
		const contract = await this.contractVersionsRepository.findOneBy({ id });
		if (contract == null) throw new ContractService.NoSuchContractError();
		if (await this.roleAssignmentsRepository.existsBy({ roleId: contract.roleId })) throw new ContractService.AlreadyAgreedByUsersError();

		await this.contractVersionsRepository.update(contract.id, values);
	}

	@bindThis
	public async pack(contract: MiContractVersion, me?: { id: MiUser['id'] } | null): Promise<Packed<'ContractVersion'>> {
		return {
			id: contract.id,
			createdAt: this.idService.parse(contract.id).date.toISOString(),
			kind: contract.kind,
			roleId: contract.roleId,
			title: contract.title,
			text: contract.text,
			isAgreed: me != null ? await this.hasAgreed(me.id, contract) : undefined,
		};
	}

	@bindThis
	public async getLatest(kind: string): Promise<MiContractVersion | null> {
		return await this.contractVersionsRepository.findOne({
			where: { kind },
			order: { id: 'DESC' },
		});
	}

	@bindThis
	public async hasAgreed(userId: MiUser['id'], contract: MiContractVersion): Promise<boolean> {
		return await this.roleAssignmentsRepository.existsBy({ userId, roleId: contract.roleId });
	}

	@bindThis
	public async agree(userId: MiUser['id'], id: MiContractVersion['id']): Promise<void> {
		const contract = await this.contractVersionsRepository.findOneBy({ id });
		if (contract == null) throw new ContractService.NoSuchContractError();

		const latest = await this.getLatest(contract.kind);
		if (latest?.id !== contract.id) throw new ContractService.NotLatestError();

		try {
			await this.roleService.assign(userId, contract.roleId);
		} catch (e) {
			if (e instanceof RoleService.AlreadyAssignedError) throw new ContractService.AlreadyAgreedError();
			throw e;
		}
	}
}

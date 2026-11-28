/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ContractService } from '@/core/ContractService.js';
import type { ContractVersionsRepository } from '@/models/_.js';
import { DI } from '@/di-symbols.js';

export const meta = {
	tags: ['admin', 'contracts'],

	requireCredential: true,
	requireAdmin: true,
	kind: 'read:admin:roles',

	res: {
		type: 'array',
		optional: false, nullable: false,
		items: {
			type: 'object',
			optional: false, nullable: false,
			ref: 'ContractVersion',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		kind: { type: 'string', minLength: 1, maxLength: 32 },
	},
	required: [],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.contractVersionsRepository)
		private contractVersionsRepository: ContractVersionsRepository,

		private contractService: ContractService,
	) {
		super(meta, paramDef, async (ps) => {
			const contracts = await this.contractVersionsRepository.find({
				where: ps.kind != null ? { kind: ps.kind } : {},
				order: { id: 'DESC' },
			});
			return await Promise.all(contracts.map(contract => this.contractService.pack(contract)));
		});
	}
}

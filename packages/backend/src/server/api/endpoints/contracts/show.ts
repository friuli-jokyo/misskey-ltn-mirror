/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ContractService } from '@/core/ContractService.js';

export const meta = {
	tags: ['contracts'],

	requireCredential: false,

	kind: 'read:account',

	res: {
		type: 'object',
		optional: false, nullable: true,
		ref: 'ContractVersion',
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		kind: { type: 'string', minLength: 1, maxLength: 32 },
	},
	required: ['kind'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private contractService: ContractService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const contract = await this.contractService.getLatest(ps.kind);
			if (contract == null) return null;
			return await this.contractService.pack(contract, me);
		});
	}
}

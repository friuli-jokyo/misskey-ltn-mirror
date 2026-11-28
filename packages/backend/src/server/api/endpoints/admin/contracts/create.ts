/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ContractService } from '@/core/ContractService.js';

export const meta = {
	tags: ['admin', 'contracts'],

	requireCredential: true,
	requireAdmin: true,
	kind: 'write:admin:roles',

	res: {
		type: 'object',
		optional: false, nullable: false,
		ref: 'ContractVersion',
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		kind: { type: 'string', minLength: 1, maxLength: 32 },
		title: { type: 'string', minLength: 1, maxLength: 256 },
		text: { type: 'string', minLength: 1, maxLength: 65536 },
	},
	required: ['kind', 'title', 'text'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private contractService: ContractService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const contract = await this.contractService.create(ps.kind, { title: ps.title, text: ps.text }, me);
			return await this.contractService.pack(contract);
		});
	}
}

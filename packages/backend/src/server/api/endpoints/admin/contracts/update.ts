/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ContractService } from '@/core/ContractService.js';
import { ApiError } from '../../../error.js';

export const meta = {
	tags: ['admin', 'contracts'],

	requireCredential: true,
	requireAdmin: true,
	kind: 'write:admin:roles',

	errors: {
		noSuchContract: {
			message: 'No such contract.',
			code: 'NO_SUCH_CONTRACT',
			id: '2db981ac-c026-4ec2-9566-124313b793ed',
		},
		alreadyAgreed: {
			message: 'Some users have already agreed to this version.',
			code: 'ALREADY_AGREED',
			id: '20e1c4b1-5f5c-4b95-9266-e6cdde133936',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		contractVersionId: { type: 'string', format: 'misskey:id' },
		title: { type: 'string', minLength: 1, maxLength: 256 },
		text: { type: 'string', minLength: 1, maxLength: 65536 },
	},
	required: ['contractVersionId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private contractService: ContractService,
	) {
		super(meta, paramDef, async (ps) => {
			try {
				await this.contractService.update(ps.contractVersionId, { title: ps.title, text: ps.text });
			} catch (e) {
				if (e instanceof ContractService.NoSuchContractError) throw new ApiError(meta.errors.noSuchContract);
				if (e instanceof ContractService.AlreadyAgreedByUsersError) throw new ApiError(meta.errors.alreadyAgreed);
				throw e;
			}
		});
	}
}

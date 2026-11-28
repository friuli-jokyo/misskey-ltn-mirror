/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ContractService } from '@/core/ContractService.js';
import { ApiError } from '../../error.js';

export const meta = {
	tags: ['contracts'],

	requireCredential: true,

	kind: 'write:account',

	errors: {
		noSuchContract: {
			message: 'No such contract.',
			code: 'NO_SUCH_CONTRACT',
			id: '07d2f9f1-f53f-4978-928f-412cf6e36809',
		},
		notLatest: {
			message: 'Only the latest version can be agreed to.',
			code: 'NOT_LATEST',
			id: 'f77c3166-c197-4710-999a-52f4d04a7c06',
		},
		alreadyAgreed: {
			message: 'You have already agreed to this version.',
			code: 'ALREADY_AGREED',
			id: '46c019e0-06f8-4be2-841a-9a114747a1bc',
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		contractVersionId: { type: 'string', format: 'misskey:id' },
	},
	required: ['contractVersionId'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private contractService: ContractService,
	) {
		super(meta, paramDef, async (ps, me) => {
			try {
				await this.contractService.agree(me.id, ps.contractVersionId);
			} catch (e) {
				if (e instanceof ContractService.NoSuchContractError) throw new ApiError(meta.errors.noSuchContract);
				if (e instanceof ContractService.NotLatestError) throw new ApiError(meta.errors.notLatest);
				if (e instanceof ContractService.AlreadyAgreedError) throw new ApiError(meta.errors.alreadyAgreed);
				throw e;
			}
		});
	}
}

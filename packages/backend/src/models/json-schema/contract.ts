/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export const packedContractVersionSchema = {
	type: 'object',
	properties: {
		id: {
			type: 'string',
			optional: false, nullable: false,
			format: 'id',
		},
		createdAt: {
			type: 'string',
			optional: false, nullable: false,
			format: 'date-time',
		},
		kind: {
			type: 'string',
			optional: false, nullable: false,
		},
		roleId: {
			type: 'string',
			optional: false, nullable: false,
			format: 'id',
		},
		title: {
			type: 'string',
			optional: false, nullable: false,
		},
		text: {
			type: 'string',
			optional: false, nullable: false,
		},
		isAgreed: {
			type: 'boolean',
			optional: true, nullable: false,
		},
	},
} as const;

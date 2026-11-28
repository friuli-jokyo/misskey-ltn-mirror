/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export const packedExpressionPackEmojiSchema = {
	type: 'object',
	properties: {
		id: {
			type: 'string',
			optional: false, nullable: false,
			format: 'id',
		},
		code: {
			type: 'string',
			optional: false, nullable: false,
		},
		userCode: {
			type: 'string',
			optional: true, nullable: false,
		},
		name: {
			type: 'string',
			optional: false, nullable: false,
		},
		description: {
			type: 'string',
			optional: false, nullable: true,
		},
		license: {
			type: 'string',
			optional: false, nullable: true,
		},
		aliases: {
			type: 'array',
			optional: false, nullable: false,
			items: {
				type: 'string',
				optional: false, nullable: false,
			},
		},
		url: {
			type: 'string',
			optional: false, nullable: false,
		},
		isSensitive: {
			type: 'boolean',
			optional: false, nullable: false,
		},
		localOnly: {
			type: 'boolean',
			optional: false, nullable: false,
		},
		conspicuousScale: {
			type: 'integer',
			optional: false, nullable: false,
		},
		roleIdsThatCanBeUsedThisEmojiAsReaction: {
			type: 'array',
			optional: false, nullable: false,
			items: {
				type: 'string',
				optional: false, nullable: false,
				format: 'id',
			},
		},
	},
} as const;

export const packedExpressionPackSchema = {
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
		updatedAt: {
			type: 'string',
			optional: false, nullable: true,
			format: 'date-time',
		},
		userId: {
			type: 'string',
			optional: false, nullable: true,
			format: 'id',
		},
		user: {
			type: 'object',
			optional: false, nullable: true,
			ref: 'UserLite',
		},
		name: {
			type: 'string',
			optional: false, nullable: false,
		},
		description: {
			type: 'string',
			optional: false, nullable: true,
		},
		autoFollow: {
			type: 'boolean',
			optional: false, nullable: false,
		},
		requestRegulationId: {
			type: 'string',
			optional: false, nullable: true,
			format: 'id',
		},
		status: {
			type: 'string',
			optional: false, nullable: true,
			enum: ['wip', 'pending', 'qualified', 'approved', 'graveyard'],
		},
		currentVersion: {
			type: 'object',
			optional: false, nullable: true,
			properties: {
				id: {
					type: 'string',
					optional: false, nullable: false,
					format: 'id',
				},
				number: {
					type: 'integer',
					optional: false, nullable: false,
				},
				approvedAt: {
					type: 'string',
					optional: false, nullable: true,
					format: 'date-time',
				},
			},
		},
		isFollowing: {
			type: 'boolean',
			optional: true, nullable: false,
		},
		emojis: {
			type: 'array',
			optional: true, nullable: false,
			items: {
				type: 'object',
				optional: false, nullable: false,
				ref: 'ExpressionPackEmoji',
			},
		},
	},
} as const;

export const packedExpressionPackVersionSchema = {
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
		packId: {
			type: 'string',
			optional: false, nullable: false,
			format: 'id',
		},
		number: {
			type: 'integer',
			optional: false, nullable: false,
		},
		status: {
			type: 'string',
			optional: false, nullable: false,
			enum: ['wip', 'pending', 'qualified', 'approved', 'graveyard'],
		},
		statusChangedAt: {
			type: 'string',
			optional: false, nullable: false,
			format: 'date-time',
		},
		approvedAt: {
			type: 'string',
			optional: false, nullable: true,
			format: 'date-time',
		},
		nominatorId: {
			type: 'string',
			optional: false, nullable: true,
			format: 'id',
		},
		heartCount: {
			type: 'integer',
			optional: false, nullable: false,
		},
		requiredHeartCount: {
			type: 'integer',
			optional: false, nullable: false,
		},
		isHearted: {
			type: 'boolean',
			optional: true, nullable: false,
		},
		emojis: {
			type: 'array',
			optional: true, nullable: false,
			items: {
				type: 'object',
				optional: false, nullable: false,
				ref: 'ExpressionPackEmoji',
			},
		},
	},
} as const;

export const packedExpressionChecklistSchema = {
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
		items: {
			type: 'array',
			optional: false, nullable: false,
			items: {
				type: 'object',
				optional: false, nullable: false,
				properties: {
					id: {
						type: 'string',
						optional: false, nullable: false,
					},
					text: {
						type: 'string',
						optional: false, nullable: false,
					},
					kinds: {
						type: 'array',
						optional: false, nullable: false,
						items: {
							type: 'string',
							optional: false, nullable: false,
							enum: ['emoji'],
						},
					},
				},
			},
		},
	},
} as const;

export const packedExpressionRequestRegulationSchema = {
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
		userId: {
			type: 'string',
			optional: false, nullable: false,
			format: 'id',
		},
		name: {
			type: 'string',
			optional: false, nullable: false,
		},
		currentVersion: {
			type: 'object',
			optional: false, nullable: false,
			properties: {
				id: {
					type: 'string',
					optional: false, nullable: false,
					format: 'id',
				},
				number: {
					type: 'integer',
					optional: false, nullable: false,
				},
				items: {
					type: 'array',
					optional: false, nullable: false,
					items: {
						type: 'object',
						optional: false, nullable: false,
						properties: {
							id: {
								type: 'string',
								optional: false, nullable: false,
							},
							text: {
								type: 'string',
								optional: false, nullable: false,
							},
						},
					},
				},
				reviewMode: {
					type: 'string',
					optional: false, nullable: false,
					enum: ['public', 'owner'],
				},
				abandonPeriodDays: {
					type: 'integer',
					optional: false, nullable: true,
				},
			},
		},
	},
} as const;

export const packedExpressionDiscussionPostSchema = {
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
		packId: {
			type: 'string',
			optional: false, nullable: false,
			format: 'id',
		},
		parentId: {
			type: 'string',
			optional: false, nullable: true,
			format: 'id',
		},
		kind: {
			type: 'string',
			optional: false, nullable: false,
			enum: ['comment', 'review', 'request', 'event'],
		},
		userId: {
			type: 'string',
			optional: false, nullable: true,
			format: 'id',
		},
		user: {
			type: 'object',
			optional: false, nullable: true,
			ref: 'UserLite',
		},
		versionId: {
			type: 'string',
			optional: false, nullable: true,
			format: 'id',
		},
		event: {
			type: 'string',
			optional: false, nullable: true,
		},
		data: {
			type: 'object',
			optional: false, nullable: true,
		},
		listVersionId: {
			type: 'string',
			optional: false, nullable: true,
			format: 'id',
		},
		listItems: {
			type: 'array',
			optional: false, nullable: true,
			items: {
				type: 'object',
				optional: false, nullable: false,
				properties: {
					id: {
						type: 'string',
						optional: false, nullable: false,
					},
					text: {
						type: 'string',
						optional: false, nullable: false,
					},
				},
			},
		},
		judgements: {
			type: 'array',
			optional: false, nullable: true,
			items: {
				type: 'object',
				optional: false, nullable: false,
				properties: {
					itemId: {
						type: 'string',
						optional: false, nullable: false,
					},
					met: {
						type: 'boolean',
						optional: false, nullable: false,
					},
					expressionIds: {
						type: 'array',
						optional: false, nullable: false,
						items: {
							type: 'string',
							optional: false, nullable: false,
							format: 'id',
						},
					},
				},
			},
		},
		text: {
			type: 'string',
			optional: false, nullable: true,
		},
		isDeleted: {
			type: 'boolean',
			optional: false, nullable: false,
		},
		requestStatus: {
			type: 'string',
			optional: false, nullable: true,
			enum: ['pending', 'qualified', 'approved', 'graveyard'],
		},
		updatedAt: {
			type: 'string',
			optional: false, nullable: true,
			format: 'date-time',
		},
		heartCount: {
			type: 'integer',
			optional: true, nullable: false,
		},
		isHearted: {
			type: 'boolean',
			optional: true, nullable: false,
		},
	},
} as const;

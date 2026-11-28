/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PrimaryColumn, Entity, Index, JoinColumn, Column, ManyToOne } from 'typeorm';
import { id } from './util/id.js';
import { MiExpressionPack } from './ExpressionPack.js';
import { MiExpressionPackVersion } from './ExpressionPackVersion.js';
import type { MiExpression } from './Expression.js';
import type { MiUser } from './User.js';

export const expressionDiscussionPostKinds = ['comment', 'review', 'request', 'event'] as const;
export type ExpressionDiscussionPostKind = typeof expressionDiscussionPostKinds[number];

export const expressionRequestStatuses = ['pending', 'qualified', 'approved', 'graveyard'] as const;
export type ExpressionRequestStatus = typeof expressionRequestStatuses[number];

export const expressionDiscussionEventTypes = [
	'created',
	'replaced',
	'submitted',
	'unsubmitted',
	'heartsReset',
	'platinumHearted',
	'disqualified',
	'revertedByChecklist',
	'approved',
	'graveyarded',
	'withdrawn',
	'statusChanged',
	'revoked',
	'judged',
	'updated',
	'rejected',
	'abandoned',
] as const;
export type ExpressionDiscussionEventType = typeof expressionDiscussionEventTypes[number];

export type ExpressionReviewJudgement = {
	itemId: string;
	met: boolean;
	expressionIds: MiExpression['id'][];
};

@Entity('expression_discussion_post')
@Index(['packId', 'id'])
@Index(['parentId', 'id'])
@Index(['versionId', 'id'])
@Index(['requestStatus', 'updatedAt'])
@Index(['userId', 'requestStatus'])
export class MiExpressionDiscussionPost {
	@PrimaryColumn(id())
	public id: string;

	@Column(id())
	public packId: MiExpressionPack['id'];

	@ManyToOne(() => MiExpressionPack)
	@JoinColumn()
	public pack: MiExpressionPack | null;

	@Column({
		...id(),
		nullable: true,
	})
	public userId: MiUser['id'] | null;

	@Column({
		...id(),
		nullable: true,
	})
	public parentId: MiExpressionDiscussionPost['id'] | null;

	@Column('varchar', {
		length: 16,
	})
	public kind: ExpressionDiscussionPostKind;

	@Column({
		...id(),
		nullable: true,
	})
	public versionId: MiExpressionPackVersion['id'] | null;

	@ManyToOne(() => MiExpressionPackVersion)
	@JoinColumn()
	public version: MiExpressionPackVersion | null;

	@Column('varchar', {
		length: 32, nullable: true,
	})
	public event: ExpressionDiscussionEventType | null;

	@Column('jsonb', {
		nullable: true,
	})
	public data: Record<string, unknown> | null;

	@Column({
		...id(),
		nullable: true,
	})
	public listVersionId: string | null;

	@Column('jsonb', {
		nullable: true,
	})
	public judgements: ExpressionReviewJudgement[] | null;

	@Column('varchar', {
		length: 16, nullable: true,
	})
	public requestStatus: ExpressionRequestStatus | null;

	@Column('timestamp with time zone', {
		nullable: true,
	})
	public updatedAt: Date | null;

	@Column('varchar', {
		length: 2048, nullable: true,
	})
	public text: string | null;

	@Column('timestamp with time zone', {
		nullable: true,
	})
	public deletedAt: Date | null;
}

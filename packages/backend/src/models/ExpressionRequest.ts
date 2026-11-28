/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PrimaryColumn, Entity, Index, JoinColumn, Column, ManyToOne } from 'typeorm';
import { id } from './util/id.js';
import type { MiUser } from './User.js';

export type ExpressionRequestRegulationItem = {
	id: string;
	text: string;
};

export const expressionRequestReviewModes = ['public', 'owner'] as const;
export type ExpressionRequestReviewMode = typeof expressionRequestReviewModes[number];

@Entity('expression_request_regulation')
export class MiExpressionRequestRegulation {
	@PrimaryColumn(id())
	public id: string;

	@Index()
	@Column(id())
	public userId: MiUser['id'];

	@Column('varchar', {
		length: 128,
	})
	public name: string;

	@Column({
		...id(),
		nullable: true,
	})
	public currentVersionId: MiExpressionRequestRegulationVersion['id'] | null;
}

@Entity('expression_request_regulation_version')
@Index(['regulationId', 'number'], { unique: true })
export class MiExpressionRequestRegulationVersion {
	@PrimaryColumn(id())
	public id: string;

	@Column(id())
	public regulationId: MiExpressionRequestRegulation['id'];

	@ManyToOne(() => MiExpressionRequestRegulation)
	@JoinColumn()
	public regulation: MiExpressionRequestRegulation | null;

	@Column('integer')
	public number: number;

	@Column('jsonb', {
		default: [],
	})
	public items: ExpressionRequestRegulationItem[];

	@Column('varchar', {
		length: 16,
	})
	public reviewMode: ExpressionRequestReviewMode;

	@Column('integer', {
		nullable: true,
	})
	public abandonPeriodDays: number | null;
}

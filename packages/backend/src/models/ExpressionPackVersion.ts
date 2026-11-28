/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PrimaryColumn, Entity, Index, JoinColumn, Column, ManyToOne } from 'typeorm';
import { id } from './util/id.js';
import { MiExpressionPack } from './ExpressionPack.js';
import type { MiUser } from './User.js';

export const expressionPackVersionStatuses = [
	'wip',
	'pending',
	'qualified',
	'approved',
	'graveyard',
] as const;
export type ExpressionPackVersionStatus = typeof expressionPackVersionStatuses[number];

@Entity('expression_pack_version')
@Index(['packId', 'number'], { unique: true })
@Index(['status', 'statusChangedAt'])
export class MiExpressionPackVersion {
	@PrimaryColumn(id())
	public id: string;

	@Column({
		...id(),
	})
	public packId: MiExpressionPack['id'];

	@ManyToOne(() => MiExpressionPack)
	@JoinColumn()
	public pack: MiExpressionPack | null;

	@Column('integer')
	public number: number;

	@Column('varchar', {
		length: 16,
	})
	public status: ExpressionPackVersionStatus;

	@Column('timestamp with time zone')
	public statusChangedAt: Date;

	@Column('timestamp with time zone')
	public updatedAt: Date;

	@Column('timestamp with time zone', {
		nullable: true,
	})
	public approvedAt: Date | null;

	@Column({
		...id(),
		nullable: true,
	})
	public nominatorId: MiUser['id'] | null;
}

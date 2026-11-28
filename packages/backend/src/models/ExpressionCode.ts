/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PrimaryColumn, Entity, Index, JoinColumn, Column, ManyToOne } from 'typeorm';
import { id } from './util/id.js';
import { MiExpressionPack } from './ExpressionPack.js';
import type { MiUser } from './User.js';

@Entity('expression_code')
@Index(['userId', 'packId', 'packCode'], { unique: true })
export class MiExpressionCode {
	@PrimaryColumn(id())
	public userId: MiUser['id'];

	@PrimaryColumn('varchar', {
		length: 128,
	})
	public userCode: string;

	@Index()
	@Column(id())
	public packId: MiExpressionPack['id'];

	@ManyToOne(() => MiExpressionPack)
	@JoinColumn()
	public pack: MiExpressionPack | null;

	@Column('varchar', {
		length: 128,
	})
	public packCode: string;
}

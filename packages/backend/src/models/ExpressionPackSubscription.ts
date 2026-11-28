/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PrimaryColumn, Entity, Index, JoinColumn, Column, ManyToOne } from 'typeorm';
import { id } from './util/id.js';
import { MiExpressionPack } from './ExpressionPack.js';
import type { MiUser } from './User.js';

@Entity('expression_pack_subscription')
@Index(['userId', 'packId'], { unique: true })
export class MiExpressionPackSubscription {
	@PrimaryColumn(id())
	public id: string;

	@Column(id())
	public userId: MiUser['id'];

	@Index()
	@Column(id())
	public packId: MiExpressionPack['id'];

	@ManyToOne(() => MiExpressionPack)
	@JoinColumn()
	public pack: MiExpressionPack | null;
}

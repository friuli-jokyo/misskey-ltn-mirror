/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PrimaryColumn, Entity, JoinColumn, Column, ManyToOne } from 'typeorm';
import { id } from './util/id.js';
import { MiExpressionPackVersion } from './ExpressionPackVersion.js';
import type { MiUser } from './User.js';

@Entity('expression_pack_version_read')
export class MiExpressionPackVersionRead {
	@PrimaryColumn(id())
	public userId: MiUser['id'];

	@PrimaryColumn(id())
	public versionId: MiExpressionPackVersion['id'];

	@ManyToOne(() => MiExpressionPackVersion)
	@JoinColumn()
	public version: MiExpressionPackVersion | null;

	@Column('timestamp with time zone')
	public readAt: Date;
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PrimaryColumn, Entity, Index, Column } from 'typeorm';
import { id } from './util/id.js';
import type { MiUser } from './User.js';
import type { MiExpressionPackVersion } from './ExpressionPackVersion.js';

@Entity('expression_pack')
export class MiExpressionPack {
	@PrimaryColumn(id())
	public id: string;

	@Column('timestamp with time zone', {
		nullable: true,
	})
	public updatedAt: Date | null;

	@Index()
	@Column({
		...id(),
		nullable: true,
		comment: 'The owner ID. null means the pack is owned by the system.',
	})
	public userId: MiUser['id'] | null;

	@Column('varchar', {
		length: 128,
	})
	public name: string;

	@Column('varchar', {
		length: 2048, nullable: true,
	})
	public description: string | null;

	@Column({
		...id(),
		nullable: true,
		comment: 'The latest approved version that is not withdrawn.',
	})
	public currentVersionId: MiExpressionPackVersion['id'] | null;

	@Index()
	@Column('boolean', {
		default: false,
	})
	public autoSubscribe: boolean;

	@Column({
		...id(),
		nullable: true,
	})
	public requestRegulationId: string | null;
}

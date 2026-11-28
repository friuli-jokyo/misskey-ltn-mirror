/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PrimaryColumn, Entity, Index, JoinColumn, Column, ManyToOne } from 'typeorm';
import { id } from './util/id.js';
import { MiExpressionPackVersion } from './ExpressionPackVersion.js';
import { MiExpression } from './Expression.js';

@Entity('expression_pack_version_item')
export class MiExpressionPackVersionItem {
	@PrimaryColumn(id())
	public versionId: MiExpressionPackVersion['id'];

	@ManyToOne(() => MiExpressionPackVersion)
	@JoinColumn()
	public version: MiExpressionPackVersion | null;

	@Index()
	@PrimaryColumn(id())
	public expressionId: MiExpression['id'];

	@ManyToOne(() => MiExpression)
	@JoinColumn()
	public expression: MiExpression | null;

	@Column('varchar', {
		length: 128,
	})
	public name: string;

	@Column('varchar', {
		length: 2048, nullable: true,
	})
	public description: string | null;

	@Column('varchar', {
		length: 1024, nullable: true,
	})
	public license: string | null;
}

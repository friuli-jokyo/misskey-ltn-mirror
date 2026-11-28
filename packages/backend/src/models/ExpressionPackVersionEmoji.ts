/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PrimaryColumn, Entity, Index, JoinColumn, Column, ManyToOne } from 'typeorm';
import { id } from './util/id.js';
import { MiExpressionPackVersionItem } from './ExpressionPackVersionItem.js';

@Entity('expression_pack_version_emoji')
@Index(['versionId', 'code'], { unique: true })
export class MiExpressionPackVersionEmoji {
	@PrimaryColumn(id())
	public versionId: MiExpressionPackVersionItem['versionId'];

	@PrimaryColumn(id())
	public emojiId: MiExpressionPackVersionItem['expressionId'];

	@ManyToOne(() => MiExpressionPackVersionItem)
	@JoinColumn([
		{ name: 'versionId', referencedColumnName: 'versionId' },
		{ name: 'emojiId', referencedColumnName: 'expressionId' },
	])
	public item: MiExpressionPackVersionItem | null;

	@Column('varchar', {
		length: 128,
	})
	public code: string;

	@Column('varchar', {
		array: true, length: 128, default: '{}',
	})
	public aliases: string[];
}

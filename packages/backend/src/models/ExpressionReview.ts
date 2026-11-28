/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PrimaryColumn, Entity, Column } from 'typeorm';
import { id } from './util/id.js';
import type { MiUser } from './User.js';

@Entity('expression_reviewer_record')
export class MiExpressionReviewerRecord {
	@PrimaryColumn(id())
	public userId: MiUser['id'];

	@Column('varchar', {
		length: 1024,
		default: '',
	})
	public history: string;

	@Column('integer', {
		default: 0,
	})
	public count: number;
}

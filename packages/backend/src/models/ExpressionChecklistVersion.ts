/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PrimaryColumn, Entity, Column } from 'typeorm';
import { id } from './util/id.js';
import type { ExpressionKind } from './Expression.js';

export type ExpressionChecklistItem = {
	id: string;
	text: string;
	kinds: ExpressionKind[];
};

@Entity('expression_checklist_version')
export class MiExpressionChecklistVersion {
	@PrimaryColumn(id())
	public id: string;

	@Column('jsonb', {
		default: [],
	})
	public items: ExpressionChecklistItem[];
}

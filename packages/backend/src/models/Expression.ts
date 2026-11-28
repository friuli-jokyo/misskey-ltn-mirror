/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PrimaryColumn, Entity, Index, Column } from 'typeorm';
import { id } from './util/id.js';

export const expressionKinds = ['emoji'] as const;
export type ExpressionKind = typeof expressionKinds[number];

@Entity('expression')
export class MiExpression {
	@PrimaryColumn(id())
	public id: string;

	@Column('varchar', {
		length: 32,
	})
	public kind: ExpressionKind;

	@Index()
	@Column('boolean', {
		default: false,
		comment: 'Whether the expression was migrated from the legacy custom emoji.',
	})
	public isLegacy: boolean;

	@Column('timestamp with time zone', {
		nullable: true,
		comment: 'When the expression was revoked in a way that hides it from display.',
	})
	public revokedAt: Date | null;
}

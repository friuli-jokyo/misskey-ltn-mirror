/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PrimaryColumn, Entity, Index, JoinColumn, Column, ManyToOne } from 'typeorm';
import { id } from './util/id.js';
import { MiRole } from './Role.js';

@Entity('contract_version')
@Index(['kind', 'id'])
export class MiContractVersion {
	@PrimaryColumn(id())
	public id: string;

	@Column('varchar', {
		length: 32,
	})
	public kind: string;

	@Index({ unique: true })
	@Column(id())
	public roleId: MiRole['id'];

	@ManyToOne(() => MiRole)
	@JoinColumn()
	public role: MiRole | null;

	@Column('varchar', {
		length: 256,
	})
	public title: string;

	@Column('varchar', {
		length: 65536,
	})
	public text: string;
}

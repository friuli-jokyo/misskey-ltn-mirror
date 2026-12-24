/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { createCipheriv, randomBytes } from 'node:crypto';
import { SEALING } from 'misskey-games';

export class Sealer {
	private readonly secret = randomBytes(SEALING.keyBytes);
	private count = 0n;

	public get key(): string {
		return this.secret.toString('base64');
	}

	public seal(value: unknown): string {
		const nonce = Buffer.alloc(SEALING.nonceBytes);
		nonce.writeBigUInt64BE(this.count++, nonce.length - 8);
		const cipher = createCipheriv('aes-256-gcm', this.secret, nonce);
		return Buffer.concat([nonce, cipher.update(JSON.stringify(value)), cipher.final(), cipher.getAuthTag()]).toString('base64');
	}
}

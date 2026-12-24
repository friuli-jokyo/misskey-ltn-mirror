/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { createPrivateKey, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import type { SelfHostedRelayConfig } from '@/config.js';

type Rights = { publish: string[]; subscribe: string[] };

export class RelayTokenSigner {
	private readonly key: KeyObject;
	private readonly header: string;

	constructor(jwk: SelfHostedRelayConfig['key']) {
		this.key = createPrivateKey({ key: jwk, format: 'jwk' });
		this.header = RelayTokenSigner.encode({ alg: 'ES256', typ: 'JWT', ...(jwk.kid != null ? { kid: jwk.kid } : {}) });
	}

	private static encode(value: unknown): string {
		return Buffer.from(JSON.stringify(value)).toString('base64url');
	}

	public sign(rights: Rights, lifetime: number): string {
		const now = Math.floor(Date.now() / 1000);
		const body = `${this.header}.${RelayTokenSigner.encode({ root: '', ...rights, iat: now, exp: now + lifetime })}`;
		return `${body}.${sign('sha256', Buffer.from(body), { key: this.key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
	}
}

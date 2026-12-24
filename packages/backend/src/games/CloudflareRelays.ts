/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { CloudflareRelayConfig } from '@/config.js';
import type { Relay, RelayProvider } from './RelayProvider.js';

const API = 'https://api.cloudflare.com/client/v4/accounts';
const RELAY = 'https://draft-18.cloudflare.mediaoverquic.com';

type Token = { operations?: string[]; secret?: string };
type Created = { uid: string; issuers?: { cloudflare_tokens?: Token[] }[] };
type Listed = { uid: string; name?: string };

export class CloudflareRelays implements RelayProvider {
	constructor(private readonly options: CloudflareRelayConfig, private readonly name: string) {}

	private async request<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
		const response = await fetch(`${API}/${this.options.account}/moq/relays${path}`, {
			method,
			headers: { authorization: `Bearer ${this.options.token}`, 'content-type': 'application/json' },
			body: body != null ? JSON.stringify(body) : undefined,
		});
		const { success, result } = await response.json() as { success: boolean; result: T };
		if (!response.ok || !success) throw new Error(`cloudflare ${method} ${response.status}`);
		return result;
	}

	public async open(): Promise<Relay> {
		const { uid, issuers } = await this.request<Created>('POST', '', { name: this.name });
		const close = async () => { await this.request('DELETE', `/${uid}`); };
		const tokens = (issuers ?? []).flatMap(issuer => issuer.cloudflare_tokens ?? []);
		const url = (publish: boolean) => {
			const secret = tokens.find(token => (token.operations ?? []).includes('publish') === publish)?.secret;
			return secret != null ? `${RELAY}/${secret}` : null;
		};
		const readUrl = url(false);
		const writeUrl = url(true);
		if (readUrl == null || writeUrl == null) {
			await close();
			throw new Error('cloudflare tokens');
		}
		return { readUrl: () => readUrl, writeUrl: () => writeUrl, close, lifetime: null };
	}

	public reach(url: string): string {
		return url;
	}

	public async prepare(onError: (error: unknown) => void): Promise<void> {
		const relays = await this.request<Listed[]>('GET', '').catch((error: unknown) => {
			onError(error);
			return [];
		});
		for (const { uid, name } of relays) if (name === this.name) await this.request('DELETE', `/${uid}`).catch(onError);
	}
}

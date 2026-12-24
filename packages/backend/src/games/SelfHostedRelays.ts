/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { RelayTokenSigner } from './RelayTokenSigner.js';
import type { SelfHostedRelayConfig } from '@/config.js';
import type { Relay, RelayProvider } from './RelayProvider.js';

const TOKEN_LIFETIME = 60 * 60 * 12;

export class SelfHostedRelays implements RelayProvider {
	private readonly signer: RelayTokenSigner;

	constructor(private readonly options: SelfHostedRelayConfig) {
		this.signer = new RelayTokenSigner(options.key);
	}

	public async open(path: string): Promise<Relay> {
		const grant = (publish: string[], subscribe: string[]) => {
			const url = new URL(this.options.url);
			url.searchParams.set('jwt', this.signer.sign({ publish, subscribe }, TOKEN_LIFETIME));
			return url.href;
		};
		return { readUrl: () => grant([], [path]), writeUrl: () => grant([path], []), close: async () => {}, lifetime: TOKEN_LIFETIME };
	}

	public reach(url: string): string {
		if (this.options.internalUrl == null) return url;
		const internal = new URL(this.options.internalUrl);
		internal.search = new URL(url).search;
		return internal.href;
	}
}

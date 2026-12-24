/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { CloudflareRelays } from './CloudflareRelays.js';
import { SelfHostedRelays } from './SelfHostedRelays.js';
import type { GamesConfig } from '@/config.js';

export type Relay = {
	readUrl: () => string;
	writeUrl: () => string;
	close: () => Promise<void>;
	lifetime: number | null;
};

export type RelayProvider = {
	prepare?: (onError: (error: unknown) => void) => Promise<void>;
	open: (path: string) => Promise<Relay>;
	reach: (url: string) => string;
};

export function selectRelayProvider({ relay }: GamesConfig, host: string): RelayProvider {
	return 'cloudflare' in relay ? new CloudflareRelays(relay.cloudflare, `misskey-games ${host}`) : new SelfHostedRelays(relay);
}

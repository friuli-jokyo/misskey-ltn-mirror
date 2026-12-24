/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { mkdirSync } from 'node:fs';
import * as Redis from 'ioredis';
import WebTransport from '@moq/web-transport';
import { PROTOCOL } from 'misskey-games';
import { loadConfig } from '@/config.js';
import Logger from '@/logger.js';
import { GlobalEventService } from '@/core/GlobalEventService.js';
import { ControlServer } from '@/games/ControlServer.js';
import { RelayHost } from '@/games/RelayHost.js';
import { selectRelayProvider } from '@/games/RelayProvider.js';
import { daifugo } from '@/games/daifugo/daifugo.js';
import { nerts } from '@/games/nerts/nerts.js';
import { installProcessErrorHandlers } from './process-error-handler.js';
import { installShutdownSignalHandlers } from './shutdown-handler.js';

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

process.title = 'Misskey (games)';

const logger = new Logger('games');
installProcessErrorHandlers({ logger, quiet: false });

const config = loadConfig();
const options = config.games;
if (options == null) process.exit(1);

const onError = (error: unknown) => { logger.error(error instanceof Error ? error : String(error)); };
if (options.records != null) mkdirSync(options.records, { recursive: true, mode: 0o700 });

const redis = new Redis.Redis(config.redisForPubsub);
redis.on('error', onError);
const events = new GlobalEventService(config, redis);

const announce = () => { events.publishGamesStream('changed'); };

try {
	const host = await RelayHost.open(
		{ nerts, daifugo },
		selectRelayProvider(options, config.host),
		url => new WebTransport(url, { protocols: [PROTOCOL], serverCertificateDisableVerify: LOOPBACK.includes(new URL(url).hostname) }),
		options.records != null ? { directory: options.records, onError } : null,
		onError,
		announce,
	);
	await host.link.connect();
	const control = new ControlServer(host, onError);
	await control.listen(options.socket);
	announce();
	installShutdownSignalHandlers({ shutdownTasks: [() => control.close(), () => host.stop()] });
} catch (error) {
	onError(error);
	process.exit(1);
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Session } from 'misskey-games';

type Transport = Parameters<typeof Session.open>[0];

declare const WebTransport: new (url: string, options: { protocols: string[]; serverCertificateDisableVerify: boolean }) => Transport;

export default WebTransport;

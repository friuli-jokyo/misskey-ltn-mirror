/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import * as os from '@/os.js';

export async function openPractice(): Promise<void> {
	const { dispose } = await os.popupAsyncWithDialog(import('./practice.vue').then(x => x.default), {}, {
		closed: () => dispose(),
	});
}

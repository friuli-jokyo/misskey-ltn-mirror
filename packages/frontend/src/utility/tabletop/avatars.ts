/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type * as Misskey from 'misskey-js';
import { prefer } from '@/preferences.js';
import { getStaticImageUrl } from '@/utility/media-proxy.js';

export type AvatarUser = Pick<Misskey.entities.UserLite, 'id' | 'avatarUrl'>;

export class Avatars {
	private readonly bitmaps = new Map<string, ImageBitmap>();
	private closed = false;

	public get images(): ReadonlyMap<string, ImageBitmap> {
		return this.bitmaps;
	}

	public async load({ id, avatarUrl }: AvatarUser): Promise<void> {
		const image = new Image();
		image.crossOrigin = 'anonymous';
		image.src = prefer.s.disableShowingAnimatedImages || prefer.s.dataSaver.avatar ? getStaticImageUrl(avatarUrl) : avatarUrl;
		await image.decode();
		const bitmap = await window.createImageBitmap(image);
		if (this.closed) {
			bitmap.close();
			return;
		}
		this.bitmaps.get(id)?.close();
		this.bitmaps.set(id, bitmap);
	}

	public close(): void {
		this.closed = true;
		for (const bitmap of this.bitmaps.values()) bitmap.close();
	}
}

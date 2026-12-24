/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export const SEALING = { keyBytes: 32, nonceBytes: 12 } as const;

const readBytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), character => character.charCodeAt(0));

export class Opener {
	private constructor(private readonly key: CryptoKey) {}

	public static async create(key: string): Promise<Opener> {
		return new Opener(await crypto.subtle.importKey('raw', readBytes(key), 'AES-GCM', false, ['decrypt']));
	}

	public async open(sealed: string): Promise<unknown> {
		const bytes = readBytes(sealed);
		const content = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, SEALING.nonceBytes) }, this.key, bytes.subarray(SEALING.nonceBytes));
		return JSON.parse(new TextDecoder().decode(content));
	}
}

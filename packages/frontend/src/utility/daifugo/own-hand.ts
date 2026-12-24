/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Opener } from 'misskey-games';
import type { Card } from 'misskey-games/daifugo/index.js';

const readCards = (value: unknown): Card[] | null => Array.isArray(value) && value.every(card => Number.isSafeInteger(card)) ? value : null;

export class OwnHand {
	private readonly opener: Promise<Opener> | null;
	private opening = 0;
	private played: Card[] = [];
	public pending = false;
	public cards: Card[] | null = null;

	constructor(key: string | null, private readonly change: () => void) {
		this.opener = key != null ? Opener.create(key) : null;
		this.opener?.catch(() => {});
	}

	public load(sealed: string | undefined): void {
		const opening = ++this.opening;
		this.played = [];
		this.pending = sealed != null && this.opener != null;
		if (sealed == null || this.opener == null) {
			this.cards = null;
			return;
		}
		void this.opener.then(opener => opener.open(sealed)).then(readCards, () => null).then(cards => {
			if (opening !== this.opening) return;
			this.pending = false;
			this.cards = cards?.filter(card => !this.played.includes(card)) ?? null;
			this.change();
		});
	}

	public play(cards: Card[]): void {
		this.played.push(...cards);
		this.cards = this.cards?.filter(card => !cards.includes(card)) ?? null;
	}
}

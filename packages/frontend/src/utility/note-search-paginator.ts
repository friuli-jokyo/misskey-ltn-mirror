/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { ref } from 'vue';
import * as Misskey from 'misskey-js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { Paginator } from '@/utility/paginator.js';

const EPOCH = 946684800000;
const SPAN = 36 ** 6;
const RANGE_COUNT = 36 ** 2;

const FIRST_FETCH_LIMIT = 10;
const SECOND_FETCH_LIMIT = 30;

export function rangeOfTime(time: number): number {
	return Math.min(Math.max(Math.floor((time - EPOCH) / SPAN), 0), RANGE_COUNT - 1);
}

export function rangeOfId(id: string): number {
	return parseInt(id.slice(0, 2), 36);
}

export function rangeStartTime(range: number): number {
	return EPOCH + range * SPAN;
}

function rangeKey(range: number): string {
	return range.toString(36).padStart(2, '0');
}

function timeKey(time: number): string {
	return Math.max(time - EPOCH, 0).toString(36).padStart(8, '0');
}

type Req = Misskey.Endpoints['notes/search']['req'];

export class NoteSearchPaginator extends Paginator<'notes/search'> {
	public current = ref(0);
	public ascending = ref(false);
	private cursor: string | null = null;
	private controller = new AbortController();

	constructor(
		private request: Req,
		public readonly top: number,
		public readonly bottom: number,
	) {
		super('notes/search', {});
		this.current.value = top;
	}

	public override async init(): Promise<void> {
		this.abort();
		this.controller = new AbortController();
		const signal = this.controller.signal;

		const ascending = this.initialDirection === 'newer';
		const date = this.initialDate;
		this.ascending.value = ascending;
		this.current.value = date != null
			? Math.min(Math.max(rangeOfTime(date), this.bottom), this.top)
			: ascending ? this.bottom : this.top;
		this.cursor = date != null ? timeKey(date) : null;
		this.items.value = [];
		this.canFetchOlder.value = false;
		this.canFetchNewer.value = false;
		this.error.value = false;
		this.fetching.value = true;

		const ok = await this.next(FIRST_FETCH_LIMIT, signal);
		if (signal.aborted) return;
		this.error.value = !ok;
		this.fetching.value = false;
	}

	public override async fetchOlder(): Promise<void> {
		if (this.ascending.value || !this.canFetchOlder.value || this.fetching.value || this.fetchingOlder.value) return;
		this.fetchingOlder.value = true;
		await this.next(SECOND_FETCH_LIMIT, this.controller.signal);
		this.fetchingOlder.value = false;
	}

	public override async fetchNewer(): Promise<void> {
		if (!this.ascending.value || !this.canFetchNewer.value || this.fetching.value || this.fetchingNewer.value) return;
		this.fetchingNewer.value = true;
		await this.next(SECOND_FETCH_LIMIT, this.controller.signal);
		this.fetchingNewer.value = false;
	}

	public abort(): void {
		this.controller.abort();
	}

	public isDone(): boolean {
		return this.current.value < this.bottom || this.current.value > this.top;
	}

	private async next(limit: number, signal: AbortSignal): Promise<boolean> {
		const ascending = this.ascending.value;
		while (!this.isDone()) {
			const range = this.current.value;
			const bounds = ascending ? {
				sinceId: this.cursor ?? rangeKey(range),
				rangeEndAt: Math.min(rangeStartTime(range + 1) - 1, this.request.rangeEndAt ?? Infinity),
			} : {
				sinceId: rangeKey(range),
				untilId: this.cursor ?? rangeKey(range + 1),
			};
			const notes = await misskeyApi('notes/search', {
				...this.request,
				...bounds,
				limit,
			}, undefined, signal).catch(() => null);
			if (signal.aborted) return true;
			if (notes == null) return false;

			this.pushItems(notes);
			if (notes.length < limit) {
				this.current.value = ascending ? range + 1 : range - 1;
				this.cursor = null;
			} else {
				this.cursor = notes[notes.length - 1].id;
			}
			if (notes.length > 0) break;
		}
		(ascending ? this.canFetchNewer : this.canFetchOlder).value = !this.isDone();
		return true;
	}
}

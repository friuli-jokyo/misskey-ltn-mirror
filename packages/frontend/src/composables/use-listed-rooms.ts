/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { onActivated, onBeforeUnmount, onDeactivated, onMounted, shallowRef } from 'vue';
import type * as Misskey from 'misskey-js';
import type { ShallowRef } from 'vue';
import type { ListedRoom } from '@/utility/games/room-listing.js';
import { useStream } from '@/stream.js';
import { misskeyApi } from '@/utility/misskey-api.js';

export function useListedRooms(params: Misskey.Channels['games']['params'] = {}, live = true): { rooms: Readonly<ShallowRef<ListedRoom[]>>; reload: () => Promise<void> } {
	const rooms = shallowRef<ListedRoom[]>([]);
	let connection: Misskey.IChannelConnection<Misskey.Channels['games']> | null = null;
	let away = false;

	async function reload() {
		if (!live) rooms.value = await misskeyApi('games/rooms', params).catch(() => []);
	}

	function connect() {
		if (!live || connection != null) return;
		connection = useStream().useChannel('games', params);
		connection.on('rooms', listed => { rooms.value = listed; });
	}

	function disconnect() {
		connection?.dispose();
		connection = null;
	}

	onMounted(() => {
		connect();
		void reload();
	});
	onDeactivated(() => {
		disconnect();
		away = true;
	});
	onActivated(() => {
		connect();
		if (away) void reload();
		away = false;
	});
	onBeforeUnmount(disconnect);

	return { rooms, reload };
}

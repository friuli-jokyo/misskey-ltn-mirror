/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { createApp, defineComponent, h, KeepAlive, nextTick, ref } from 'vue';
import { useListedRooms } from '@/composables/use-listed-rooms.js';

const mocks = vi.hoisted(() => ({ misskeyApi: vi.fn(), useStream: vi.fn() }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: mocks.misskeyApi }));
vi.mock('@/stream.js', () => ({ useStream: mocks.useStream }));

function open(live: boolean) {
	let listed!: ReturnType<typeof useListedRooms>;
	const List = defineComponent({ setup: () => { listed = useListedRooms({ timeline: 'home' }, live); return () => null; } });
	const shown = ref(true);
	const app = createApp(defineComponent({ setup: () => () => h(KeepAlive, () => shown.value ? h(List) : null) }));
	app.mount(window.document.createElement('div'));
	onTestFinished(() => { app.unmount(); });
	return { listed, shown };
}

beforeEach(() => {
	mocks.misskeyApi.mockReset().mockImplementation(async () => [{ id: 'room' }]);
	mocks.useStream.mockReset();
});

test('asks for the rooms without a stream unless it is live, once per visit', async () => {
	const { listed, shown } = open(false);
	await vi.waitFor(() => { expect(listed.rooms.value).toEqual([{ id: 'room' }]); });
	expect(mocks.misskeyApi).toHaveBeenCalledExactlyOnceWith('games/rooms', { timeline: 'home' });
	shown.value = false;
	await nextTick();
	shown.value = true;
	await vi.waitFor(() => { expect(mocks.misskeyApi).toHaveBeenCalledTimes(2); });
	expect(mocks.useStream).not.toHaveBeenCalled();
});

test('listens to the stream while it is shown when it is live', async () => {
	const dispose = vi.fn();
	const useChannel = vi.fn((..._: unknown[]) => ({ on: (_: string, listener: (rooms: unknown) => void) => { listener([{ id: 'streamed' }]); }, dispose }));
	mocks.useStream.mockReturnValue({ useChannel });
	const { listed, shown } = open(true);
	expect(listed.rooms.value).toEqual([{ id: 'streamed' }]);
	expect(useChannel).toHaveBeenCalledExactlyOnceWith('games', { timeline: 'home' });
	shown.value = false;
	await nextTick();
	expect(dispose).toHaveBeenCalledOnce();
	shown.value = true;
	await nextTick();
	expect(useChannel).toHaveBeenCalledTimes(2);
	expect(mocks.misskeyApi).not.toHaveBeenCalled();
});

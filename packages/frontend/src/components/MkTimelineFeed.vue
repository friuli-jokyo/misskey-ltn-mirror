<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div v-if="rooms.length > 0 || updates.length > 0" :class="$style.root">
	<XRoom v-for="room in rooms" :key="room.id" :room="room"/>
	<XUpdate v-for="update in updates" :key="update.id" :update="update"/>
	<div v-if="cursor != null" :key="cursor.untilId" v-appear="more" :class="$style.tail"></div>
</div>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import type * as Misskey from 'misskey-js';
import XRoom from '@/components/MkTimelineFeed.room.vue';
import XUpdate from '@/components/MkTimelineFeed.update.vue';
import { useFeedUpdates } from '@/composables/use-feed-updates.js';
import { useListedRooms } from '@/composables/use-listed-rooms.js';
import { store } from '@/store.js';
import { isFeedRoomClosed } from '@/utility/feed.js';

const props = defineProps<{
	timeline: Misskey.entities.FeedUpdatesRequest['timeline'];
	listId?: string;
}>();

const source = props.listId != null ? { timeline: props.timeline, listId: props.listId } : { timeline: props.timeline };
const { rooms: listed, reload: reloadRooms } = useListedRooms(source, store.s.realtimeMode);
const rooms = computed(() => listed.value.filter(room => !room.started && room.users.length < room.size && (room.seated || room.joinable) && !isFeedRoomClosed(room.id)));
const { updates, cursor, more, reload: reloadUpdates } = useFeedUpdates(source);

defineExpose({
	reload: () => Promise.all([reloadRooms(), reloadUpdates()]),
});
</script>

<style lang="scss" module>
.root {
	--gutter: 24px;
	--inset: max(var(--gutter), calc((100% - 800px) / 2));
	display: flex;
	gap: 8px;
	box-sizing: border-box;
	padding: var(--gutter) var(--inset) 0;
	scroll-padding-inline: var(--inset);
	overflow-x: auto;
	scrollbar-width: thin;
}

:global(._forceShrinkSpacer) .root {
	--gutter: 12px;
}

@container (max-width: 450px) {
	.root {
		--gutter: 12px;
	}
}

.tail {
	flex: none;
	width: 1px;
}
</style>

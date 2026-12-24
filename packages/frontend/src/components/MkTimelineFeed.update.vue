<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<XCard :to="feedUpdatePath(update)" :icon="kind.icon" :label="kind.label" :class="$style.root" @close="closeFeedUpdate(update.id, update.updatedAt)">
	<template #side><MkTime :time="update.updatedAt"/></template>
	<div :class="$style.subject">
		<MkAvatar :user="update.user" :class="$style.avatar"/>
		<span :class="$style.title">{{ update.title }}</span>
	</div>
</XCard>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import type { FeedUpdate } from '@/utility/feed.js';
import XCard from '@/components/MkTimelineFeed.card.vue';
import { i18n } from '@/i18n.js';
import { closeFeedUpdate, feedUpdatePath } from '@/utility/feed.js';

const props = defineProps<{
	update: FeedUpdate;
}>();

const kind = computed(() => {
	switch (props.update.type) {
		case 'clip': return { icon: 'ti ti-paperclip', label: i18n.ts.clip };
		case 'flash': return { icon: 'ti ti-player-play', label: 'Play' };
		case 'page': return { icon: 'ti ti-note', label: i18n.ts.pages };
	}
});
</script>

<style lang="scss" module>
.root {
	width: 220px;
}

.subject {
	display: flex;
	align-items: center;
	gap: 8px;
}

.avatar {
	flex: none;
	width: 28px;
	height: 28px;
}

.title {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
</style>

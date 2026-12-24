<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.root">
	<XAvatar v-for="user in room.users" :key="user.id" :user="user" :size="size"/>
	<template v-if="!room.started">
		<XAvatar v-for="index in room.size - room.users.length" :key="index" :user="null" :size="size"/>
	</template>
</div>
</template>

<script lang="ts" setup>
import type { ListedRoom } from '@/utility/games/room-listing.js';
import XAvatar from './avatar.vue';

defineProps<{
	room: ListedRoom;
	size: number;
}>();
</script>

<style lang="scss" module>
.root {
	display: flex;
	gap: 8px;
}
</style>

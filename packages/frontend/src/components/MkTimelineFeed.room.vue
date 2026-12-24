<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<XCard :to="`/${room.game}/r/${room.id}`" icon="ti ti-device-gamepad" :label="gameTitle(room.game)" @close="closeFeedRoom(room.id)">
	<template #side>{{ i18n.tsx._games.vacancies({ n: room.size - room.users.length }) }}</template>
	<XOccupants :room="room" :size="28"/>
</XCard>
</template>

<script lang="ts" setup>
import type { ListedRoom } from '@/utility/games/room-listing.js';
import XCard from '@/components/MkTimelineFeed.card.vue';
import XOccupants from '@/pages/games/room.occupants.vue';
import { i18n } from '@/i18n.js';
import { closeFeedRoom } from '@/utility/feed.js';
import { gameTitle } from '@/utility/games/game-title.js';

defineProps<{
	room: ListedRoom;
}>();
</script>

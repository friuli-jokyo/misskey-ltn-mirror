<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<XRoom :session="session" path="/daifugo" :roomId="roomId" :sizes="SIZES" :recommendedSizes="RECOMMENDED_SIZES" @howToPlay="openPractice">
	<template #table="{ visible }">
		<XTableCanvas ref="canvas" :class="[$style.canvas, { [$style.hidden]: !visible }]"/>
	</template>
	<template #seat="{ seat }">
		<XMark :color="seat.color" :class="$style.mark"/>
	</template>
	<template #design="{ own, taken }">
		<XDesign :design="own" :taken="taken" @choose="session.execute({ type: 'design', ...$event })"/>
	</template>
</XRoom>
</template>

<script lang="ts" setup>
import { useTemplateRef } from 'vue';
import { SIZES } from 'misskey-games/daifugo/index.js';
import type { Device } from 'misskey-games';
import type { DaifugoTypes } from 'misskey-games/daifugo/index.js';
import XMark from './mark.vue';
import { openPractice } from './practice.js';
import XDesign from './room.design.vue';
import XTableCanvas from './table-canvas.vue';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import XRoom from '@/pages/games/room.vue';
import { RoomSession } from '@/utility/games/room-session.js';

const props = defineProps<{
	roomId: string;
}>();

const MOST = Math.max(...SIZES);
const RECOMMENDED_SIZES: Record<Device, number> = { smartphone: MOST, tablet: MOST, desktop: MOST };

const canvas = useTemplateRef<InstanceType<typeof XTableCanvas>>('canvas');
const session = new RoomSession<DaifugoTypes>(props.roomId, () => canvas.value?.host ?? null);

definePage(() => ({
	title: i18n.ts._daifugo.daifugo,
	icon: 'ti ti-gavel',
	needWideArea: true,
}));
</script>

<style lang="scss" module>
.canvas {
	height: 100%;
}

.hidden {
	visibility: hidden;
}

.mark {
	width: 20px;
}
</style>

<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<XRoom :session="session" path="/nerts" :roomId="roomId" :sizes="SIZES" :recommendedSizes="RECOMMENDED_SIZES" @howToPlay="openPractice">
	<template #table="{ visible }">
		<XTableCanvas ref="canvas" :class="[$style.canvas, { [$style.hidden]: !visible }]"/>
	</template>
	<template #seat="{ seat }">
		<XCardBack :color="seat.color" :pattern="seat.pattern" :class="$style.card"/>
	</template>
	<template #design="{ own, taken }">
		<XDesign :design="own" :taken="taken" @choose="session.execute({ type: 'design', ...$event })"/>
	</template>
	<template #exceeded="{ device, size }">{{ i18n.tsx._nerts.exceedsRecommendedSize({ device, n: size }) }}</template>
</XRoom>
</template>

<script lang="ts" setup>
import { useTemplateRef } from 'vue';
import { SIZES } from 'misskey-games/nerts/index.js';
import type { Device } from 'misskey-games';
import type { NertsTypes } from 'misskey-games/nerts/index.js';
import XCardBack from './card-back.vue';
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

const RECOMMENDED_SIZES: Record<Device, number> = { smartphone: 2, tablet: 4, desktop: 6 };

const canvas = useTemplateRef<InstanceType<typeof XTableCanvas>>('canvas');
const session = new RoomSession<NertsTypes>(props.roomId, () => canvas.value?.host ?? null);

definePage(() => ({
	title: i18n.ts._nerts.nerts,
	icon: 'ti ti-cards',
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

.card {
	width: 28px;
}
</style>

<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<canvas ref="canvas" :class="$style.root"></canvas>
</template>

<script lang="ts" setup>
import { onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from 'vue';
import { i18n } from '@/i18n.js';
import { TableCanvas } from '@/utility/nerts/table-canvas.js';

const canvas = useTemplateRef('canvas');
const host = shallowRef<TableCanvas | null>(null);

onMounted(() => {
	host.value = new TableCanvas(canvas.value!, { nerts: i18n.ts._nerts.nerts, stuck: i18n.ts._nerts.stuck, ready: i18n.ts._reversi.ready, close: i18n.ts.goBack });
});

onBeforeUnmount(() => {
	host.value?.destroy();
	host.value = null;
});

defineExpose({
	host,
});
</script>

<style lang="scss" module>
.root {
	display: block;
	width: 100%;
	touch-action: none;
	user-select: none;
}
</style>

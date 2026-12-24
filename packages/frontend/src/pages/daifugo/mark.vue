<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<span :class="$style.root" :style="{ background }"></span>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import { CARD_GROUNDS } from '@/utility/tabletop/card-design.js';

const props = defineProps<{
	color: number;
}>();

const background = computed(() => `rgb(${CARD_GROUNDS[props.color].join(' ')})`);
</script>

<style lang="scss" module>
.root {
	display: block;
	box-sizing: border-box;
	aspect-ratio: 1;
	border: solid 2px #fffdf7;
	border-radius: 100%;
	box-shadow: 0 0 0 1px rgb(0 0 0 / 20%);
}
</style>

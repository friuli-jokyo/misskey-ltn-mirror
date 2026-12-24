<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.root">
	<button v-for="(_, color) in DESIGNS.colors" :key="color" class="_button" :class="[$style.choice, { [$style.chosen]: color === design.color }]" :disabled="taken.has(color)" @click="emit('choose', { color, pattern: design.pattern })">
		<XMark :color="color"/>
	</button>
</div>
</template>

<script lang="ts" setup>
import { DESIGNS } from 'misskey-games/daifugo/index.js';
import type { Design } from 'misskey-games';
import XMark from './mark.vue';

defineProps<{
	design: Design;
	taken: ReadonlySet<number>;
}>();

const emit = defineEmits<{
	choose: [design: Design];
}>();
</script>

<style lang="scss" module>
.root {
	display: flex;
	justify-content: center;
	gap: 4px;
}

.choice {
	width: 40px;
	padding: 6px;
	border-radius: 8px;

	&:disabled {
		opacity: 0.25;
	}
}

.chosen {
	outline: solid 2px var(--MI_THEME-accent);
}
</style>

<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.choices">
	<button v-for="(_, color) in CARD_COLORS" :key="color" class="_button" :class="[$style.choice, { [$style.chosen]: color === design.color }]" :disabled="taken.has(color)" @click="emit('choose', { color, pattern: design.pattern })">
		<XCardBack :color="color" :pattern="design.pattern"/>
	</button>
</div>
<div :class="$style.choices">
	<button v-for="(_, pattern) in CARD_PATTERNS" :key="pattern" class="_button" :class="[$style.choice, { [$style.chosen]: pattern === design.pattern }]" @click="emit('choose', { color: design.color, pattern })">
		<XCardBack :color="design.color" :pattern="pattern"/>
	</button>
</div>
</template>

<script lang="ts" setup>
import { CARD_COLORS, CARD_PATTERNS } from 'misskey-games/nerts/index.js';
import type { Design } from 'misskey-games';
import XCardBack from './card-back.vue';

defineProps<{
	design: Design;
	taken: ReadonlySet<number>;
}>();

const emit = defineEmits<{
	choose: [design: Design];
}>();
</script>

<style lang="scss" module>
.choices {
	display: flex;
	justify-content: center;
	gap: 8px;
}

.choice {
	width: 48px;
	padding: 4px;
	border-radius: 8px;

	&:disabled {
		opacity: 0.25;
	}
}

.chosen {
	outline: solid 2px var(--MI_THEME-accent);
}
</style>

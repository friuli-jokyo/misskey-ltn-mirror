<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkModalWindow ref="modal" :width="500" :height="760" @click="modal?.close()" @close="modal?.close()" @esc="modal?.close()" @closed="emit('closed')">
	<template #header>{{ i18n.ts._bubbleGame.howToPlay }}</template>
	<div :class="$style.root">
		<div :class="$style.lesson">{{ lesson ?? i18n.ts._games.unsupported }}</div>
		<div :class="$style.table">
			<slot></slot>
		</div>
		<ul v-if="rules != null" :class="$style.rules">
			<li v-for="rule in rules" :key="rule" :class="$style.rule">{{ rule }}</li>
		</ul>
	</div>
</MkModalWindow>
</template>

<script lang="ts" setup>
import { useTemplateRef } from 'vue';
import MkModalWindow from '@/components/MkModalWindow.vue';
import { i18n } from '@/i18n.js';

defineProps<{
	lesson: string | null;
	rules?: string[];
}>();

const emit = defineEmits<{
	(ev: 'closed'): void;
}>();

const modal = useTemplateRef('modal');

defineExpose({
	close: () => modal.value?.close(),
});
</script>

<style lang="scss" module>
.root {
	display: flex;
	flex-direction: column;
	height: 100%;
}

.lesson {
	display: grid;
	place-items: center;
	min-height: 4em;
	padding: 8px 16px;
	box-sizing: border-box;
	text-align: center;
	font-weight: bold;
}

.table {
	display: flex;
	flex: 1;
	min-height: 0;
	aspect-ratio: 5 / 6;
}

.rules {
	display: flex;
	flex-wrap: wrap;
	justify-content: center;
	gap: 6px;
	margin: 0;
	padding: 12px 16px;
	list-style: none;
}

.rule {
	padding: 4px 10px;
	border-radius: 999px;
	background: var(--MI_THEME-buttonBg);
	font-size: 0.85em;
	white-space: nowrap;
}
</style>

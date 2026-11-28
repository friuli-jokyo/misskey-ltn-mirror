<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.root">
	<div :class="$style.number">{{ number }}</div>
	<div v-if="text != null" :class="$style.text"><Mfm :text="text"/></div>
	<slot></slot>
</div>
</template>

<script lang="ts" setup>
defineProps<{
	number: number;
	text?: string;
}>();
</script>

<style lang="scss" module>
.root {
	display: flex;
	align-items: flex-start;
	gap: 8px;
}

.number {
	flex-shrink: 0;
	display: flex;
	align-items: center;
	justify-content: center;
	width: 24px;
	height: 24px;
	border-radius: 999px;
	background-color: var(--MI_THEME-accentedBg);
	color: var(--MI_THEME-accent);
	font-size: 12px;
	font-weight: bold;
}

.text {
	flex: 1;
	min-width: 0;
	padding-top: 2px;
	white-space: pre-wrap;
	word-break: break-word;
}
</style>

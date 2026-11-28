<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<span :class="[$style.root, $style[shown]]">{{ expressionStatusLabelOf(shown) }}</span>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import type { ExpressionStatus } from '@/utility/expression-status.js';
import { expressionStatusLabelOf, expressionStatusOf } from '@/utility/expression-status.js';

const props = defineProps<{
	status: ExpressionStatus;
	systemPack?: boolean;
}>();

const shown = computed(() => expressionStatusOf(props.status, props.systemPack));
</script>

<style lang="scss" module>
.root {
	flex-shrink: 0;
	align-self: center;
	padding: 1px 6px;
	font-size: 80%;
	line-height: calc(1.35em / 0.8 - 2px);
	border-radius: 999px;
	font-weight: bold;
	text-transform: uppercase;
	white-space: nowrap;
	color: var(--MI_THEME-fgOnAccent);
}

.wip {
	background-color: color-mix(in srgb, var(--MI_THEME-warn), var(--MI_THEME-error));
}

.pending {
	background-color: var(--MI_THEME-warn);
}

.qualified {
	background-color: var(--MI_THEME-badge);
}

.approved {
	background-color: var(--MI_THEME-success);
}

.alumni {
	color: var(--MI_THEME-success);
	box-shadow: inset 0 0 0 1px var(--MI_THEME-success);
}

.graveyard {
	background-color: var(--MI_THEME-fg);
	color: var(--MI_THEME-bg);
}
</style>

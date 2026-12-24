<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div class="_panel" :class="$style.root">
	<MkA :to="to" :class="$style.link">
		<div :class="$style.header"><i :class="icon"></i> {{ label }}<span :class="$style.side"><slot name="side"></slot></span></div>
		<slot></slot>
	</MkA>
	<button class="_button" :class="$style.close" :aria-label="i18n.ts.close" @click="emit('close')"><i class="ti ti-x"></i></button>
</div>
</template>

<script lang="ts" setup>
import { i18n } from '@/i18n.js';

defineProps<{
	to: string;
	icon: string;
	label: string;
}>();

const emit = defineEmits<{
	(ev: 'close'): void;
}>();
</script>

<style lang="scss" module>
.root {
	position: relative;
	flex: none;
}

.link {
	display: flex;
	flex-direction: column;
	gap: 8px;
	box-sizing: border-box;
	height: 100%;
	padding: 10px 12px;
	border-radius: var(--MI-radius);

	&:hover {
		text-decoration: none;
	}

	&:focus-visible {
		outline: 2px solid var(--MI_THEME-focus);
		outline-offset: -2px;
	}
}

.header {
	display: flex;
	align-items: center;
	gap: 4px;
	padding-right: 24px;
	font-size: 85%;
	white-space: nowrap;
}

.side {
	margin-left: auto;
	padding-left: 12px;
	opacity: 0.7;
}

.close {
	position: absolute;
	top: 0;
	right: 0;
	width: 36px;
	height: 36px;
	border-radius: var(--MI-radius);
	opacity: 0.7;

	&:hover {
		opacity: 1;
	}

	&:focus-visible {
		outline: 2px solid var(--MI_THEME-focus);
		outline-offset: -2px;
	}
}
</style>

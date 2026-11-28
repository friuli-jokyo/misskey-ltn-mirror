<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div v-if="!closed && count > 0" :class="$style.container">
	<div :class="$style.root">
		<div :class="$style.header">
			<div :class="$style.title">{{ i18n.ts.preferences }}</div>
			<button class="_button" :class="$style.close" @click="close"><i class="ti ti-x"></i></button>
		</div>
		<div>{{ i18n.tsx.thereAreNChanges({ n: count }) }}</div>
		<MkButton :class="$style.details" primary @click="details">{{ i18n.ts.details }}</MkButton>
	</div>
</div>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import MkButton from '@/components/MkButton.vue';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import { prefer } from '@/preferences.js';
import { mainRouter } from '@/router.js';

const emit = defineEmits<{
	(ev: 'closed'): void;
}>();

const zIndex = os.claimZIndex('high');
const closed = ref(false);
const count = computed(() => prefer.pendingChanges.value.length);

function close() {
	closed.value = true;
	emit('closed');
}

function details() {
	mainRouter.push('/settings/preference-changes');
	close();
}
</script>

<style lang="scss" module>
.container {
	position: fixed;
	z-index: v-bind(zIndex);
	bottom: calc(var(--MI-minBottomSpacing) + var(--MI-margin));
	right: var(--MI-margin);
	margin: 0;
}

.root {
	padding: 20px 24px;
	min-width: 280px;
	max-width: 480px;
	box-sizing: border-box;
	background: var(--MI_THEME-panel);
	border-radius: var(--MI-radius);
}

.header {
	display: flex;
	align-items: center;
	margin-bottom: 8px;
}

.title {
	flex: 1;
	font-weight: bold;
}

.close {
	padding: 4px;
	opacity: 0.7;
}

.details {
	margin: 12px 0 0 auto;
}
</style>

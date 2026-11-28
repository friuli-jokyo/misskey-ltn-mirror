<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div class="_gaps_m">
	<div v-for="[key, kind] in prefer.pendingChanges.value" :key="key" class="_panel _gaps_m" :class="$style.item">
		<div :class="$style.head">
			<span class="_modified" :class="$style.badge">{{ kind === 'added' ? i18n.ts.add : i18n.ts.modified }}</span>
			<span>{{ labels.get(key) }}</span>
		</div>
		<component :is="controls.get(key)"/>
		<div class="_buttons">
			<MkButton v-if="kind === 'defaultChanged'" @click="prefer.resolvePendingChange(key, true)">{{ i18n.ts.resetToDefaultValue }}</MkButton>
			<MkButton primary @click="prefer.resolvePendingChange(key, false)">{{ i18n.ts.gotIt }}</MkButton>
		</div>
	</div>
</div>
</template>

<script lang="ts" setup>
import { computed, defineAsyncComponent, onMounted } from 'vue';
import type { Component } from 'vue';
import MkButton from '@/components/MkButton.vue';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { prefer } from '@/preferences.js';
import { genSearchIndexes } from '@/utility/inapp-search.js';

const controlLoaders = import.meta.glob<{ default: Component }>('../../preferences/controls/*.vue');

const controls = new Map(Object.entries(controlLoaders).map(([path, loader]) => [path.split('/').at(-1)!.replace(/\.vue$/, ''), defineAsyncComponent(loader)]));

const searchIndex = await import('search-index:settings').then(({ searchIndexes }) => genSearchIndexes(searchIndexes));

const labels = new Map<string, string>();
for (const item of searchIndex) {
	for (const key of item.prefKeys ?? []) {
		if (!labels.has(key)) labels.set(key, item.label);
	}
}

onMounted(() => {
	prefer.cloudReady.then(() => {
		prefer.prunePendingChanges();
	});
});

const headerActions = computed(() => []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts.modified,
	icon: 'ti ti-adjustments-alt',
}));
</script>

<style lang="scss" module>
.item {
	padding: 16px;
}

.head {
	display: flex;
	align-items: center;
	gap: 8px;
	font-weight: bold;
}

.badge {
	margin-left: 0;
	font-weight: normal;
}
</style>

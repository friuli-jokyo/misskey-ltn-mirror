<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker path="/settings/navbar" :label="i18n.ts.navbar" icon="ti ti-list" :keywords="['navbar', 'menu', 'sidebar']">
	<div class="_gaps_m">
		<SearchMarker>
			<XMenu/>
		</SearchMarker>

		<MkRadios
			v-model="menuDisplay"
			:options="[
				{ value: 'sideFull', label: i18n.ts._menuDisplay.sideFull },
				{ value: 'sideIcon', label: i18n.ts._menuDisplay.sideIcon },
			]"
		>
			<template #label>{{ i18n.ts.display }}</template>
		</MkRadios>

		<SearchMarker :keywords="['navbar', 'sidebar', 'toggle', 'button', 'sub']">
			<XShowNavbarSubButtons/>
		</SearchMarker>
	</div>
</SearchMarker>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import MkRadios from '@/components/MkRadios.vue';
import { store } from '@/store.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import XMenu from '@/preferences/controls/menu.vue';
import XShowNavbarSubButtons from '@/preferences/controls/showNavbarSubButtons.vue';

const menuDisplay = store.model('menuDisplay');

const headerActions = computed(() => []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts.navbar,
	icon: 'ti ti-list',
}));
</script>

<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker :label="i18n.ts.statusbar">
	<XStatusbars/>
</SearchMarker>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import XStatusbars from '@/preferences/controls/statusbars.vue';

const headerActions = computed(() => []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts.statusbar,
	icon: 'ti ti-list',
}));
</script>

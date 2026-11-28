<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<XThemePicker kind="light">
	<template #icon><i class="ti ti-sun"></i></template>
	<template #label><SearchLabel>{{ i18n.ts.themeForLightMode }}</SearchLabel></template>
</XThemePicker>
</template>

<script lang="ts" setup>
import XThemePicker from '@/pages/settings/theme.picker.vue';
import { i18n } from '@/i18n.js';
</script>

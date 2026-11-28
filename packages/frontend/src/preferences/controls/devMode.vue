<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkSwitch v-model="devMode">
	<template #label><SearchLabel>{{ i18n.ts.devMode }}</SearchLabel></template>
</MkSwitch>
</template>

<script lang="ts" setup>
import MkSwitch from '@/components/MkSwitch.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const devMode = prefer.model('devMode');
</script>

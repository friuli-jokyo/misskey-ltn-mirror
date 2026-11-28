<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkSwitch v-model="enableWebTranslatorApi">
	<template #label>Enable in-browser translator API</template>
</MkSwitch>
</template>

<script lang="ts" setup>
import MkSwitch from '@/components/MkSwitch.vue';
import { prefer } from '@/preferences.js';

const enableWebTranslatorApi = prefer.model('experimental.enableWebTranslatorApi');
</script>

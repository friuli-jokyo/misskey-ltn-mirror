<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkSwitch v-model="syncDeviceDarkMode">
	<template #label><SearchLabel>{{ i18n.ts.syncDeviceDarkMode }}</SearchLabel></template>
</MkSwitch>
</template>

<script lang="ts" setup>
import { watch } from 'vue';
import MkSwitch from '@/components/MkSwitch.vue';
import { isDeviceDarkmode } from '@/utility/is-device-darkmode.js';
import { store } from '@/store.js';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const syncDeviceDarkMode = prefer.model('syncDeviceDarkMode');

watch(syncDeviceDarkMode, () => {
	if (syncDeviceDarkMode.value) {
		store.set('darkMode', isDeviceDarkmode());
	}
});
</script>

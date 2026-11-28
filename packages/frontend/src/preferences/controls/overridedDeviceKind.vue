<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkRadios
	v-model="overridedDeviceKind"
	:options="[
		{ value: null, label: i18n.ts.auto },
		{ value: 'smartphone', label: i18n.ts.smartphone, icon: 'ti ti-device-mobile' },
		{ value: 'tablet', label: i18n.ts.tablet, icon: 'ti ti-device-tablet' },
		{ value: 'desktop', label: i18n.ts.desktop, icon: 'ti ti-device-desktop' },
	]"
>
	<template #label><SearchLabel>{{ i18n.ts.overridedDeviceKind }}</SearchLabel></template>
</MkRadios>
</template>

<script lang="ts" setup>
import { watch } from 'vue';
import MkRadios from '@/components/MkRadios.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';
import { suggestReload } from '@/utility/reload-suggest.js';

const overridedDeviceKind = prefer.model('overridedDeviceKind');

watch(overridedDeviceKind, () => {
	suggestReload();
});
</script>

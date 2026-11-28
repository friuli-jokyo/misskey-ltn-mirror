<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="hemisphere">
	<MkRadios
		v-model="hemisphere"
		:options="[
			{ value: 'N', label: i18n.ts._hemisphere.N },
			{ value: 'S', label: i18n.ts._hemisphere.S },
		]"
	>
		<template #label><SearchLabel>{{ i18n.ts.hemisphere }}</SearchLabel></template>
		<template #caption>{{ i18n.ts._hemisphere.caption }}</template>
	</MkRadios>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import { watch } from 'vue';
import MkRadios from '@/components/MkRadios.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';
import { suggestReload } from '@/utility/reload-suggest.js';

const hemisphere = prefer.model('hemisphere');

watch(hemisphere, () => {
	suggestReload();
});
</script>

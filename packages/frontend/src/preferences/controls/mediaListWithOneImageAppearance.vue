<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="mediaListWithOneImageAppearance">
	<MkRadios
		v-model="mediaListWithOneImageAppearance"
		:options="[
			{ value: 'expand', label: i18n.ts.default },
			{ value: '16_9', label: i18n.tsx.limitTo({ x: '16:9' }) },
			{ value: '1_1', label: i18n.tsx.limitTo({ x: '1:1' }) },
			{ value: '2_3', label: i18n.tsx.limitTo({ x: '2:3' }) },
		]"
	>
		<template #label><SearchLabel>{{ i18n.ts.mediaListWithOneImageAppearance }}</SearchLabel></template>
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

const mediaListWithOneImageAppearance = prefer.model('mediaListWithOneImageAppearance');

watch(mediaListWithOneImageAppearance, () => {
	suggestReload();
});
</script>

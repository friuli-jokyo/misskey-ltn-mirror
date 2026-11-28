<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="reactionsDisplaySize">
	<MkRadios
		v-model="reactionsDisplaySize"
		:options="[
			{ value: 'small', label: i18n.ts.small },
			{ value: 'medium', label: i18n.ts.medium },
			{ value: 'large', label: i18n.ts.large },
		]"
	>
		<template #label><SearchLabel>{{ i18n.ts.reactionsDisplaySize }}</SearchLabel></template>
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

const reactionsDisplaySize = prefer.model('reactionsDisplaySize');

watch(reactionsDisplaySize, () => {
	suggestReload();
});
</script>

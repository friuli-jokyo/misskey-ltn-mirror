<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="instanceTicker">
	<MkSelect
		v-model="instanceTicker"
		:items="[
			{ label: i18n.ts._instanceTicker.none, value: 'none' },
			{ label: i18n.ts._instanceTicker.remote, value: 'remote' },
			{ label: i18n.ts._instanceTicker.always, value: 'always' },
		]"
	>
		<template #label><SearchLabel>{{ i18n.ts.instanceTicker }}</SearchLabel></template>
	</MkSelect>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import { watch } from 'vue';
import MkSelect from '@/components/MkSelect.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';
import { suggestReload } from '@/utility/reload-suggest.js';

const instanceTicker = prefer.model('instanceTicker');

watch(instanceTicker, () => {
	suggestReload();
});
</script>

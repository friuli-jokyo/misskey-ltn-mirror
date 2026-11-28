<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="contextMenu">
	<MkSelect
		v-model="contextMenu"
		:items="[
			{ label: i18n.ts._contextMenu.app, value: 'app' },
			{ label: i18n.ts._contextMenu.appWithShift, value: 'appWithShift' },
			{ label: i18n.ts._contextMenu.native, value: 'native' },
		]"
	>
		<template #label><SearchLabel>{{ i18n.ts._contextMenu.title }}</SearchLabel></template>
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

const contextMenu = prefer.model('contextMenu');

watch(contextMenu, () => {
	suggestReload();
});
</script>

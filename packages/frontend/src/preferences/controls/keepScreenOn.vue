<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="keepScreenOn">
	<MkSwitch v-model="keepScreenOn">
		<template #label><SearchLabel>{{ i18n.ts.keepScreenOn }}</SearchLabel></template>
	</MkSwitch>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import { watch } from 'vue';
import MkSwitch from '@/components/MkSwitch.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';
import { suggestReload } from '@/utility/reload-suggest.js';

const keepScreenOn = prefer.model('keepScreenOn');

watch(keepScreenOn, () => {
	suggestReload();
});
</script>

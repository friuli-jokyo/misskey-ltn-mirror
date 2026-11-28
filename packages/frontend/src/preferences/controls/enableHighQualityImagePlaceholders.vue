<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="enableHighQualityImagePlaceholders">
	<MkSwitch v-model="enableHighQualityImagePlaceholders">
		<template #label><SearchLabel>{{ i18n.ts._settings.enableHighQualityImagePlaceholders }}</SearchLabel></template>
		<template #caption><SearchText>{{ i18n.ts.turnOffToImprovePerformance }}</SearchText></template>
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

const enableHighQualityImagePlaceholders = prefer.model('enableHighQualityImagePlaceholders');

watch(enableHighQualityImagePlaceholders, () => {
	suggestReload();
});
</script>

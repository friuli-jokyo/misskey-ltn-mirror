<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="makeEveryTextElementsSelectable">
	<MkSwitch v-model="makeEveryTextElementsSelectable">
		<template #label><SearchLabel>{{ i18n.ts._settings.makeEveryTextElementsSelectable }}</SearchLabel></template>
		<template #caption>{{ i18n.ts._settings.makeEveryTextElementsSelectable_description }}</template>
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

const makeEveryTextElementsSelectable = prefer.model('makeEveryTextElementsSelectable');

watch(makeEveryTextElementsSelectable, () => {
	suggestReload();
});
</script>

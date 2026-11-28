<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="emojiPickerStyle">
	<MkSelect
		v-model="emojiPickerStyle" :items="[
			{ label: i18n.ts.auto, value: 'auto' },
			{ label: i18n.ts.popup, value: 'popup' },
			{ label: i18n.ts.drawer, value: 'drawer' },
		]"
	>
		<template #label><SearchLabel>{{ i18n.ts.style }}</SearchLabel></template>
		<template #caption>{{ i18n.ts.needReloadToApply }}</template>
	</MkSelect>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkSelect from '@/components/MkSelect.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const emojiPickerStyle = prefer.model('emojiPickerStyle');
</script>

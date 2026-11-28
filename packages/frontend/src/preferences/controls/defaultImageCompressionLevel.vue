<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="defaultImageCompressionLevel">
	<MkSelect
		v-model="defaultImageCompressionLevel" :items="[
			{ label: i18n.ts.none, value: 0 },
			{ label: `${i18n.ts.low} (${i18n.ts._compression._quality.high}; ${i18n.ts._compression._size.large})`, value: 1 },
			{ label: `${i18n.ts.medium} (${i18n.ts._compression._quality.medium}; ${i18n.ts._compression._size.medium})`, value: 2 },
			{ label: `${i18n.ts.high} (${i18n.ts._compression._quality.low}; ${i18n.ts._compression._size.small})`, value: 3 },
		]"
	>
		<template #label><SearchLabel>{{ i18n.ts.defaultCompressionLevel }}</SearchLabel></template>
		<template #caption><div v-html="i18n.ts.defaultCompressionLevel_description"></div></template>
	</MkSelect>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkSelect from '@/components/MkSelect.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const defaultImageCompressionLevel = prefer.model('defaultImageCompressionLevel');
</script>

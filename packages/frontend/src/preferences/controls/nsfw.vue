<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="nsfw">
	<MkSelect
		v-model="nsfw"
		:items="[
			{ label: i18n.ts._displayOfSensitiveMedia.respect, value: 'respect' },
			{ label: i18n.ts._displayOfSensitiveMedia.ignore, value: 'ignore' },
			{ label: i18n.ts._displayOfSensitiveMedia.force, value: 'force' },
		]"
	>
		<template #label><SearchLabel>{{ i18n.ts.displayOfSensitiveMedia }}</SearchLabel></template>
	</MkSelect>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkSelect from '@/components/MkSelect.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const nsfw = prefer.model('nsfw');
</script>

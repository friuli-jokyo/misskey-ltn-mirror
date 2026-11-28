<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="keepOriginalFilename">
	<MkSwitch v-model="keepOriginalFilename">
		<template #label><SearchLabel>{{ i18n.ts.keepOriginalFilename }}</SearchLabel></template>
		<template #caption><SearchText>{{ i18n.ts.keepOriginalFilenameDescription }}</SearchText></template>
	</MkSwitch>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkSwitch from '@/components/MkSwitch.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const keepOriginalFilename = prefer.model('keepOriginalFilename');
</script>

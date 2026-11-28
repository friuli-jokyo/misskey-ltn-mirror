<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="collapseRenotes">
	<MkSwitch v-model="collapseRenotes">
		<template #label><SearchLabel>{{ i18n.ts.collapseRenotes }}</SearchLabel></template>
		<template #caption><SearchText>{{ i18n.ts.collapseRenotesDescription }}</SearchText></template>
	</MkSwitch>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkSwitch from '@/components/MkSwitch.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const collapseRenotes = prefer.model('collapseRenotes');
</script>

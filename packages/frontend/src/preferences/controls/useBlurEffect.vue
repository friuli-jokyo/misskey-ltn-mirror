<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="useBlurEffect">
	<MkSwitch v-model="useBlurEffect">
		<template #label><SearchLabel>{{ i18n.ts.useBlurEffect }}</SearchLabel></template>
		<template #caption><SearchText>{{ i18n.ts.turnOffToImprovePerformance }}</SearchText></template>
	</MkSwitch>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkSwitch from '@/components/MkSwitch.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const useBlurEffect = prefer.model('useBlurEffect');
</script>

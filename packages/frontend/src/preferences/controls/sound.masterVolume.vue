<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="sound.masterVolume">
	<MkRange v-model="masterVolume" :min="0" :max="1" :step="0.05" :textConverter="(v) => `${Math.floor(v * 100)}%`">
		<template #label><SearchLabel>{{ i18n.ts.masterVolume }}</SearchLabel></template>
	</MkRange>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkRange from '@/components/MkRange.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const masterVolume = prefer.model('sound.masterVolume');
</script>

<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="autoOpenCws">
	<MkTextarea v-model="autoOpenCwsText">
		<template #label><SearchLabel>{{ i18n.ts.autoOpenCWs }}</SearchLabel></template>
	</MkTextarea>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import MkTextarea from '@/components/MkTextarea.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const autoOpenCws = prefer.model('autoOpenCws');
const autoOpenCwsText = computed({
	get() {
		return autoOpenCws.value.join('\n');
	},
	set(value: string) {
		prefer.commit('autoOpenCws', value.split('\n').filter(v => v));
	},
});
</script>

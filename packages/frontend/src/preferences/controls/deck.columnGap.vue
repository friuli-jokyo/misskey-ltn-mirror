<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="deck.columnGap">
	<MkRange v-model="columnGap" :min="3" :max="100" :step="1" :continuousUpdate="true">
		<template #label><SearchLabel>{{ i18n.ts._deck.columnGap }}</SearchLabel></template>
	</MkRange>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkRange from '@/components/MkRange.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const columnGap = prefer.model('deck.columnGap');
</script>

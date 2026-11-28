<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="deck.columnAlign">
	<MkRadios
		v-model="columnAlign"
		:options="[
			{ value: 'left', label: i18n.ts.left },
			{ value: 'center', label: i18n.ts.center },
		]"
	>
		<template #label><SearchLabel>{{ i18n.ts._deck.columnAlign }}</SearchLabel></template>
	</MkRadios>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkRadios from '@/components/MkRadios.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const columnAlign = prefer.model('deck.columnAlign');
</script>

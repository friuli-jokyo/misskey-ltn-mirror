<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="deck.menuPosition">
	<MkRadios
		v-model="menuPosition"
		:options="[
			{ value: 'right', label: i18n.ts.right },
			{ value: 'bottom', label: i18n.ts.bottom },
		]"
	>
		<template #label><SearchLabel>{{ i18n.ts._deck.deckMenuPosition }}</SearchLabel></template>
	</MkRadios>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkRadios from '@/components/MkRadios.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const menuPosition = prefer.model('deck.menuPosition');
</script>

<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="deck.navbarPosition">
	<MkRadios
		v-model="navbarPosition"
		:options="[
			{ value: 'left', label: i18n.ts.left },
			{ value: 'top', label: i18n.ts.top },
			{ value: 'bottom', label: i18n.ts.bottom },
		]"
	>
		<template #label><SearchLabel>{{ i18n.ts._deck.navbarPosition }}</SearchLabel></template>
	</MkRadios>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkRadios from '@/components/MkRadios.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const navbarPosition = prefer.model('deck.navbarPosition');
</script>

<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="adaptiveReactionsDisplaySize">
	<MkSwitch v-model="adaptiveReactionsDisplaySize">
		<template #label><SearchLabel>{{ i18n.ts.adaptiveReactionsDisplaySize }}</SearchLabel></template>
	</MkSwitch>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkSwitch from '@/components/MkSwitch.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const adaptiveReactionsDisplaySize = prefer.model('adaptiveReactionsDisplaySize');
</script>

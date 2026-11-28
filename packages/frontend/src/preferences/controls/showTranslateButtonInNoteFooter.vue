<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="showTranslateButtonInNoteFooter">
	<MkSwitch v-model="showTranslateButtonInNoteFooter">
		<template #label><SearchLabel>{{ i18n.ts.showTranslateButtonInNoteFooter }}</SearchLabel></template>
	</MkSwitch>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkSwitch from '@/components/MkSwitch.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const showTranslateButtonInNoteFooter = prefer.model('showTranslateButtonInNoteFooter');
</script>

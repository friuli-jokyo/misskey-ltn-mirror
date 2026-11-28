<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="showAvatarDecorations">
	<MkSwitch v-model="showAvatarDecorations">
		<template #label><SearchLabel>{{ i18n.ts.showAvatarDecorations }}</SearchLabel></template>
	</MkSwitch>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkSwitch from '@/components/MkSwitch.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const showAvatarDecorations = prefer.model('showAvatarDecorations');
</script>

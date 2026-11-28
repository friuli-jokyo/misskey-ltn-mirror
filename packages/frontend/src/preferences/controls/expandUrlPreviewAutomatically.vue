<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="expandUrlPreviewAutomatically">
	<MkSwitch v-model="expandUrlPreviewAutomatically">
		<template #label><SearchLabel>{{ i18n.ts._settings.expandUrlPreviewAutomatically }}</SearchLabel></template>
	</MkSwitch>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkSwitch from '@/components/MkSwitch.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const expandUrlPreviewAutomatically = prefer.model('expandUrlPreviewAutomatically');
</script>

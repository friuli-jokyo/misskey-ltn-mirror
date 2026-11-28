<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="showReactedUserAvatars">
	<MkSwitch v-model="showReactedUserAvatars">
		<template #label><SearchLabel>{{ i18n.ts.showReactedUserAvatars }}</SearchLabel></template>
	</MkSwitch>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkSwitch from '@/components/MkSwitch.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const showReactedUserAvatars = prefer.model('showReactedUserAvatars');
</script>

<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="serverDisconnectedBehavior">
	<MkSelect
		v-model="serverDisconnectedBehavior"
		:items="[
			{ label: i18n.ts._serverDisconnectedBehavior.reload, value: 'reload' },
			{ label: i18n.ts._serverDisconnectedBehavior.dialog, value: 'dialog' },
			{ label: i18n.ts._serverDisconnectedBehavior.quiet, value: 'quiet' },
		]"
	>
		<template #label><SearchLabel>{{ i18n.ts.whenServerDisconnected }}</SearchLabel></template>
	</MkSelect>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkSelect from '@/components/MkSelect.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const serverDisconnectedBehavior = prefer.model('serverDisconnectedBehavior');
</script>

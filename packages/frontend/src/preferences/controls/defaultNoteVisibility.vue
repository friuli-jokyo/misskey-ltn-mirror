<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="defaultNoteVisibility">
	<MkSelect
		v-model="defaultNoteVisibility"
		:items="[
			{ label: i18n.ts._visibility.public, value: 'public' },
			{ label: i18n.ts._visibility.home, value: 'home' },
			{ label: i18n.ts._visibility.followers, value: 'followers' },
			{ label: i18n.ts._visibility.specified, value: 'specified' },
		]"
	>
	</MkSelect>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkSelect from '@/components/MkSelect.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const defaultNoteVisibility = prefer.model('defaultNoteVisibility');
</script>

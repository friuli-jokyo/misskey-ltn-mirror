<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="notificationStackAxis">
	<MkRadios
		v-model="notificationStackAxis"
		:options="[
			{ value: 'vertical', label: i18n.ts.vertical, icon: 'ti ti-carousel-vertical' },
			{ value: 'horizontal', label: i18n.ts.horizontal, icon: 'ti ti-carousel-horizontal' },
		]"
	>
		<template #label><SearchLabel>{{ i18n.ts.stackAxis }}</SearchLabel></template>
	</MkRadios>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkRadios from '@/components/MkRadios.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const notificationStackAxis = prefer.model('notificationStackAxis');
</script>

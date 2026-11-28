<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="emojiPickerScale">
	<MkRadios
		v-model="emojiPickerScale"
		:options="emojiPickerScaleDef"
	>
		<template #label><SearchLabel>{{ i18n.ts.size }}</SearchLabel></template>
	</MkRadios>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import type { MkRadiosOption } from '@/components/MkRadios.vue';
import MkRadios from '@/components/MkRadios.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const emojiPickerScale = prefer.model('emojiPickerScale');
const emojiPickerScaleDef = [
	{ label: i18n.ts.small, value: 1 },
	{ label: i18n.ts.medium, value: 2 },
	{ label: i18n.ts.large, value: 3 },
	{ label: i18n.ts.large + '+', value: 4 },
	{ label: i18n.ts.large + '++', value: 5 },
] as MkRadiosOption<number>[];
</script>

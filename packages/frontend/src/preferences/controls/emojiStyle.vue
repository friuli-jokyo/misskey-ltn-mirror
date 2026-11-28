<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="emojiStyle">
	<div>
		<MkRadios
			v-model="emojiStyle"
			:options="[
				{ value: 'native', label: i18n.ts.native },
				{ value: 'fluentEmoji', label: 'Fluent Emoji' },
				{ value: 'twemoji', label: 'Twemoji' },
			]"
		>
			<template #label><SearchLabel>{{ i18n.ts.emojiStyle }}</SearchLabel></template>
		</MkRadios>
		<div style="margin: 8px 0 0 0; font-size: 1.5em;"><Mfm :key="emojiStyle" text="🍮🍦🍭🍩🍰🍫🍬🥞🍪"/></div>
	</div>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkRadios from '@/components/MkRadios.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const emojiStyle = prefer.model('emojiStyle');
</script>

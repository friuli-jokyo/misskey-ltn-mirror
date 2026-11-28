<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="chat.sendOnEnter">
	<MkSwitch v-model="chatSendOnEnter">
		<template #label><SearchLabel>{{ i18n.ts._settings._chat.sendOnEnter }}</SearchLabel></template>
		<template #caption>
			<div class="_gaps_s">
				<div>
					<b>{{ i18n.ts._settings.ifOn }}:</b>
					<div>{{ i18n.ts._chat.send }}: Enter</div>
					<div>{{ i18n.ts._chat.newline }}: Shift + Enter</div>
				</div>
				<div>
					<b>{{ i18n.ts._settings.ifOff }}:</b>
					<div>{{ i18n.ts._chat.send }}: Ctrl + Enter</div>
					<div>{{ i18n.ts._chat.newline }}: Enter</div>
				</div>
			</div>
		</template>
	</MkSwitch>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkSwitch from '@/components/MkSwitch.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const chatSendOnEnter = prefer.model('chat.sendOnEnter');
</script>

<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker path="/settings/sounds" :label="i18n.ts.sounds" :keywords="['sounds']" icon="ti ti-music">
	<div class="_gaps_m">
		<MkFeatureBanner icon="/fluent-emoji/1f50a.png" color="#ff006f">
			<SearchText>{{ i18n.ts._settings.soundsBanner }}</SearchText>
		</MkFeatureBanner>

		<SearchMarker :keywords="['mute']">
			<XSoundNotUseSound/>
		</SearchMarker>

		<SearchMarker :keywords="['active', 'mute']">
			<XSoundUseSoundOnlyWhenActive/>
		</SearchMarker>

		<SearchMarker :keywords="['volume', 'master']">
			<XSoundMasterVolume/>
		</SearchMarker>

		<FormSection>
			<template #label>{{ i18n.ts.sounds }}</template>
			<div class="_gaps_s">
				<SearchMarker>
					<XSoundOnNoteMy/>
				</SearchMarker>
				<SearchMarker>
					<XSoundOnNote/>
				</SearchMarker>
				<SearchMarker>
					<XSoundOnNotification/>
				</SearchMarker>
				<SearchMarker>
					<XSoundOnReaction/>
				</SearchMarker>
				<SearchMarker>
					<XSoundOnChatMessage/>
				</SearchMarker>
			</div>
		</FormSection>

		<MkButton danger @click="reset()"><i class="ti ti-reload"></i> {{ i18n.ts.default }}</MkButton>
	</div>
</SearchMarker>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import type { Ref } from 'vue';
import type { OperationType } from '@/utility/sound.js';
import type { SoundStore } from '@/preferences/def.js';
import { prefer } from '@/preferences.js';
import MkButton from '@/components/MkButton.vue';
import FormSection from '@/components/form/section.vue';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { PREF_DEF } from '@/preferences/def.js';
import MkFeatureBanner from '@/components/MkFeatureBanner.vue';
import { getInitialPrefValue } from '@/preferences/manager.js';
import XSoundNotUseSound from '@/preferences/controls/sound.notUseSound.vue';
import XSoundUseSoundOnlyWhenActive from '@/preferences/controls/sound.useSoundOnlyWhenActive.vue';
import XSoundMasterVolume from '@/preferences/controls/sound.masterVolume.vue';
import XSoundOnNoteMy from '@/preferences/controls/sound.on.noteMy.vue';
import XSoundOnNote from '@/preferences/controls/sound.on.note.vue';
import XSoundOnNotification from '@/preferences/controls/sound.on.notification.vue';
import XSoundOnReaction from '@/preferences/controls/sound.on.reaction.vue';
import XSoundOnChatMessage from '@/preferences/controls/sound.on.chatMessage.vue';

const sounds = ref<Record<OperationType, Ref<SoundStore>>>({
	note: prefer.r['sound.on.note'],
	noteMy: prefer.r['sound.on.noteMy'],
	notification: prefer.r['sound.on.notification'],
	reaction: prefer.r['sound.on.reaction'],
	chatMessage: prefer.r['sound.on.chatMessage'],
});

function reset() {
	for (const sound of Object.keys(sounds.value) as Array<keyof typeof sounds.value>) {
		const v = getInitialPrefValue(`sound.on.${sound}`);
		prefer.commit(`sound.on.${sound}`, v);
		sounds.value[sound] = v;
	}
}

const headerActions = computed(() => []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts.sounds,
	icon: 'ti ti-music',
}));
</script>

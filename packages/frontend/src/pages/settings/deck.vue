<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker path="/settings/deck" :label="i18n.ts.deck" :keywords="['deck', 'ui']" icon="ti ti-columns">
	<div class="_gaps_m">
		<SearchMarker :keywords="['sync', 'profiles', 'devices']">
			<MkSwitch :modelValue="profilesSyncEnabled" @update:modelValue="changeProfilesSyncEnabled">
				<template #label><i class="ti ti-cloud-cog"></i> <SearchLabel>{{ i18n.ts._deck.enableSyncBetweenDevicesForProfiles }}</SearchLabel></template>
			</MkSwitch>
		</SearchMarker>

		<hr>

		<SearchMarker :keywords="['ui', 'root', 'page']">
			<XDeckUseSimpleUiForNonRootPages/>
		</SearchMarker>

		<SearchMarker :keywords="['default', 'navigation', 'behaviour', 'window']">
			<XDeckNavWindow/>
		</SearchMarker>

		<SearchMarker :keywords="['always', 'show', 'main', 'column']">
			<XDeckAlwaysShowMainColumn/>
		</SearchMarker>

		<SearchMarker :keywords="['column', 'align']">
			<XDeckColumnAlign/>
		</SearchMarker>

		<SearchMarker :keywords="['menu', 'position']">
			<XDeckMenuPosition/>
		</SearchMarker>

		<SearchMarker :keywords="['navbar', 'position']">
			<XDeckNavbarPosition/>
		</SearchMarker>

		<SearchMarker :keywords="['column', 'gap', 'margin']">
			<XDeckColumnGap/>
		</SearchMarker>

		<SearchMarker :keywords="['wallpaper']">
			<XDeckWallpaper/>
		</SearchMarker>
	</div>
</SearchMarker>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import MkSwitch from '@/components/MkSwitch.vue';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { prefer } from '@/preferences.js';
import XDeckUseSimpleUiForNonRootPages from '@/preferences/controls/deck.useSimpleUiForNonRootPages.vue';
import XDeckNavWindow from '@/preferences/controls/deck.navWindow.vue';
import XDeckAlwaysShowMainColumn from '@/preferences/controls/deck.alwaysShowMainColumn.vue';
import XDeckColumnAlign from '@/preferences/controls/deck.columnAlign.vue';
import XDeckMenuPosition from '@/preferences/controls/deck.menuPosition.vue';
import XDeckNavbarPosition from '@/preferences/controls/deck.navbarPosition.vue';
import XDeckColumnGap from '@/preferences/controls/deck.columnGap.vue';
import XDeckWallpaper from '@/preferences/controls/deck.wallpaper.vue';

const profilesSyncEnabled = ref(prefer.isSyncEnabled('deck.profiles'));

function changeProfilesSyncEnabled(value: boolean) {
	if (value) {
		prefer.enableSync('deck.profiles').then((res) => {
			if (res == null) return;
			if (res.enabled) profilesSyncEnabled.value = true;
		});
	} else {
		prefer.disableSync('deck.profiles');
		profilesSyncEnabled.value = false;
	}
}

const headerActions = computed(() => []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts.deck,
	icon: 'ti ti-columns',
}));
</script>

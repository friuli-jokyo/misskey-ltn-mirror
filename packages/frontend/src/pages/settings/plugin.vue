<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker path="/settings/plugin" :label="i18n.ts.plugins" :keywords="['plugin', 'addon', 'extension']" icon="ti ti-plug">
	<div class="_gaps_m">
		<MkFeatureBanner icon="/fluent-emoji/1f50c.png" color="#ffbb00">
			<SearchText>{{ i18n.ts._settings.pluginBanner }}</SearchText>
		</MkFeatureBanner>

		<MkInfo v-if="isSafeMode" warn>{{ i18n.ts.pluginsAreDisabledBecauseSafeMode }}</MkInfo>

		<FormLink v-else to="/settings/plugin/install"><template #icon><i class="ti ti-download"></i></template>{{ i18n.ts._plugin.install }}</FormLink>

		<XPlugins/>
	</div>
</SearchMarker>
</template>

<script lang="ts" setup>
import { nextTick, ref, computed } from 'vue';
import { isSafeMode } from '@@/js/config.js';
import FormLink from '@/components/form/link.vue';
import MkFeatureBanner from '@/components/MkFeatureBanner.vue';
import MkInfo from '@/components/MkInfo.vue';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import XPlugins from '@/preferences/controls/plugins.vue';

const headerActions = computed(() => []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts.plugins,
	icon: 'ti ti-plug',
}));
</script>

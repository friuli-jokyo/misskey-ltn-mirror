<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker path="/settings/emoji-palette" :label="i18n.ts.emojiPalette" :keywords="['emoji', 'palette']" icon="ti ti-mood-happy">
	<div class="_gaps_m">
		<MkFeatureBanner icon="/fluent-emoji/1f3a8.png" color="#ff9100">
			<SearchText>{{ i18n.ts._settings.emojiPaletteBanner }}</SearchText>
		</MkFeatureBanner>

		<FormSection first>
			<template #label>{{ i18n.ts._emojiPalette.palettes }}</template>

			<SearchMarker :label="i18n.ts._emojiPalette.palettes">
				<XEmojiPalettes/>
			</SearchMarker>
		</FormSection>

		<FormSection>
			<div class="_gaps_m">
				<SearchMarker :keywords="['sync', 'palettes', 'devices']">
					<MkSwitch :modelValue="palettesSyncEnabled" @update:modelValue="changePalettesSyncEnabled">
						<template #label><i class="ti ti-cloud-cog"></i> <SearchLabel>{{ i18n.ts._emojiPalette.enableSyncBetweenDevicesForPalettes }}</SearchLabel></template>
					</MkSwitch>
				</SearchMarker>
			</div>
		</FormSection>

		<FormSection>
			<div class="_gaps_m">
				<SearchMarker :keywords="['main', 'palette']">
					<XEmojiPaletteForMain/>
				</SearchMarker>

				<SearchMarker :keywords="['reaction', 'palette']">
					<XEmojiPaletteForReaction/>
				</SearchMarker>
			</div>
		</FormSection>

		<SearchMarker :keywords="['emoji', 'picker', 'display']">
			<FormSection>
				<template #label><SearchLabel>{{ i18n.ts.emojiPickerDisplay }}</SearchLabel></template>

				<div class="_gaps_m">
					<SearchMarker :keywords="['emoji', 'picker', 'scale', 'size']">
						<XEmojiPickerScale/>
					</SearchMarker>

					<SearchMarker :keywords="['emoji', 'picker', 'width', 'column', 'size']">
						<XEmojiPickerWidth/>
					</SearchMarker>

					<SearchMarker :keywords="['emoji', 'picker', 'height', 'size']">
						<XEmojiPickerHeight/>
					</SearchMarker>

					<SearchMarker :keywords="['emoji', 'picker', 'style']">
						<XEmojiPickerStyle/>
					</SearchMarker>

					<MkButton @click="previewPicker"><i class="ti ti-eye"></i> {{ i18n.ts.preview }}</MkButton>
				</div>
			</FormSection>
		</SearchMarker>
	</div>
</SearchMarker>
</template>

<script lang="ts" setup>
import { ref, watch } from 'vue';
import MkFeatureBanner from '@/components/MkFeatureBanner.vue';
import MkButton from '@/components/MkButton.vue';
import FormSection from '@/components/form/section.vue';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import MkFolder from '@/components/MkFolder.vue';
import { prefer } from '@/preferences.js';
import MkSwitch from '@/components/MkSwitch.vue';
import { emojiPicker } from '@/utility/emoji-picker.js';
import XEmojiPalettes from '@/preferences/controls/emojiPalettes.vue';
import XEmojiPaletteForMain from '@/preferences/controls/emojiPaletteForMain.vue';
import XEmojiPaletteForReaction from '@/preferences/controls/emojiPaletteForReaction.vue';
import XEmojiPickerScale from '@/preferences/controls/emojiPickerScale.vue';
import XEmojiPickerWidth from '@/preferences/controls/emojiPickerWidth.vue';
import XEmojiPickerHeight from '@/preferences/controls/emojiPickerHeight.vue';
import XEmojiPickerStyle from '@/preferences/controls/emojiPickerStyle.vue';

const palettesSyncEnabled = ref(prefer.isSyncEnabled('emojiPalettes'));

function changePalettesSyncEnabled(value: boolean) {
	if (value) {
		prefer.enableSync('emojiPalettes').then((res) => {
			if (res == null) return;
			if (res.enabled) palettesSyncEnabled.value = true;
		});
	} else {
		prefer.disableSync('emojiPalettes');
		palettesSyncEnabled.value = false;
	}
}

function getHTMLElement(ev: PointerEvent): HTMLElement {
	const target = ev.currentTarget ?? ev.target;
	return target as HTMLElement;
}

function previewPicker(ev: PointerEvent) {
	emojiPicker.show(getHTMLElement(ev));
}

definePage(() => ({
	title: i18n.ts.emojiPalette,
	icon: 'ti ti-mood-happy',
}));
</script>

<style lang="scss" module>
.emojis {
  padding: 12px;
  font-size: 1.1em;
}

.emojisItem {
  display: inline-block;
  padding: 8px;
  cursor: move;
}

.emojisAdd {
  display: inline-block;
  padding: 8px;
}

.editorCaption {
	font-size: 0.85em;
	padding: 8px 0 0 0;
	color: color(from var(--MI_THEME-fg) srgb r g b / 0.75);
}
</style>

<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkFolder :defaultOpen="true" :max-height="500">
	<template #icon><slot name="icon"></slot></template>
	<template #label><slot name="label"></slot></template>
	<template #caption>{{ themeName }}</template>

	<div class="_gaps_m">
		<FormSection v-if="instanceKindTheme != null" first>
			<template #label>{{ i18n.ts._theme.instanceTheme }}</template>
			<div :class="$style.themeSelect">
				<div :class="$style.themeItemOuter">
					<input
						:id="`themeRadio_${instanceKindTheme.id}`"
						v-model="themeId"
						type="radio"
						:name="prefKey"
						:class="$style.themeRadio"
						:value="instanceKindTheme.id"
					/>
					<label :for="`themeRadio_${instanceKindTheme.id}`" :class="$style.themeItemRoot" class="_button" draggable="true" @dragstart="onThemeDragstart($event, instanceKindTheme)" @contextmenu.prevent.stop="onThemeContextmenu(instanceKindTheme, $event)">
						<MkThemePreview :theme="instanceKindTheme" :class="$style.themeItemPreview"/>
						<div :class="$style.themeItemCaption">{{ instanceKindTheme.name }}</div>
					</label>
				</div>
			</div>
		</FormSection>

		<FormSection v-if="installedKindThemes.length > 0" :first="instanceKindTheme == null">
			<template #label>{{ i18n.ts._theme.installedThemes }}</template>
			<div :class="$style.themeSelect">
				<div v-for="theme in installedKindThemes" :class="$style.themeItemOuter">
					<input
						:id="`themeRadio_${theme.id}`"
						v-model="themeId"
						type="radio"
						:name="prefKey"
						:class="$style.themeRadio"
						:value="theme.id"
					/>
					<label :for="`themeRadio_${theme.id}`" :class="$style.themeItemRoot" class="_button" draggable="true" @dragstart="onThemeDragstart($event, theme)" @contextmenu.prevent.stop="onThemeContextmenu(theme, $event)">
						<MkThemePreview :theme="theme" :class="$style.themeItemPreview"/>
						<div :class="$style.themeItemCaption">{{ theme.name }}</div>
					</label>
				</div>
			</div>
		</FormSection>

		<FormSection :first="installedKindThemes.length === 0 && instanceKindTheme == null">
			<template #label>{{ i18n.ts._theme.builtinThemes }}</template>
			<div :class="$style.themeSelect">
				<div v-for="theme in builtinKindThemes" :class="$style.themeItemOuter">
					<input
						:id="`themeRadio_${theme.id}`"
						v-model="themeId"
						type="radio"
						:name="prefKey"
						:class="$style.themeRadio"
						:value="theme.id"
					/>
					<label :for="`themeRadio_${theme.id}`" :class="$style.themeItemRoot" class="_button" draggable="true" @dragstart="onThemeDragstart($event, theme)" @contextmenu.prevent.stop="onThemeContextmenu(theme, $event)">
						<MkThemePreview :theme="theme" :class="$style.themeItemPreview"/>
						<div :class="$style.themeItemCaption">{{ theme.name }}</div>
					</label>
				</div>
			</div>
		</FormSection>
	</div>
</MkFolder>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import JSON5 from 'json5';
import defaultLightTheme from '@@/themes/l-light.json5';
import defaultDarkTheme from '@@/themes/d-green-lime.json5';
import type { Theme } from '@@/js/theme.js';
import * as os from '@/os.js';
import FormSection from '@/components/form/section.vue';
import MkFolder from '@/components/MkFolder.vue';
import MkThemePreview from '@/components/MkThemePreview.vue';
import { removeTheme } from '@/theme.js';
import { getBuiltinThemes } from '@@/js/theme.js';
import { i18n } from '@/i18n.js';
import { instance } from '@/instance.js';
import { uniqueBy } from '@/utility/array.js';
import { prefer } from '@/preferences.js';
import { copyToClipboard } from '@/utility/copy-to-clipboard.js';
import { setPlainDragData } from '@/drag-and-drop.js';

const props = defineProps<{
	kind: 'light' | 'dark';
}>();

const installedThemes = prefer.r.themes;
const builtinThemes = ref<Theme[]>([]);
getBuiltinThemes().then(themes => {
	builtinThemes.value = themes;
});

const instanceDarkTheme = computed<Theme | null>(() => instance.defaultDarkTheme ? JSON5.parse(instance.defaultDarkTheme) : null);
const instanceLightTheme = computed<Theme | null>(() => instance.defaultLightTheme ? JSON5.parse(instance.defaultLightTheme) : null);
const instanceKindTheme = computed(() => props.kind === 'light' ? instanceLightTheme.value : instanceDarkTheme.value);
const installedKindThemes = computed(() => installedThemes.value.filter(t => t.base === props.kind || t.kind === props.kind));
const builtinKindThemes = computed(() => builtinThemes.value.filter(t => t.base === props.kind || t.kind === props.kind));
const themes = computed(() => uniqueBy([instanceDarkTheme.value, instanceLightTheme.value, ...builtinThemes.value, ...installedThemes.value].filter(x => x != null), theme => theme.id));

const prefKey = props.kind === 'light' ? 'lightTheme' : 'darkTheme';
const defaultKindTheme = props.kind === 'light' ? defaultLightTheme : defaultDarkTheme;
const currentTheme = prefer.r[prefKey];
const themeName = computed(() => currentTheme.value?.name ?? defaultKindTheme.name);
const themeId = computed({
	get() {
		return currentTheme.value ? currentTheme.value.id : defaultKindTheme.id;
	},
	set(id) {
		const t = themes.value.find(x => x.id === id);
		if (t) { // テーマエディタでテーマを作成したときなどは、themesに反映されないため undefined になる
			prefer.commit(prefKey, t);
		}
	},
});

function onThemeContextmenu(theme: Theme, ev: PointerEvent) {
	os.contextMenu([{
		type: 'label',
		text: theme.name,
	}, {
		icon: 'ti ti-clipboard',
		text: i18n.ts._theme.copyThemeCode,
		action: () => {
			copyToClipboard(JSON5.stringify(theme, null, '\t'));
		},
	}, {
		icon: 'ti ti-trash',
		text: i18n.ts.delete,
		danger: true,
		action: () => {
			removeTheme(theme);
		},
	}], ev);
}

function onThemeDragstart(ev: DragEvent, theme: Theme) {
	if (!ev.dataTransfer) return;

	ev.dataTransfer.effectAllowed = 'copy';
	setPlainDragData(ev, JSON5.stringify(theme, null, '\t'));
}
</script>

<style module>
.themeSelect {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
	gap: var(--MI-margin);
}

.themeItemOuter {
	position: relative;
}

.themeRadio {
	position: absolute;
	clip: rect(0, 0, 0, 0);
	pointer-events: none;
}

.themeItemRoot {
	position: relative;
	display: block;
	overflow: clip;
	box-sizing: border-box;
	border: 2px solid var(--MI_THEME-divider);
	border-radius: var(--MI-radius);
}

.themeRadio:focus-visible + .themeItemRoot {
	outline: 2px solid var(--MI_THEME-focus);
	outline-offset: 2px;
}

.themeRadio:checked + .themeItemRoot {
	border-color: var(--MI_THEME-accent);
}

.themeItemPreview {
	display: block;
	width: calc(100% + 2px);
	height: auto;
	margin-left: -1px;
	border-bottom: 1px solid var(--MI_THEME-divider);
}

.themeItemCaption {
	box-sizing: border-box;
	padding: 8px 12px;
	text-align: center;
	font-size: 80%;
}
</style>

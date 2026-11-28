<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkWindow
	ref="windowEl"
	:initialWidth="400"
	:initialHeight="500"
	:canResize="true"
	@close="windowEl?.close()"
	@closed="emit('closed')"
>
	<template v-if="item" #header>:{{ item.code }}:</template>
	<template v-else #header>{{ i18n.ts.addEmoji }}</template>

	<div style="display: flex; flex-direction: column; min-height: 100%;">
		<div class="_spacer" style="--MI_SPACER-min: 20px; --MI_SPACER-max: 28px; flex-grow: 1;">
			<div class="_gaps_m">
				<div v-if="url != null" :class="$style.imgs">
					<div style="background: #000;" :class="$style.imgContainer">
						<img :src="url" :class="$style.img"/>
					</div>
					<div style="background: #222;" :class="$style.imgContainer">
						<img :src="url" :class="$style.img"/>
					</div>
					<div style="background: #ddd;" :class="$style.imgContainer">
						<img :src="url" :class="$style.img"/>
					</div>
					<div style="background: #fff;" :class="$style.imgContainer">
						<img :src="url" :class="$style.img"/>
					</div>
				</div>
				<MkButton rounded style="margin: 0 auto;" @click="changeImage">{{ i18n.ts.selectFile }}</MkButton>
				<MkInput v-model="code" autocapitalize="off">
					<template #prefix>:</template>
					<template #suffix>:</template>
				</MkInput>
				<MkInput v-model="name">
					<template #label>{{ i18n.ts.name }}</template>
				</MkInput>
				<MkTextarea v-model="description">
					<template #label>{{ i18n.ts.description }}</template>
				</MkTextarea>
				<MkInput v-model="aliases" autocapitalize="off">
					<template #label>{{ i18n.ts.tags }}</template>
					<template #caption>
						{{ i18n.ts.theKeywordWhenSearchingForCustomEmoji }}<br/>
						{{ i18n.ts.setMultipleBySeparatingWithSpace }}
					</template>
				</MkInput>
				<MkInput v-model="license" :mfmAutocomplete="true">
					<template #label>{{ i18n.ts.license }}</template>
				</MkInput>
				<MkButton v-if="item" danger :disabled="remove == null || saving" @click="del()"><i class="ti ti-trash"></i> {{ i18n.ts.delete }}</MkButton>
			</div>
		</div>
		<div :class="$style.footer">
			<MkButton primary rounded style="margin: 0 auto;" :disabled="!canDone || saving" @click="done"><i class="ti ti-check"></i> {{ item ? i18n.ts.update : i18n.ts.add }}</MkButton>
		</div>
	</div>
</MkWindow>
</template>

<script lang="ts" setup>
import { computed, ref, useTemplateRef } from 'vue';
import MkWindow from '@/components/MkWindow.vue';
import MkButton from '@/components/MkButton.vue';
import MkInput from '@/components/MkInput.vue';
import MkTextarea from '@/components/MkTextarea.vue';
import { i18n } from '@/i18n.js';
import { selectFile } from '@/utility/drive.js';

export type VersionEmojiItem = {
	expressionId?: string;
	fileId?: string;
	url: string;
	code: string;
	name: string;
	description: string;
	license: string;
	aliases: string;
};

const props = defineProps<{
	item?: VersionEmojiItem;
	usedCodes: string[];
	save: (item: VersionEmojiItem) => Promise<void>;
	remove?: () => Promise<void>;
}>();

const emit = defineEmits<{
	(ev: 'closed'): void;
}>();

const codeRegexp = /^[a-zA-Z0-9_+-]{1,128}$/;
const reservedCodeRegexp = /^_|_\d+$/;

const windowEl = useTemplateRef('windowEl');
const expressionId = ref(props.item?.expressionId);
const fileId = ref(props.item?.fileId);
const url = ref<string | null>(props.item?.url ?? null);
const code = ref(props.item?.code ?? '');
const name = ref(props.item?.name ?? '');
const description = ref(props.item?.description ?? '');
const aliases = ref(props.item?.aliases ?? '');
const license = ref(props.item?.license ?? '');
const saving = ref(false);

const canDone = computed(() => {
	const trimmed = code.value.trim();
	return url.value != null && codeRegexp.test(trimmed) && !reservedCodeRegexp.test(trimmed) && !props.usedCodes.includes(trimmed) && name.value.trim().length > 0;
});

async function changeImage(ev: PointerEvent) {
	const file = await selectFile({
		anchorElement: ev.currentTarget ?? ev.target,
		multiple: false,
	});
	expressionId.value = undefined;
	fileId.value = file.id;
	url.value = file.url;
}

async function done() {
	if (!canDone.value) return;
	saving.value = true;
	try {
		await props.save({
			expressionId: expressionId.value,
			fileId: fileId.value,
			url: url.value!,
			code: code.value.trim(),
			name: name.value.trim(),
			description: description.value,
			license: license.value,
			aliases: aliases.value,
		});
		windowEl.value?.close();
	} finally {
		saving.value = false;
	}
}

async function del() {
	if (props.remove == null) return;
	saving.value = true;
	try {
		await props.remove();
		windowEl.value?.close();
	} finally {
		saving.value = false;
	}
}
</script>

<style lang="scss" module>
.imgs {
	display: flex;
	gap: 8px;
	flex-wrap: wrap;
	justify-content: center;
}

.imgContainer {
	padding: 8px;
	border-radius: 6px;
}

.img {
	display: block;
	height: 64px;
	max-width: 100%;
	object-fit: contain;
}

.footer {
	position: sticky;
	z-index: 10000;
	bottom: 0;
	left: 0;
	padding: 12px;
	border-top: solid 0.5px var(--MI_THEME-divider);
	background: color(from var(--MI_THEME-bg) srgb r g b / 0.5);
	-webkit-backdrop-filter: var(--MI-blur, blur(15px));
	backdrop-filter: var(--MI-blur, blur(15px));
}
</style>

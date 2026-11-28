<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkFolder>
	<template #label><slot name="label"></slot></template>
	<template #suffix>{{ getSoundTypeName(sound.type) }}</template>
	<Suspense>
		<template #default>
			<XSound :def="sound" @update="(res) => updated(res)"/>
		</template>
		<template #fallback>
			<MkLoading/>
		</template>
	</Suspense>
</MkFolder>
</template>

<script lang="ts" setup>
import type { SoundType } from '@/utility/sound.js';
import type { SoundStore } from '@/preferences/def.js';
import XSound from '@/pages/settings/sounds.sound.vue';
import { prefer } from '@/preferences.js';
import MkFolder from '@/components/MkFolder.vue';
import { i18n } from '@/i18n.js';

const props = defineProps<{
	type: 'note' | 'noteMy' | 'notification' | 'reaction' | 'chatMessage';
}>();

const sound = prefer.r[`sound.on.${props.type}`];

function getSoundTypeName(f: SoundType): string {
	switch (f) {
		case null:
			return i18n.ts.none;
		case '_driveFile_':
			return i18n.ts._soundSettings.driveFile;
		default:
			return f;
	}
}

async function updated(res: { type: SoundType; fileId?: string; fileUrl?: string; volume: number; }) {
	const v: SoundStore = res.type === '_driveFile_' ? {
		type: res.type,
		fileId: res.fileId!,
		fileUrl: res.fileUrl!,
		volume: res.volume,
	} : {
		type: res.type,
		volume: res.volume,
	};

	prefer.commit(`sound.on.${props.type}`, v);
	sound.value = v;
}
</script>

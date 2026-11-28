<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkSwitch v-model="showSoftWordMutedWord">{{ i18n.ts.showMutedWord }}</MkSwitch>
</template>

<script lang="ts" setup>
import { watch } from 'vue';
import MkSwitch from '@/components/MkSwitch.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';
import { suggestReload } from '@/utility/reload-suggest.js';

const showSoftWordMutedWord = prefer.model('showSoftWordMutedWord');

watch([
	showSoftWordMutedWord,
], () => {
	suggestReload();
});
</script>

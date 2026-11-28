<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkSwitch v-model="skipNoteRender">
	<template #label>Enable note render skipping</template>
</MkSwitch>
</template>

<script lang="ts" setup>
import { watch } from 'vue';
import MkSwitch from '@/components/MkSwitch.vue';
import { prefer } from '@/preferences.js';
import { suggestReload } from '@/utility/reload-suggest.js';

const skipNoteRender = prefer.model('skipNoteRender');

watch(skipNoteRender, () => {
	suggestReload();
});
</script>

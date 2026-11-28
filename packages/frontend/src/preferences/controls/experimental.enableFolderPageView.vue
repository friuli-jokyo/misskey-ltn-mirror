<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkSwitch v-model="enableFolderPageView">
	<template #label>Enable folder page view</template>
</MkSwitch>
</template>

<script lang="ts" setup>
import MkSwitch from '@/components/MkSwitch.vue';
import { prefer } from '@/preferences.js';

const enableFolderPageView = prefer.model('experimental.enableFolderPageView');
</script>

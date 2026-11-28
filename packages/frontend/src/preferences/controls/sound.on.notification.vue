<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<XSoundOn type="notification">
	<template #label><SearchLabel>{{ i18n.ts._sfx.notification }}</SearchLabel></template>
</XSoundOn>
</template>

<script lang="ts" setup>
import XSoundOn from '@/pages/settings/sounds.on.vue';
import { i18n } from '@/i18n.js';
</script>

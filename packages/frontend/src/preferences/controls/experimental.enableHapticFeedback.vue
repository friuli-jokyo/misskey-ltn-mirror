<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkSwitch v-model="enableHapticFeedback">
	<template #label>Enable haptic feedback</template>
</MkSwitch>
</template>

<script lang="ts" setup>
import MkSwitch from '@/components/MkSwitch.vue';
import { prefer } from '@/preferences.js';

const enableHapticFeedback = prefer.model('experimental.enableHapticFeedback');
</script>

<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkSwitch v-model="stackingRouterView">
	<template #label>Enable stacking router view</template>
</MkSwitch>
</template>

<script lang="ts" setup>
import MkSwitch from '@/components/MkSwitch.vue';
import { prefer } from '@/preferences.js';

const stackingRouterView = prefer.model('experimental.stackingRouterView');
</script>

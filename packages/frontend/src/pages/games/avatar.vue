<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkAvatar v-if="user != null" :user="user" :style="{ width: `${size}px`, height: `${size}px` }"/>
<span v-else :class="$style.vacancy" :style="{ width: `${size}px`, height: `${size}px` }"></span>
</template>

<script lang="ts" setup>
import * as Misskey from 'misskey-js';

defineProps<{
	user: Misskey.entities.UserLite | null;
	size: number;
}>();
</script>

<style lang="scss" module>
.vacancy {
	box-sizing: border-box;
	border: dashed 2px var(--MI_THEME-divider);
	border-radius: 100%;
}
</style>

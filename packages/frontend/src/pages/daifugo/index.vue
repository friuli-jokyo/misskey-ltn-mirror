<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<XRooms game="daifugo" path="/daifugo" @howToPlay="openPractice"/>
</template>

<script lang="ts" setup>
import { openPractice } from './practice.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import XRooms from '@/pages/games/rooms.vue';

definePage(() => ({
	title: i18n.ts._daifugo.daifugo,
	icon: 'ti ti-gavel',
}));
</script>

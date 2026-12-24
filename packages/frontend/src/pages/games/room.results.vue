<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkFolder :defaultOpen="true">
	<template #label>{{ i18n.ts._chat.history }}</template>
	<div class="_gaps_s">
		<div v-for="(standing, index) in standings" :key="results.length - index" class="_panel" :class="$style.result">
			<div v-for="{ user, total, won } in standing" :key="user" :class="[$style.score, { [$style.won]: won }]">
				<XAvatar v-if="users.get(user) != null" :user="users.get(user)!" :size="28"/>
				<span>{{ total }}</span>
				<i v-if="won" class="ti ti-crown"></i>
			</div>
		</div>
	</div>
</MkFolder>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import * as Misskey from 'misskey-js';
import { ranking } from 'misskey-games';
import type { MatchResult } from 'misskey-games';
import XAvatar from './avatar.vue';
import MkFolder from '@/components/MkFolder.vue';
import { i18n } from '@/i18n.js';

const props = defineProps<{
	results: MatchResult[];
	users: ReadonlyMap<string, Misskey.entities.UserLite>;
}>();

const standings = computed(() => props.results.map(({ players, winners }) => ranking(players.map(({ total }) => total), winners)
	.map(({ player }) => ({ ...players[player], won: winners.includes(player) }))).reverse());
</script>

<style lang="scss" module>
.result {
	display: flex;
	flex-wrap: wrap;
	gap: 8px 16px;
	padding: 12px;
}

.score {
	display: flex;
	align-items: center;
	gap: 6px;
	font-variant-numeric: tabular-nums;
}

.won {
	font-weight: bold;
}
</style>

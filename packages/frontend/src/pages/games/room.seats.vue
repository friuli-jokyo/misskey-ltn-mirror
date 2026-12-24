<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div class="_gaps_s">
	<div v-for="(seat, index) in room.seats" :key="index" class="_panel" :class="$style.seat">
		<template v-if="seat != null">
			<template v-if="users.get(seat.user) != null">
				<XAvatar :user="users.get(seat.user)!" :size="42" :class="{ [$style.disconnected]: !seat.connected }"/>
				<MkUserName :user="users.get(seat.user)!" :class="{ [$style.disconnected]: !seat.connected }"/>
			</template>
			<i v-if="seat.owner" v-tooltip="i18n.ts._games.owner" class="ti ti-user-star"></i>
			<slot name="seat" :seat="seat"></slot>
			<span :class="$style.wins"><i class="ti ti-crown"></i> {{ wins.get(seat.user) ?? 0 }}</span>
			<i v-if="seat.device != null" v-tooltip="deviceName(seat.device)" :class="[deviceIcon(seat.device), { [$style.exceeded]: exceeds(seat.device) }]"></i>
			<span v-if="seat.ready" :class="$style.ready"><i class="ti ti-check"></i> {{ i18n.ts._reversi.ready }}</span>
			<button v-if="own?.owner && seat.user !== own.user && (seat.connected || seat.connection == null)" v-tooltip="i18n.ts._games.unseat" class="_button" :class="$style.unseat" @click="emit('command', { type: 'unseat', user: seat.user, connection: seat.connection })"><i class="ti ti-user-minus"></i></button>
		</template>
		<XAvatar v-else :user="null" :size="42"/>
	</div>
</div>
<div v-if="vacancies > 0" :class="$style.state">{{ i18n.tsx._games.vacancies({ n: vacancies }) }}</div>
<MkInfo v-for="device in exceeded" :key="device" warn><slot name="exceeded" :device="deviceName(device)" :size="recommendedSizes[device]"></slot></MkInfo>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import * as Misskey from 'misskey-js';
import type { Command, Device, Seat } from 'misskey-games';
import type { RoomState } from '@/utility/games/room-session.js';
import XAvatar from './avatar.vue';
import MkInfo from '@/components/MkInfo.vue';
import { i18n } from '@/i18n.js';

const props = defineProps<{
	room: RoomState;
	own: Seat | null;
	users: ReadonlyMap<string, Misskey.entities.UserLite>;
	recommendedSizes: Record<Device, number>;
}>();

const emit = defineEmits<{
	command: [command: Command];
}>();

defineSlots<{
	seat(slot: { seat: Seat }): unknown;
	exceeded(slot: { device: string; size: number }): unknown;
}>();

const vacancies = computed(() => props.room.seats.filter(seat => !seat?.connected).length);

const wins = computed(() => {
	const counts = new Map<string, number>();
	for (const { players, winners } of props.room.results) {
		for (const winner of winners) counts.set(players[winner].user, (counts.get(players[winner].user) ?? 0) + 1);
	}
	return counts;
});

const exceeds = (device: Device) => props.recommendedSizes[device] < props.room.seats.length;
const exceeded = computed(() => [...new Set(props.room.seats.flatMap(seat => seat?.device != null && exceeds(seat.device) ? [seat.device] : []))]);

function deviceName(device: Device): string {
	switch (device) {
		case 'smartphone': return i18n.ts.smartphone;
		case 'tablet': return i18n.ts.tablet;
		case 'desktop': return i18n.ts.desktop;
	}
}

function deviceIcon(device: Device): string {
	switch (device) {
		case 'smartphone': return 'ti ti-device-mobile';
		case 'tablet': return 'ti ti-device-tablet';
		case 'desktop': return 'ti ti-device-desktop';
	}
}
</script>

<style lang="scss" module>
.seat {
	display: flex;
	align-items: center;
	gap: 12px;
	padding: 12px;
}

.disconnected {
	opacity: 0.5;
}

.exceeded {
	color: var(--MI_THEME-warn);
}

.ready {
	margin-left: auto;
	color: var(--MI_THEME-success);
}

.unseat {
	padding: 8px;

	&:first-of-type {
		margin-left: auto;
	}
}

.ready + .unseat {
	margin-left: 0;
}

.wins {
	font-variant-numeric: tabular-nums;
}

.state {
	text-align: center;
	opacity: 0.7;
}
</style>

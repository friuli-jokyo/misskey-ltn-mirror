<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div class="_spacer" style="--MI_SPACER-w: 500px;">
	<div class="_gaps">
		<XSeats :room="room" :own="own" :users="users" :recommendedSizes="recommendedSizes" @command="emit('command', $event)">
			<template #seat="{ seat }"><slot name="seat" :seat="seat"></slot></template>
			<template #exceeded="{ device, size: recommended }"><slot name="exceeded" :device="device" :size="recommended"></slot></template>
		</XSeats>
		<template v-if="own != null">
			<MkButton v-if="own.owner" rounded style="margin: 0 auto;" @click="emit('invite')"><i class="ti ti-user-plus"></i> {{ i18n.ts.invite }}</MkButton>
			<slot name="design" :own="own" :taken="taken"></slot>
			<MkRadios v-model="size" :options="sizeOptions">
				<template #label><i class="ti ti-users"></i></template>
			</MkRadios>
			<MkSwitch v-model="free" :disabled="!own.owner">
				<template #label>{{ i18n.ts._games.freeParticipation }}</template>
				<template #caption>{{ i18n.ts._games.freeParticipationDescription }}</template>
			</MkSwitch>
			<div class="_buttonsCenter">
				<MkButton v-if="others.length > 0" rounded @click="emit('spectate')">{{ i18n.ts._games.spectate }}</MkButton>
				<MkButton rounded danger @click="emit('leave')">{{ i18n.ts._games.leave }}</MkButton>
				<MkButton v-if="seatAccess !== 'forbidden'" rounded :primary="!own.ready" @click="emit('command', { type: 'ready', ready: !own.ready })">{{ own.ready ? i18n.ts._reversi.cancelReady : i18n.ts._reversi.ready }}</MkButton>
			</div>
		</template>
		<div v-else-if="seatAccess === 'uninvited'" :class="$style.state">{{ i18n.ts._games.invitationRequired }}</div>
		<div v-else-if="seatAccess === 'forbidden'" :class="$style.state">{{ i18n.ts.permissionDeniedErrorDescription }}</div>
		<MkButton v-else-if="seatAccess === 'admitted' && present < room.seats.length" primary rounded style="margin: 0 auto;" @click="emit('join')">{{ i18n.ts._chat.join }}</MkButton>
		<div v-if="spectators.length > 0" class="_gaps_s">
			<div :class="$style.state">{{ i18n.ts._games.audience }}</div>
			<div :class="$style.audience">
				<div v-for="spectator in spectators" :key="spectator.id" :class="$style.spectator">
					<XAvatar :user="spectator" :size="28"/>
					<MkUserName :user="spectator"/>
				</div>
			</div>
		</div>
		<XResults v-if="room.results.length > 0" :results="room.results" :users="users"/>
	</div>
</div>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import * as Misskey from 'misskey-js';
import type { Command, Device, Seat } from 'misskey-games';
import type { RoomState, SeatAccess } from '@/utility/games/room-session.js';
import XAvatar from './avatar.vue';
import XResults from './room.results.vue';
import XSeats from './room.seats.vue';
import MkButton from '@/components/MkButton.vue';
import MkRadios from '@/components/MkRadios.vue';
import type { MkRadiosOption } from '@/components/MkRadios.vue';
import MkSwitch from '@/components/MkSwitch.vue';
import { i18n } from '@/i18n.js';

const props = defineProps<{
	room: RoomState;
	own: Seat | null;
	seatAccess: SeatAccess;
	users: ReadonlyMap<string, Misskey.entities.UserLite>;
	sizes: readonly number[];
	recommendedSizes: Record<Device, number>;
}>();

const emit = defineEmits<{
	command: [command: Command];
	invite: [];
	leave: [];
	spectate: [];
	join: [];
}>();

defineSlots<{
	seat(slot: { seat: Seat }): unknown;
	design(slot: { own: Seat; taken: ReadonlySet<number> }): unknown;
	exceeded(slot: { device: string; size: number }): unknown;
}>();

const present = computed(() => props.room.seats.filter(seat => seat?.connected).length);
const others = computed(() => props.room.seats.filter(seat => seat != null).filter(({ user }) => user !== props.own?.user));
const spectators = computed(() => {
	const seated = new Set(props.room.seats.map(seat => seat?.user));
	return props.room.audience.flatMap(({ user }) => seated.has(user) ? [] : props.users.get(user) ?? []);
});

const taken = computed(() => new Set(others.value.map(({ color }) => color)));

const sizeOptions = computed<MkRadiosOption<number>[]>(() => props.sizes.map(value => ({ value, label: String(value), disabled: !props.own?.owner || value < present.value })));

const size = computed({
	get: () => props.room.seats.length,
	set: value => { emit('command', { type: 'settings', size: value }); },
});

const free = computed({
	get: () => props.room.open,
	set: value => { emit('command', { type: 'settings', open: value }); },
});
</script>

<style lang="scss" module>
.audience {
	display: flex;
	flex-wrap: wrap;
	justify-content: center;
	gap: 8px 16px;
}

.spectator {
	display: flex;
	align-items: center;
	gap: 6px;
	min-width: 0;
}

.state {
	text-align: center;
	opacity: 0.7;
}
</style>

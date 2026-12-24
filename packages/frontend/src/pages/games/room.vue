<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :actions="headerActions">
	<div :class="$style.root">
		<slot name="table" :visible="tableVisible"></slot>
		<div v-if="status.type === 'connected' && !tableVisible && room != null" :class="$style.waiting">
			<XWaiting :room="room" :own="own" :seatAccess="seatAccess" :users="users" :sizes="sizes" :recommendedSizes="recommendedSizes" @command="execute" @invite="invite" @leave="leave" @spectate="spectate" @join="join">
				<template #seat="{ seat }"><slot name="seat" :seat="seat"></slot></template>
				<template #design="{ own: seat, taken }"><slot name="design" :own="seat" :taken="taken"></slot></template>
				<template #exceeded="{ device, size }"><slot name="exceeded" :device="device" :size="size"></slot></template>
			</XWaiting>
		</div>
		<div v-if="status.type !== 'connected'" :class="$style.cover">
			<MkLoading v-if="status.type === 'connecting'"/>
			<div v-else-if="problem != null">{{ problem }}</div>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup generic="Types extends GameTypes">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, watch } from 'vue';
import { url } from '@@/js/config.js';
import type { Command, Device, GameTypes, Seat } from 'misskey-games';
import type { RoomSession, SessionStatus } from '@/utility/games/room-session.js';
import XWaiting from './room.waiting.vue';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';
import { useRouter } from '@/router.js';
import { copyToClipboard } from '@/utility/copy-to-clipboard.js';
import { misskeyApi } from '@/utility/misskey-api.js';

const props = defineProps<{
	session: RoomSession<Types>;
	path: string;
	roomId: string;
	sizes: readonly number[];
	recommendedSizes: Record<Device, number>;
	onHowToPlay?: () => void;
}>();

defineSlots<{
	table(slot: { visible: boolean }): unknown;
	seat(slot: { seat: Seat }): unknown;
	design(slot: { own: Seat; taken: ReadonlySet<number> }): unknown;
	exceeded(slot: { device: string; size: number }): unknown;
}>();

const router = useRouter();

const { status, room, users, own, seatAccess, awaiting, surrenderable, table: { visible: tableVisible } } = props.session;

function problemText(value: SessionStatus): string | null {
	switch (value.type) {
		case 'suspended':
		case 'connecting':
		case 'connected': return null;
		case 'retrying': return i18n.ts._games.cannotConnect;
		case 'stopped': switch (value.reason) {
			case 'unsupported': return i18n.ts._games.unsupported;
			case 'missing': return i18n.ts._games.roomNotFound;
			case 'refused':
			case 'displaced': return i18n.ts._games.cannotConnect;
		}
	}
}

const problem = computed(() => problemText(status.value));

function execute(command: Command) {
	props.session.execute(command);
}

async function invite() {
	const user = await os.selectUser({ includeSelf: false, localOnly: true });
	try {
		await misskeyApi('games/invite', { roomId: props.roomId, userId: user.id });
	} catch {
		await os.alert({ type: 'error', text: i18n.ts._games.cannotInvite });
		return;
	}
	await os.success();
}

async function alertFailure(): Promise<false> {
	await os.alert({ type: 'error', text: i18n.ts._games.cannotConnect });
	return false;
}

function openRooms() {
	if (status.value.type !== 'suspended') router.pushByPath(props.path);
}

async function leave() {
	if (await props.session.leave().catch(alertFailure)) openRooms();
}

async function surrender() {
	const { canceled } = await os.confirm({ type: 'warning', text: i18n.ts._games.surrenderConfirm });
	if (!canceled && await props.session.surrender().catch(alertFailure)) openRooms();
}

function join() {
	props.session.takeSeat();
}

async function spectate() {
	await props.session.spectate().catch(alertFailure);
}

const focus = () => props.session.focus();

watch(prefer.r.overridedDeviceKind, () => props.session.sendDevice());

onMounted(() => {
	window.addEventListener('focus', focus);
	props.session.resume();
});

onActivated(() => props.session.resume());

onDeactivated(() => props.session.suspend());

onBeforeUnmount(() => {
	props.session.suspend();
	window.removeEventListener('focus', focus);
});

const headerActions = computed(() => [...(props.onHowToPlay != null ? [{
	icon: 'ti ti-help-circle',
	text: i18n.ts._bubbleGame.howToPlay,
	handler: props.onHowToPlay,
}] : []), {
	icon: 'ti ti-link',
	text: i18n.ts.copyLink,
	handler: () => { copyToClipboard(`${url}${props.path}/r/${props.roomId}`); },
}, ...(own.value?.owner && awaiting.value ? [{
	icon: 'ti ti-player-track-next',
	text: i18n.ts._games.proceed,
	handler: () => { execute({ type: 'proceed' }); },
}] : []), ...(surrenderable.value ? [{
	icon: 'ti ti-flag',
	text: i18n.ts._reversi.surrender,
	handler: surrender,
}] : [])]);
</script>

<style lang="scss" module>
.root {
	position: relative;
	height: calc(100cqh - (var(--MI-stickyTop, 0px) + var(--MI-stickyBottom, 0px)));
}

.waiting {
	position: absolute;
	inset: 0;
	overflow: auto;
}

.cover {
	position: absolute;
	inset: 0;
	display: grid;
	place-items: center;
}
</style>

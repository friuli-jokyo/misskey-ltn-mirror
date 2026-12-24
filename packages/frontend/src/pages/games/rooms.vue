<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<div class="_spacer" style="--MI_SPACER-w: 500px;">
		<div class="_gaps">
			<MkButton v-if="$i?.policies.canCreateGameRoom && $i.policies.canPlayGames" primary rounded :wait="creating" style="margin: 0 auto;" @click="create">{{ i18n.ts.create }}</MkButton>
			<MkButton v-if="onHowToPlay != null" rounded style="margin: 0 auto;" @click="onHowToPlay()"><i class="ti ti-help-circle"></i> {{ i18n.ts._bubbleGame.howToPlay }}</MkButton>
			<MkFolder v-for="{ group, rooms } in groups" :key="group" :defaultOpen="true">
				<template #label>{{ groupLabel(group) }}</template>
				<div class="_gaps_s">
					<MkA v-for="{ room, vacancies, state } in rooms" :key="room.id" :to="`${path}/r/${room.id}`" class="_panel" :class="$style.room">
						<XOccupants :room="room" :size="36"/>
						<span :class="$style.state">{{ stateLabel(state, vacancies) }}</span>
					</MkA>
				</div>
			</MkFolder>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import type { ListedRoom, RoomListing, RoomGroup } from '@/utility/games/room-listing.js';
import XOccupants from './room.occupants.vue';
import MkButton from '@/components/MkButton.vue';
import MkFolder from '@/components/MkFolder.vue';
import * as os from '@/os.js';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import { useRouter } from '@/router.js';
import { useListedRooms } from '@/composables/use-listed-rooms.js';
import { createRoom } from '@/utility/games/admission.js';
import { ROOM_GROUPS, classifyRoom } from '@/utility/games/room-listing.js';

const props = defineProps<{
	game: ListedRoom['game'];
	path: string;
	onHowToPlay?: () => void;
}>();

const router = useRouter();
const creating = ref(false);
const { rooms: listed } = useListedRooms();

const groups = computed(() => {
	const classified = listed.value.filter(({ game }) => game === props.game).map(room => ({ room, vacancies: room.size - room.users.length, ...classifyRoom(room) }));
	return ROOM_GROUPS.map(group => ({ group, rooms: classified.filter(entry => entry.group === group) })).filter(({ rooms }) => rooms.length > 0);
});

function groupLabel(group: RoomGroup): string {
	switch (group) {
		case 'invited': return i18n.ts.invitations;
		case 'own': return i18n.ts._reversi.myGames;
		case 'recruiting': return i18n.ts._games.waitingRooms;
		case 'other': return i18n.ts._reversi.allGames;
	}
}

function stateLabel(state: RoomListing['state'], vacancies: number): string {
	switch (state) {
		case 'playing': return i18n.ts._reversi.playing;
		case 'recruiting': return i18n.tsx._games.vacancies({ n: vacancies });
		case 'watchable': return i18n.ts._games.spectate;
	}
}

async function create() {
	creating.value = true;
	try {
		const created = await createRoom(props.game);
		if (created !== 'declined') router.pushByPath(`${props.path}/r/${created.room}`);
	} catch {
		await os.alert({ type: 'error', text: i18n.ts._games.cannotConnect });
	} finally {
		creating.value = false;
	}
}
</script>

<style lang="scss" module>
.room {
	display: flex;
	align-items: center;
	gap: 8px;
	padding: 12px;
}

.state {
	margin-left: auto;
	opacity: 0.7;
}
</style>

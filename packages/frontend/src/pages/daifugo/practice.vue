<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<XPractice ref="practice" :lesson="supported ? lessonText(lesson) : null" :rules="RULES" @closed="emit('closed')">
	<XTableCanvas ref="canvas"/>
</XPractice>
</template>

<script lang="ts" setup>
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { matchTarget } from 'misskey-games/daifugo/index.js';
import type { Lesson } from '@/utility/daifugo/lesson.js';
import XTableCanvas from './table-canvas.vue';
import { ensureSignin } from '@/i.js';
import { i18n } from '@/i18n.js';
import XPractice from '@/pages/games/practice.vue';
import { currentLesson } from '@/utility/daifugo/lesson.js';
import { LocalMatch, OWN, PLAYERS } from '@/utility/daifugo/local-match.js';
import { Opponents } from '@/utility/daifugo/opponents.js';

const $i = ensureSignin();

const RULES = [
	i18n.ts._daifugo._rules.blind,
	i18n.ts._daifugo._rules.run,
	i18n.ts._daifugo._rules.revolution,
	i18n.ts._daifugo._rules.elevenBack,
	i18n.ts._daifugo._rules.eightCut,
	i18n.ts._daifugo._rules.binding,
	i18n.ts._daifugo._rules.spadeThree,
	i18n.ts._daifugo._rules.foul,
	i18n.ts._daifugo._rules.dethroning,
	i18n.ts._daifugo._rules.exchange,
];

const emit = defineEmits<{
	(ev: 'closed'): void;
}>();

const practice = useTemplateRef('practice');
const canvas = useTemplateRef('canvas');
const lesson = ref<Lesson>('select');
const supported = ref(true);
let match: LocalMatch | null = null;

function lessonText(value: Lesson): string {
	switch (value) {
		case 'select': return i18n.ts._daifugo._lessons.select;
		case 'blind': return i18n.ts._daifugo._lessons.blind;
		case 'any': return i18n.ts._daifugo._lessons.any;
		case 'together': return i18n.ts._daifugo._lessons.together;
		case 'run': return i18n.ts._daifugo._lessons.run;
		case 'foul': return i18n.ts._daifugo._lessons.foul;
		case 'cut': return i18n.ts._daifugo._lessons.cut;
		case 'stronger': return i18n.ts._daifugo._lessons.stronger;
		case 'count': return i18n.ts._daifugo._lessons.count;
		case 'reversed': return i18n.ts._daifugo._lessons.reversed;
		case 'bound': return i18n.ts._daifugo._lessons.bound;
		case 'spadeThree': return i18n.ts._daifugo._lessons.spadeThree;
		case 'priority': return i18n.ts._daifugo._lessons.priority;
		case 'reserved': return i18n.ts._daifugo._lessons.reserved;
		case 'covered': return i18n.ts._daifugo._lessons.covered;
		case 'clearing': return i18n.ts._daifugo._lessons.clearing;
		case 'out': return i18n.ts._daifugo._lessons.out;
		case 'dethroned': return i18n.ts._daifugo._lessons.dethroned;
		case 'points': return i18n.tsx._daifugo._lessons.points({ n: matchTarget(PLAYERS) });
		case 'victory': return i18n.ts._daifugo._lessons.victory;
		case 'give': return i18n.ts._daifugo._lessons.give;
		case 'given': return i18n.ts._daifugo._lessons.given;
		case 'exchange': return i18n.ts._daifugo._lessons.exchange;
	}
}

onMounted(async () => {
	const host = canvas.value!.host!;
	supported.value = await host.prepare();
	if (!supported.value || canvas.value == null) return;
	void host.failed.then(() => { supported.value = false; });
	const local = match = new LocalMatch($i.id, message => {
		host.receive(message, OWN.connection);
		lesson.value = currentLesson(local);
	});
	const opponents = new Opponents();
	host.open({
		size: local.size,
		player: OWN.player,
		key: local.key,
		send: message => local.send(message),
		onClose: () => practice.value?.close(),
		actor: (table, elapsed) => opponents.advance(local, elapsed, (connection, hand) => table.receiveHand(connection, hand)),
	});
	local.sendSnapshot();
	host.loadAvatar($i).catch(() => {});
});

onBeforeUnmount(() => {
	match?.close();
});
</script>

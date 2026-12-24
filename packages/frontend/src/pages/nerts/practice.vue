<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<XPractice :lesson="supported ? lessonText(lesson) : null" @closed="emit('closed')">
	<XTableCanvas ref="canvas"/>
</XPractice>
</template>

<script lang="ts" setup>
import { onMounted, ref, useTemplateRef } from 'vue';
import type { Lesson } from '@/utility/nerts/lesson.js';
import XTableCanvas from './table-canvas.vue';
import { ensureSignin } from '@/i.js';
import { i18n } from '@/i18n.js';
import XPractice from '@/pages/games/practice.vue';
import { currentLesson } from '@/utility/nerts/lesson.js';
import { LocalMatch, OPPONENT, OWN } from '@/utility/nerts/local-match.js';
import { Opponent } from '@/utility/nerts/opponent.js';

const $i = ensureSignin();

const emit = defineEmits<{
	(ev: 'closed'): void;
}>();

const canvas = useTemplateRef('canvas');
const lesson = ref<Lesson>('ace');
const supported = ref(true);

function lessonText(value: Lesson): string {
	switch (value) {
		case 'ace': return i18n.ts._nerts._lessons.ace;
		case 'other': return i18n.ts._nerts._lessons.other;
		case 'build': return i18n.ts._nerts._lessons.build;
		case 'column': return i18n.ts._nerts._lessons.column;
		case 'turn': return i18n.ts._nerts._lessons.turn;
		case 'waste': return i18n.ts._nerts._lessons.waste;
		case 'empty': return i18n.ts._nerts._lessons.empty;
		case 'call': return i18n.ts._nerts._lessons.call;
		case 'points': return i18n.ts._nerts._lessons.points;
		case 'victory': return i18n.ts._nerts._lessons.victory;
	}
}

onMounted(async () => {
	const host = canvas.value!.host!;
	supported.value = await host.prepare();
	if (!supported.value) return;
	void host.failed.then(() => { supported.value = false; });
	const match: LocalMatch = new LocalMatch($i.id, message => {
		host.receive(message, OWN.connection);
		lesson.value = currentLesson(match.stage);
	});
	const opponent = new Opponent();
	host.open({
		size: match.size,
		player: OWN.player,
		send: message => match.send(message),
		actor: (table, elapsed) => {
			const step = opponent.step(match, table, elapsed);
			if (step.type === 'playing') match.reply(step.input);
			table.receiveHand(OPPONENT.connection, step.type === 'reaching' ? step.hand : null);
			return step.type === 'waiting' || step.type === 'reaching';
		},
	});
	match.sendSnapshot();
	host.loadAvatar($i).catch(() => {});
});
</script>

<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<component :is="link ? MkA : 'div'" :to="link ? `/expression-packs/${pack.id}` : undefined" class="_panel" :class="$style.root">
	<div v-if="urls.length > 0" :class="$style.bg" :style="bgStyle">
		<div v-for="row in rowCount" :key="row" :class="$style.row">
			<div v-for="seq in repeatCount" :key="seq" :ref="el => { if (row === 1 && seq === 1) setSeqEl(el) }" :class="$style.seq">
				<img v-for="(url, j) in rowUrls(row)" :key="j" :src="url" :class="$style.bgEmoji" alt="" decoding="async"/>
			</div>
		</div>
	</div>
	<div ref="contentEl" :class="$style.content">
		<div :class="$style.title">
			<div :class="$style.nameRow">
				<div :class="$style.name">{{ expressionPackNameOf(pack) }}</div>
				<MkExpressionStatus v-if="pack.status" :status="pack.status" :systemPack="pack.userId == null"/>
			</div>
			<template v-if="$i && pack.currentVersion && !pack.autoFollow">
				<MkButton v-if="pack.isFollowing" rounded @click.stop.prevent="unfollow()"><i class="ti ti-minus"></i> {{ i18n.ts.unfollow }}</MkButton>
				<MkButton v-else primary rounded @click.stop.prevent="follow()"><i class="ti ti-plus"></i> {{ i18n.ts.follow }}</MkButton>
			</template>
		</div>
		<div v-if="pack.description" :class="$style.description"><Mfm :text="pack.description" :plain="true"/></div>
		<div :class="$style.meta">
			<span v-if="pack.userId == null">{{ i18n.ts.system }}</span>
			<span v-else-if="pack.user" :class="$style.owner"><MkAvatar :user="pack.user" :class="$style.avatar" :link="!link" :preview="!link"/><MkUserName :user="pack.user"/></span>
			<span v-if="pack.emojis">
				<i class="ti ti-mood-happy ti-fw"></i>
				<I18n :src="i18n.ts._expressionPack.emojisCount" tag="span" style="margin-left: 4px;">
					<template #n><b>{{ pack.emojis.length }}</b></template>
				</I18n>
			</span>
		</div>
	</div>
</component>
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import type { ComponentPublicInstance } from 'vue';
import type * as Misskey from 'misskey-js';
import MkA from '@/components/global/MkA.vue';
import MkButton from '@/components/MkButton.vue';
import MkExpressionStatus from '@/components/MkExpressionStatus.vue';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import { expressionPackNameOf } from '@/utility/expression-pack-name.js';
import * as os from '@/os.js';
import { fetchCustomEmojis } from '@/custom-emojis.js';

const BG_ANGLE = 0.125;
const BG_EMOJI_SIZE = 32;
const BG_GAP = 12;
const BG_SHIFT = 32;

const props = defineProps<{
	pack: Misskey.entities.ExpressionPack;
	link?: boolean;
}>();

const emit = defineEmits<{
	(ev: 'updated', isFollowing: boolean): void;
}>();

async function follow() {
	await os.apiWithDialog('expressions/packs/follow', { packId: props.pack.id });
	emit('updated', true);
	await fetchCustomEmojis(true, $i?.id ?? null);
}

async function unfollow() {
	const { canceled } = await os.confirm({
		type: 'warning',
		text: i18n.tsx.unfollowConfirm({ name: props.pack.name }),
	});
	if (canceled) return;

	await os.apiWithDialog('expressions/packs/unfollow', { packId: props.pack.id });
	emit('updated', false);
	await fetchCustomEmojis(true, $i?.id ?? null);
}

const contentEl = useTemplateRef('contentEl');
const contentSize = ref({ width: 0, height: 0 });
const seqWidth = ref(0);
let seqEl: HTMLElement | null = null;

const contentObserver = new ResizeObserver(entries => {
	const box = entries[0].borderBoxSize[0];
	contentSize.value = { width: box.inlineSize, height: box.blockSize };
});

const seqObserver = new ResizeObserver(entries => {
	seqWidth.value = entries[0].borderBoxSize[0].inlineSize;
});

function setSeqEl(el: Element | ComponentPublicInstance | null) {
	const next = el instanceof HTMLElement ? el : null;
	if (next === seqEl) return;
	if (seqEl != null) seqObserver.unobserve(seqEl);
	seqEl = next;
	if (seqEl != null) seqObserver.observe(seqEl);
}

const urls = computed(() => (props.pack.emojis ?? []).filter(emoji => !emoji.isSensitive).map(emoji => emoji.url));

const coverSize = computed(() => {
	const { width, height } = contentSize.value;
	return {
		width: width * Math.cos(BG_ANGLE) + height * Math.sin(BG_ANGLE) + BG_SHIFT * 2,
		height: width * Math.sin(BG_ANGLE) + height * Math.cos(BG_ANGLE),
	};
});

const rowCount = computed(() => Math.max(1, Math.ceil((coverSize.value.height + BG_GAP) / (BG_EMOJI_SIZE + BG_GAP))));
const repeatCount = computed(() => seqWidth.value > 0 ? Math.max(1, Math.ceil(coverSize.value.width / seqWidth.value)) : 1);

function rowUrls(row: number): string[] {
	const offset = (row * 5) % urls.value.length;
	return [...urls.value.slice(offset), ...urls.value.slice(0, offset)];
}

const bgStyle = computed(() => ({
	'--bgAngle': `${-BG_ANGLE}rad`,
	'--bgEmojiSize': `${BG_EMOJI_SIZE}px`,
	'--bgGap': `${BG_GAP}px`,
	'--bgShiftSize': `${BG_SHIFT}px`,
}));

onMounted(() => {
	if (contentEl.value != null) contentObserver.observe(contentEl.value);
});

onBeforeUnmount(() => {
	contentObserver.disconnect();
	seqObserver.disconnect();
});
</script>

<style lang="scss" module>
.root {
	position: relative;
	display: block;
	overflow: clip;
}

.bg {
	position: absolute;
	top: 50%;
	left: 50%;
	width: max-content;
	display: flex;
	flex-direction: column;
	gap: var(--bgGap);
	opacity: 0.25;
	pointer-events: none;
	translate: -50% -50%;
	rotate: var(--bgAngle);
}

.row {
	display: flex;
	justify-content: center;

	&:nth-child(odd) {
		--bgShift: 1;
	}

	&:nth-child(even) {
		--bgShift: -1;
	}
}

.seq {
	display: flex;
	flex-shrink: 0;
	gap: var(--bgGap);
	padding-right: var(--bgGap);
}

.bgEmoji {
	flex-shrink: 0;
	height: var(--bgEmojiSize);
}

.content {
	position: relative;
	display: flex;
	flex-direction: column;
	gap: 4px;
	padding: 16px;
}

.title {
	display: flex;
	align-items: center;
	gap: 12px;
}

.nameRow {
	flex: 1;
	min-width: 0;
	display: flex;
	align-items: center;
	gap: 8px;
}

.name {
	min-width: 0;
	font-weight: bold;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 1.2em;
}

.description {
	white-space: pre-wrap;
}

.meta {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 12px;
	opacity: 0.7;
	font-size: 0.9em;
}

.owner {
	display: flex;
	align-items: center;
	gap: 6px;
}

.avatar {
	width: 1.5em;
	height: 1.5em;
}

@supports (view-timeline-name: --name) {
	.root {
		view-timeline-name: --bgShiftTimeline;
		view-timeline-axis: block;
	}

	.row {
		animation: bgShiftKeyframes linear both;
		animation-timeline: --bgShiftTimeline;
		animation-range: cover;
	}
}

@keyframes bgShiftKeyframes {
	from {
		translate: calc(var(--bgShift) * -1 * var(--bgShiftSize)) 0;
	}
	to {
		translate: calc(var(--bgShift) * var(--bgShiftSize)) 0;
	}
}
</style>

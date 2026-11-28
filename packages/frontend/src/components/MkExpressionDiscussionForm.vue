<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div class="_gaps_s">
	<MkTab v-if="tabs.length > 1" v-model="kind" :tabs="tabs"/>

	<div v-if="kind === 'review' && review">
		<div v-for="(item, i) in review.items" :key="item.id" :class="$style.item">
			<MkExpressionChecklistItem :number="i + 1" :text="item.text">
				<MkRadios
					:modelValue="judgementOf(item.id)"
					:options="[{ value: 'met', label: i18n.ts._expressionPack.compliant }, { value: 'unmet', label: i18n.ts._expressionPack.nonCompliant }]"
					@update:modelValue="value => setMet(item.id, value === 'met')"
				/>
			</MkExpressionChecklistItem>
			<div v-if="judgements[item.id]?.met === false && review.emojis && review.emojis.length > 0" :class="$style.emojis">
				<button
					v-for="emoji in review.emojis"
					:key="emoji.id"
					v-tooltip="`:${emoji.code}:`"
					class="_button"
					:class="[$style.emoji, { [$style.selected]: judgements[item.id]?.expressionIds.includes(emoji.id) }]"
					@click="toggleEmoji(item.id, emoji.id)"
				>
					<img :src="emoji.url" :alt="emoji.code" :class="$style.emojiImg" decoding="async"/>
				</button>
			</div>
		</div>
	</div>

	<MkTextarea v-model="text"/>

	<div :class="$style.footer">
		<span v-if="sendingText != null">{{ sendingText }}</span>
		<span v-if="lackingHearts != null"><i class="ti ti-heart"></i> {{ lackingHearts.count }} / {{ lackingHearts.required }}</span>
		<MkButton primary rounded :disabled="!canSubmit || submitting" @click="submit()"><i class="ti ti-send"></i> {{ i18n.ts.send }}</MkButton>
	</div>
</div>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import MkTab from '@/components/MkTab.vue';
import MkTextarea from '@/components/MkTextarea.vue';
import MkButton from '@/components/MkButton.vue';
import MkRadios from '@/components/MkRadios.vue';
import MkExpressionChecklistItem from '@/components/MkExpressionChecklistItem.vue';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';

export type DiscussionFormKind = 'comment' | 'review' | 'request';

const props = defineProps<{
	packId: string;
	parentId?: string | null;
	kinds: DiscussionFormKind[];
	review?: {
		versionId?: string;
		requestId?: string;
		items: { id: string; text: string }[];
		emojis?: { id: string; code: string; url: string }[];
		sendsPlatinumHeart?: boolean;
		hearts?: { count: number; required: number };
	} | null;
}>();

const emit = defineEmits<{
	(ev: 'posted'): void;
}>();

const kindLabels: Record<DiscussionFormKind, { label: string; icon: string }> = {
	comment: { label: i18n.ts._expressionPack.comment, icon: 'ti ti-message' },
	review: { label: i18n.ts._expressionPack.review, icon: 'ti ti-checklist' },
	request: { label: i18n.ts._expressionPack.request, icon: 'ti ti-message-plus' },
};

const tabs = computed(() => props.kinds.map(key => ({ key, ...kindLabels[key] })));
const kind = ref<DiscussionFormKind>(props.kinds[0]);
const text = ref('');
const judgements = ref<Record<string, { met: boolean; expressionIds: string[] }>>({});
const submitting = ref(false);

const isJudged = computed(() => props.review != null && props.review.items.every(item => judgements.value[item.id] != null));
const isAllMet = computed(() => props.review != null && props.review.items.every(item => judgements.value[item.id]?.met === true));
const sendsPlatinumHeart = computed(() => isAllMet.value && props.review?.sendsPlatinumHeart === true);

const lackingHearts = computed(() => {
	const hearts = props.review?.hearts;
	return kind.value === 'review' && sendsPlatinumHeart.value && hearts != null && hearts.count < hearts.required ? hearts : null;
});

const sendingText = computed(() => {
	if (kind.value !== 'review' || !isJudged.value) return null;
	if (!isAllMet.value) return i18n.ts._expressionPack.sendsProblem;
	return sendsPlatinumHeart.value ? i18n.ts._expressionPack.sendsPlatinumHeart : i18n.ts._expressionPack.sendsHeart;
});

const canSubmit = computed(() => {
	if (kind.value === 'review') {
		return isJudged.value && lackingHearts.value == null;
	}
	return text.value.trim().length > 0;
});

function judgementOf(itemId: string): 'met' | 'unmet' {
	const judgement = judgements.value[itemId] as { met: boolean } | undefined;
	return (judgement == null ? null : judgement.met ? 'met' : 'unmet') as 'met' | 'unmet';
}

function setMet(itemId: string, met: boolean) {
	judgements.value[itemId] = { met, expressionIds: [] };
}

function toggleEmoji(itemId: string, expressionId: string) {
	const expressionIds = judgements.value[itemId]?.expressionIds ?? [];
	judgements.value[itemId] = { met: false, expressionIds: expressionIds.includes(expressionId) ? expressionIds.filter(x => x !== expressionId) : [...expressionIds, expressionId] };
}

async function submit() {
	if (!canSubmit.value) return;
	submitting.value = true;
	try {
		const body = text.value.trim().length > 0 ? text.value : null;
		if (kind.value === 'comment') {
			await os.apiWithDialog('expressions/discussions/comment', { packId: props.packId, text: text.value, parentId: props.parentId ?? null });
		} else if (kind.value === 'request') {
			await os.apiWithDialog('expressions/discussions/request', { packId: props.packId, text: text.value });
		} else if (props.review != null) {
			await os.apiWithDialog('expressions/discussions/review', {
				versionId: props.review.versionId ?? null,
				requestId: props.review.requestId ?? null,
				judgements: props.review.items.map(item => ({ itemId: item.id, met: judgements.value[item.id].met, expressionIds: judgements.value[item.id].expressionIds })),
				text: body,
			});
		}
		text.value = '';
		judgements.value = {};
		emit('posted');
	} finally {
		submitting.value = false;
	}
}
</script>

<style lang="scss" module>
.item {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 12px 0;

	& + & {
		border-top: solid 0.5px var(--MI_THEME-divider);
	}
}

.emojis {
	display: flex;
	flex-wrap: wrap;
	gap: 4px;
	width: 100%;
}

.emoji {
	padding: 2px;
	border-radius: 6px;
	opacity: 0.5;
}

.selected {
	opacity: 1;
	outline: 2px solid var(--MI_THEME-accent);
}

.emojiImg {
	height: 32px;
}

.footer {
	display: flex;
	justify-content: flex-end;
	align-items: center;
	gap: 8px;
}
</style>

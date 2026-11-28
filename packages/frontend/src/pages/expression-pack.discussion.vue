<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div v-if="pack" class="_gaps">
	<div v-if="version" class="_panel _gaps_s" :class="$style.head">
		<div :class="$style.meta">
			<MkExpressionStatus :status="version.status" :systemPack="pack.userId == null"/>
			<span><i class="ti ti-heart"></i> {{ version.heartCount }}</span>
			<template v-if="canActAsOwner">
				<MkButton v-if="version.status === 'wip'" rounded @click="changeStatus('expressions/packs/versions/submit')"><i class="ti ti-arrow-right"></i> {{ i18n.ts._expressionPack._status.pending }}</MkButton>
				<MkButton v-if="version.status === 'pending'" rounded @click="changeStatus('expressions/packs/versions/unsubmit')"><i class="ti ti-arrow-right"></i> {{ i18n.ts._expressionPack._status.wip }}</MkButton>
			</template>
		</div>
	</div>

	<MkFoldableSection v-if="version?.emojis">
		<template #header><i class="ti ti-mood-happy ti-fw" style="margin-right: 0.5em;"></i>{{ i18n.ts.emojis }}</template>
		<div class="_gaps_s">
			<div v-for="emoji in version.emojis" :key="emoji.id" class="_panel _gaps_s" :class="$style.emoji">
				<div :class="$style.emojiHead">
					<span :class="$style.emojiCode" class="_monospace">:{{ emoji.code }}:</span>
					<span v-if="previous != null && previousOf(emoji.id) == null" :class="$style.added">{{ i18n.ts.add }}</span>
					<span v-else-if="changedKeysOf(emoji).length > 0" :class="$style.modified">{{ i18n.ts.modified }}</span>
				</div>
				<del v-if="changedKeysOf(emoji).includes('code')" :class="$style.previous" class="_monospace">:{{ previousOf(emoji.id)!.code }}:</del>
				<div :class="$style.imgs">
					<div v-for="background in backgrounds" :key="background" :style="{ background }" :class="$style.imgContainer">
						<img :src="emoji.url" :alt="emoji.code" :class="$style.img" decoding="async"/>
					</div>
				</div>
				<MkKeyValue v-for="field in fields.filter(field => !field.isEmpty(emoji) || changedKeysOf(emoji).includes(field.key))" :key="field.key" :oneline="field.oneline">
					<template #key>{{ field.label }}</template>
					<template #value>
						<div :class="$style.preWrap"><Mfm v-if="field.key === 'license' && emoji.license" :text="emoji.license" :isNote="false"/><template v-else>{{ field.format(emoji) }}</template></div>
						<del v-if="changedKeysOf(emoji).includes(field.key)" :class="[$style.previous, $style.preWrap]">{{ field.format(previousOf(emoji.id)!) }}</del>
					</template>
				</MkKeyValue>
			</div>
			<div v-for="emoji in removedEmojis" :key="emoji.id" class="_panel _gaps_s" :class="$style.emoji">
				<div :class="$style.emojiHead">
					<span :class="$style.emojiCode" class="_monospace">:{{ emoji.code }}:</span>
					<span :class="$style.removed">{{ i18n.ts.removed }}</span>
				</div>
				<div :class="$style.imgs">
					<div v-for="background in backgrounds" :key="background" :style="{ background }" :class="$style.imgContainer">
						<img :src="emoji.url" :alt="emoji.code" :class="$style.img" decoding="async"/>
					</div>
				</div>
			</div>
		</div>
	</MkFoldableSection>

	<div class="_panel" :class="$style.form">
		<MkExpressionDiscussionForm
			:key="formKey"
			:packId="pack.id"
			:kinds="rootKinds"
			:review="version && checklist ? {
				versionId: version.id,
				items: checklist.items,
				emojis: version.emojis ?? [],
				sendsPlatinumHeart: version.status === 'pending' && hasExpressionPolicy('canNominateExpressionPack'),
				hearts: $i?.isModerator ? undefined : { count: version.heartCount - (version.isHearted ? 1 : 0), required: version.requiredHeartCount },
			} : null"
			@posted="refresh()"
		/>
	</div>

	<div class="_gaps">
		<div v-for="root in roots" :key="root.id" class="_panel" :class="$style.post">
			<MkExpressionDiscussionPost :post="root" :posts="posts" :pack="pack" :emojis="version?.emojis ?? []" @refresh="refresh()"/>
		</div>
		<MkButton v-if="hasMore" rounded style="margin: 0 auto;" @click="loadMore()">{{ i18n.ts.loadMore }}</MkButton>
	</div>
</div>
<MkLoading v-else/>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import * as Misskey from 'misskey-js';
import type { DiscussionFormKind } from '@/components/MkExpressionDiscussionForm.vue';
import MkButton from '@/components/MkButton.vue';
import MkExpressionStatus from '@/components/MkExpressionStatus.vue';
import MkFoldableSection from '@/components/MkFoldableSection.vue';
import MkKeyValue from '@/components/MkKeyValue.vue';
import MkExpressionDiscussionForm from '@/components/MkExpressionDiscussionForm.vue';
import MkExpressionDiscussionPost, { isHiddenExpressionEvent } from '@/components/MkExpressionDiscussionPost.vue';
import { $i } from '@/i.js';
import { canActAs, hasExpressionPolicy } from '@/utility/expression-policies.js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';

const props = defineProps<{
	packId: string;
}>();

const limit = 30;

const pack = ref<Misskey.entities.ExpressionPack | null>(null);
const version = ref<Misskey.entities.ExpressionPackVersion | null>(null);
const checklist = ref<Misskey.entities.ExpressionChecklist | null>(null);
const posts = ref<Misskey.entities.ExpressionDiscussionPost[]>([]);
const hasMore = ref(false);
const formKey = ref(0);

type Emoji = Misskey.entities.ExpressionPackEmoji;
type FieldKey = 'code' | 'name' | 'description' | 'aliases' | 'license' | 'isSensitive' | 'localOnly';

const backgrounds = ['#000', '#222', '#ddd', '#fff'];

const fields: { key: Exclude<FieldKey, 'code'>; label: string; oneline: boolean; format: (emoji: Emoji) => string; isEmpty: (emoji: Emoji) => boolean }[] = [
	{ key: 'name', label: i18n.ts.name, oneline: true, format: emoji => emoji.name, isEmpty: () => false },
	{ key: 'description', label: i18n.ts.description, oneline: false, format: emoji => emoji.description ?? '', isEmpty: emoji => emoji.description == null },
	{ key: 'aliases', label: i18n.ts.tags, oneline: true, format: emoji => emoji.aliases.join(' '), isEmpty: emoji => emoji.aliases.length === 0 },
	{ key: 'license', label: i18n.ts.license, oneline: false, format: emoji => emoji.license ?? '', isEmpty: emoji => emoji.license == null },
	{ key: 'isSensitive', label: i18n.ts.sensitive, oneline: true, format: emoji => emoji.isSensitive ? i18n.ts.yes : i18n.ts.no, isEmpty: () => false },
	{ key: 'localOnly', label: i18n.ts.localOnly, oneline: true, format: emoji => emoji.localOnly ? i18n.ts.yes : i18n.ts.no, isEmpty: () => false },
];

const previous = computed(() => pack.value != null && version.value != null && pack.value.currentVersion != null && pack.value.currentVersion.id !== version.value.id ? pack.value.emojis ?? [] : null);
const removedEmojis = computed(() => previous.value?.filter(x => !(version.value?.emojis ?? []).some(y => y.id === x.id)) ?? []);

function previousOf(id: string): Emoji | null {
	return previous.value?.find(x => x.id === id) ?? null;
}

function changedKeysOf(emoji: Emoji): FieldKey[] {
	const prev = previousOf(emoji.id);
	if (prev == null) return [];
	const keys: FieldKey[] = ['code', 'name', 'description', 'aliases', 'license', 'isSensitive', 'localOnly'];
	return keys.filter(key => JSON.stringify(emoji[key]) !== JSON.stringify(prev[key]));
}

const isOwner = computed(() => $i != null && pack.value?.userId === $i.id);
const canActAsOwner = computed(() => pack.value != null && canActAs(pack.value.userId));
const roots = computed(() => posts.value.filter(x => x.parentId == null && !isHiddenExpressionEvent(x, posts.value)));

const rootKinds = computed<DiscussionFormKind[]>(() => {
	const kinds: DiscussionFormKind[] = ['comment'];
	if (version.value && (version.value.status === 'pending' || version.value.status === 'qualified') && checklist.value && (hasExpressionPolicy('canReviewExpressionPack') || hasExpressionPolicy('canNominateExpressionPack'))) kinds.push('review');
	if (pack.value?.requestRegulationId != null && hasExpressionPolicy('canRequestExpressionPack')) kinds.push('request');
	return kinds;
});

async function fetchVersion() {
	const versions = await misskeyApi('expressions/packs/versions/list', { packId: props.packId, limit: 10 });
	const inFlight = versions.find(x => x.status === 'wip' || x.status === 'pending' || x.status === 'qualified');
	version.value = inFlight ? await misskeyApi('expressions/packs/versions/show', { versionId: inFlight.id }) : null;
	if (inFlight?.status === 'pending' && !isOwner.value && (hasExpressionPolicy('canReviewExpressionPack') || hasExpressionPolicy('canNominateExpressionPack'))) {
		misskeyApi('expressions/packs/read', { versionId: inFlight.id });
	}
}

async function fetchTimeline(untilId?: string) {
	const page = await misskeyApi('expressions/discussions/timeline', { packId: props.packId, untilId, limit });
	const fetchedRoots = page.filter(x => x.parentId == null);
	hasMore.value = fetchedRoots.length >= limit;
	return page;
}

async function refresh() {
	pack.value = await misskeyApi('expressions/packs/show', { packId: props.packId });
	checklist.value = await misskeyApi('expressions/checklist/show', {});
	await fetchVersion();
	posts.value = await fetchTimeline();
	formKey.value++;
}

async function loadMore() {
	const last = roots.value.at(-1);
	if (last == null) return;
	posts.value = [...posts.value, ...await fetchTimeline(last.id)];
}

async function changeStatus(endpoint: 'expressions/packs/versions/submit' | 'expressions/packs/versions/unsubmit') {
	if (version.value == null) return;
	await os.apiWithDialog(endpoint, { versionId: version.value.id });
	await refresh();
}

watch(() => props.packId, refresh, { immediate: true });

</script>

<style lang="scss" module>
.head {
	padding: 16px;
}

.meta {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 12px;
}

.emoji {
	padding: 16px;
}

.emojiHead {
	display: flex;
	align-items: center;
	gap: 8px;
}

.emojiCode {
	font-weight: bold;
}

.added, .modified, .removed {
	padding: 2px 6px;
	border-radius: 4px;
	font-size: 0.8em;
}

.added {
	color: var(--MI_THEME-success);
	background: color(from var(--MI_THEME-success) srgb r g b / 0.1);
}

.modified {
	color: var(--MI_THEME-warn);
	background: color(from var(--MI_THEME-warn) srgb r g b / 0.1);
}

.removed {
	color: var(--MI_THEME-error);
	background: color(from var(--MI_THEME-error) srgb r g b / 0.1);
}

.previous {
	opacity: 0.6;
}

.imgs {
	display: flex;
	gap: 8px;
	flex-wrap: wrap;
}

.imgContainer {
	padding: 8px;
	border-radius: 6px;
}

.img {
	display: block;
	height: 64px;
	max-width: 100%;
	object-fit: contain;
}

.preWrap {
	white-space: pre-wrap;
}

.form {
	padding: 16px;
}

.post {
	padding: 16px;
}
</style>

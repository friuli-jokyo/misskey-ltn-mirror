<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader v-model:tab="tab" :actions="headerActions" :tabs="headerTabs" :swipable="true">
	<div class="_spacer" style="--MI_SPACER-w: 700px;">
		<template v-if="pack">
			<div v-if="tab === 'overview'" class="_gaps">
				<MkExpressionPackPreview :pack="pack" @updated="fetchPack()"/>

				<MkFoldableSection>
					<template #header><i class="ti ti-mood-happy ti-fw" style="margin-right: 0.5em;"></i>{{ i18n.ts.emojis }}</template>
					<div v-if="emojis && emojis.length > 0" :class="$style.emojis">
						<div v-for="emoji in emojis" :key="emoji.id" v-tooltip="tooltipOf(emoji)" class="_panel" :class="$style.emoji">
							<img :src="emoji.url" :alt="emoji.name" :class="$style.img" decoding="async"/>
							<div :class="$style.code">:{{ emoji.userCode ?? emoji.code }}:</div>
							<button v-if="$i?.isModerator" class="_button" :class="$style.menuButton" @click="showEmojiMenu($event, emoji.id)"><i class="ti ti-dots"></i></button>
						</div>
					</div>
					<MkResult v-else type="empty"/>
				</MkFoldableSection>

				<MkFoldableSection v-if="canActAs(pack.userId)" :expanded="false">
					<template #header><i class="ti ti-info-circle ti-fw" style="margin-right: 0.5em;"></i>{{ i18n.ts.info }}</template>
					<div class="_gaps_m">
						<MkInput v-model="name" :max="128" manualSave @update:modelValue="saveName">
							<template #label>{{ i18n.ts.name }}</template>
						</MkInput>
						<MkTextarea v-model="description" :max="2048" manualSave mfmAutocomplete :mfmPreview="true" @update:modelValue="saveDescription">
							<template #label>{{ i18n.ts.description }}</template>
						</MkTextarea>
						<MkSelect v-model="regulationId" :items="regulationItems" @update:modelValue="setRegulation">
							<template #label>{{ i18n.ts._expressionPack.regulation }}</template>
						</MkSelect>
					</div>
				</MkFoldableSection>
			</div>
			<XDiscussion v-else-if="tab === 'discussion'" :packId="pack.id"/>
		</template>
		<MkError v-else-if="error" @retry="fetchPack()"/>
		<MkLoading v-else/>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import * as Misskey from 'misskey-js';
import XDiscussion from './expression-pack.discussion.vue';
import type { PageHeaderItem } from '@/types/page-header.js';
import type { ExpressionStatus } from '@/utility/expression-status.js';
import MkExpressionPackPreview from '@/components/MkExpressionPackPreview.vue';
import MkInput from '@/components/MkInput.vue';
import MkTextarea from '@/components/MkTextarea.vue';
import MkSelect from '@/components/MkSelect.vue';
import MkFoldableSection from '@/components/MkFoldableSection.vue';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { definePage } from '@/page.js';
import { useRouter } from '@/router.js';
import { expressionPackNameOf } from '@/utility/expression-pack-name.js';
import { expressionPackVersionStatuses, expressionStatusLabelOf, expressionStatusOf } from '@/utility/expression-status.js';
import { canActAs } from '@/utility/expression-policies.js';

const router = useRouter();

const props = defineProps<{
	packId: string;
	initialTab?: string;
}>();

const tab = ref(props.initialTab === 'discussion' ? 'discussion' : 'overview');

const pack = ref<Misskey.entities.ExpressionPack | null>(null);
const error = ref<unknown>(null);

const regulations = ref<Misskey.entities.ExpressionRequestRegulation[]>([]);
const regulationId = ref<string | null>(null);
const name = ref('');
const description = ref('');
const regulationItems = computed(() => [{ label: i18n.ts.none, value: null }, ...regulations.value.map(regulation => ({ label: regulation.name, value: regulation.id }))]);

async function showVersionMenu(ev: MouseEvent) {
	const target = ev.currentTarget ?? ev.target;
	const current = pack.value;
	if (current == null) return;
	const versions = await misskeyApi('expressions/packs/versions/list', { packId: current.id, limit: 100 });
	const labelOf = (status: ExpressionStatus) => expressionStatusLabelOf(expressionStatusOf(status, current.userId == null));
	os.popupMenu(versions.map(version => ({
		type: 'parent' as const,
		text: i18n.tsx._expressionPack.version({ number: version.number }),
		caption: labelOf(version.status),
		children: expressionPackVersionStatuses.filter(status => status !== version.status).map(status => ({
			text: labelOf(status),
			icon: 'ti ti-arrow-right',
			action: async () => {
				const { canceled } = await os.confirm({ type: 'warning', text: i18n.ts.areYouSure });
				if (canceled) return;
				await os.apiWithDialog('admin/expressions/packs/versions/update', { versionId: version.id, status });
				await fetchPack();
			},
		})),
	})), target);
}

function showEmojiMenu(ev: MouseEvent, expressionId: string) {
	os.popupMenu([{
		text: i18n.ts._expressionPack.revoke,
		icon: 'ti ti-arrow-back-up',
		danger: true,
		action: async () => {
			const { canceled } = await os.confirm({ type: 'warning', text: i18n.ts.areYouSure });
			if (canceled) return;
			await os.apiWithDialog('admin/expressions/revoke', { expressionId });
			await fetchPack();
		},
	}, {
		text: i18n.ts.delete,
		icon: 'ti ti-trash',
		danger: true,
		action: async () => {
			const { canceled } = await os.confirm({ type: 'warning', text: i18n.ts.deleteConfirm });
			if (canceled) return;
			await os.apiWithDialog('admin/expressions/delete', { expressionId });
			await fetchPack();
		},
	}], ev.currentTarget ?? ev.target);
}

async function saveName(value: string) {
	await os.apiWithDialog('expressions/packs/update', { packId: props.packId, name: value });
	await fetchPack();
}

async function saveDescription(value: string) {
	await os.apiWithDialog('expressions/packs/update', { packId: props.packId, description: value.trim() || null });
	await fetchPack();
}

async function setRegulation(value: string | null) {
	await os.apiWithDialog('expressions/packs/update', { packId: props.packId, requestRegulationId: value });
}

const headerTabs = computed(() => [{
	key: 'overview',
	title: i18n.ts.overview,
	icon: 'ti ti-info-circle',
}, ...(canViewDiscussion.value ? [{
	key: 'discussion',
	title: i18n.ts._expressionPack.review,
	icon: 'ti ti-checklist',
}] : [])]);

const headerActions = computed<PageHeaderItem[]>(() => [
	...(pack.value != null && canActAs(pack.value.userId) ? [{
		icon: pack.value.status === 'wip' ? 'ti ti-pencil' : 'ti ti-plus',
		text: pack.value.status === 'wip' ? i18n.ts.edit : i18n.ts.newVersion,
		handler: () => router.push('/expression-packs/:packId/versions/new', { params: { packId: props.packId } }),
	}] : []),
	...($i?.isModerator && pack.value?.status != null ? [{
		icon: 'ti ti-dots',
		handler: showVersionMenu,
	}] : []),
]);

const canViewDiscussion = computed(() => $i != null && pack.value != null && (pack.value.userId === $i.id || $i.policies.canReviewExpressionPack || $i.policies.canNominateExpressionPack || $i.policies.canRequestExpressionPack || $i.isModerator));
const emojis = computed(() => pack.value?.emojis);

async function fetchPack() {
	error.value = null;
	const fetched = await misskeyApi('expressions/packs/show', {
		packId: props.packId,
	}).catch(err => {
		error.value = err;
		return null;
	});
	if (fetched == null) return;
	pack.value = fetched;
	regulationId.value = fetched.requestRegulationId;
	name.value = fetched.name;
	description.value = fetched.description ?? '';
	if (canActAs(fetched.userId)) regulations.value = await misskeyApi('expressions/request-regulations/list', {});
}

watch(() => props.packId, fetchPack, { immediate: true });

function tooltipOf(emoji: Misskey.entities.ExpressionPackEmoji): string {
	const code = emoji.userCode != null && emoji.userCode !== emoji.code
		? `:${emoji.userCode}: (:${emoji.code}:)`
		: `:${emoji.code}:`;
	return `${emoji.name}\n${code}`;
}

definePage(() => ({
	title: pack.value != null ? expressionPackNameOf(pack.value) : i18n.ts._expressionPack.title,
	icon: 'ti ti-mood-happy',
}));
</script>

<style lang="scss" module>
.emojis {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
	gap: var(--MI-margin);
}

.emoji {
	position: relative;
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 4px;
	padding: 12px 8px;
	min-width: 0;
}

.menuButton {
	position: absolute;
	top: 4px;
	right: 4px;
	padding: 4px;
	opacity: 0.7;
}

.img {
	height: 48px;
	max-width: 100%;
	object-fit: contain;
}

.code {
	font-size: 0.8em;
	max-width: 100%;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
</style>

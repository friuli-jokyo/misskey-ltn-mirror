<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :actions="headerActions">
	<div class="_spacer" style="--MI_SPACER-w: 900px;">
		<div class="_gaps">
			<MkFoldableSection v-if="checklist" :expanded="false">
				<template #header><i class="ti ti-checklist ti-fw" style="margin-right: 0.5em;"></i>{{ i18n.ts._expressionPack.checklist }}</template>
				<div class="_gaps_s">
					<MkExpressionChecklistItem v-for="(item, i) in checklist.items" :key="item.id" :number="i + 1" :text="item.text"/>
				</div>
			</MkFoldableSection>

			<div v-if="items.length > 0" :class="$style.emojis">
				<button v-for="(item, i) in items" :key="i" class="_panel _button" :class="$style.emoji" @click="edit(item)">
					<img :src="item.url" :class="$style.img" :alt="item.name"/>
					<div :class="$style.body">
						<div :class="$style.code" class="_monospace">:{{ item.code }}:</div>
						<div :class="$style.name">{{ item.name }}</div>
					</div>
				</button>
			</div>
			<MkResult v-else type="empty"/>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import * as Misskey from 'misskey-js';
import type { VersionEmojiItem } from './expression-pack-version-new.emoji-dialog.vue';
import MkFoldableSection from '@/components/MkFoldableSection.vue';
import MkExpressionChecklistItem from '@/components/MkExpressionChecklistItem.vue';
import { expressionPolicyLimit } from '@/utility/expression-policies.js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { definePage } from '@/page.js';

const props = defineProps<{
	packId: string;
}>();

const items = ref<VersionEmojiItem[]>([]);
const checklist = ref<Misskey.entities.ExpressionChecklist | null>(null);
const isWip = ref(false);

misskeyApi('expressions/checklist/show', {}).then(res => {
	checklist.value = res;
});

async function load() {
	const pack = await misskeyApi('expressions/packs/show', { packId: props.packId });
	const versions = await misskeyApi('expressions/packs/versions/list', { packId: props.packId, limit: 10 });
	const inFlight = versions.find(x => x.status === 'wip' || x.status === 'pending' || x.status === 'qualified');
	isWip.value = inFlight?.status === 'wip';
	const source = inFlight?.id ?? pack.currentVersion?.id;
	if (source == null) {
		items.value = [];
		return;
	}
	const version = await misskeyApi('expressions/packs/versions/show', { versionId: source });
	items.value = (version.emojis ?? []).map(emoji => ({
		expressionId: emoji.id,
		url: emoji.url,
		code: emoji.code,
		name: emoji.name,
		description: emoji.description ?? '',
		license: emoji.license ?? '',
		aliases: emoji.aliases.join(' '),
	}));
}

async function add() {
	const { dispose } = await os.popupAsyncWithDialog(import('./expression-pack-version-new.emoji-dialog.vue').then(x => x.default), {
		usedCodes: items.value.map(x => x.code),
		save: item => save([...items.value, item]),
	}, {
		closed: () => dispose(),
	});
}

async function edit(target: VersionEmojiItem) {
	const others = items.value.filter(x => x.expressionId !== target.expressionId);
	const { dispose } = await os.popupAsyncWithDialog(import('./expression-pack-version-new.emoji-dialog.vue').then(x => x.default), {
		item: target,
		usedCodes: others.map(x => x.code),
		save: item => save(items.value.map(x => x.expressionId === target.expressionId ? item : x)),
		remove: others.length > 0 ? () => save(items.value.filter(x => x.expressionId !== target.expressionId)) : undefined,
	}, {
		closed: () => dispose(),
	});
}

async function save(next: VersionEmojiItem[]) {
	await os.apiWithDialog('expressions/packs/versions/create', {
		packId: props.packId,
		items: next.map(item => ({
			...(item.expressionId != null ? { expressionId: item.expressionId } : { fileId: item.fileId }),
			code: item.code,
			name: item.name,
			description: item.description.trim() || null,
			license: item.license.trim() || null,
			aliases: item.aliases.split(' ').map(x => x.trim()).filter(x => x.length > 0),
		})),
	});
	await load();
}

watch(() => props.packId, load, { immediate: true });

const headerActions = computed(() => items.value.length < expressionPolicyLimit('emojiEachExpressionPackVersionsLimit') ? [{
	asFullButton: true,
	icon: 'ti ti-plus',
	text: i18n.ts.addEmoji,
	handler: add,
}] : []);

definePage(() => ({
	title: isWip.value ? i18n.ts.edit : i18n.ts.newVersion,
	icon: isWip.value ? 'ti ti-pencil' : 'ti ti-plus',
}));
</script>

<style lang="scss" module>
.emojis {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
	grid-gap: 12px;
}

.emoji {
	display: flex;
	align-items: center;
	padding: 11px;
	text-align: left;
	border: solid 1px var(--MI_THEME-panel);

	&:hover {
		border-color: var(--MI_THEME-inputBorderHover);
	}
}

.img {
	height: 42px;
	min-width: 0;
	object-fit: contain;
}

.body {
	padding: 0 0 0 8px;
	white-space: nowrap;
	overflow: hidden;
}

.code {
	text-overflow: ellipsis;
	overflow: hidden;
}

.name {
	opacity: 0.5;
	text-overflow: ellipsis;
	overflow: hidden;
}
</style>

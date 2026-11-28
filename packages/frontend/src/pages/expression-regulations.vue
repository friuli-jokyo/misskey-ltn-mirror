<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :actions="headerActions">
	<div class="_spacer _gaps" style="--MI_SPACER-w: 700px;">
		<div v-for="draft in drafts" :key="draft.key" class="_panel _gaps_s" :class="$style.regulation">
			<MkInput v-model="draft.name">
				<template #label>{{ i18n.ts.name }}</template>
			</MkInput>
			<div v-for="(item, i) in draft.items" :key="item.id" :class="$style.item">
				<MkTextarea v-model="item.text" mfmAutocomplete :mfmPreview="true" :class="$style.itemText"/>
				<button class="_button" :class="$style.remove" @click="draft.items.splice(i, 1)"><i class="ti ti-trash"></i></button>
			</div>
			<MkButton rounded @click="draft.items.push({ id: genId(), text: '' })"><i class="ti ti-plus"></i> {{ i18n.ts.add }}</MkButton>
			<MkSelect v-model="draft.reviewMode" :items="reviewModeItems">
				<template #label>{{ i18n.ts._expressionPack.review }}</template>
			</MkSelect>
			<MkSelect v-model="draft.period" :items="periodItems">
				<template #label>{{ i18n.ts.period }}</template>
			</MkSelect>
			<div :class="$style.footer">
				<MkButton primary rounded :disabled="!canSave(draft)" @click="save(draft)"><i class="ti ti-check"></i> {{ draft.id != null ? i18n.ts.save : i18n.ts.create }}</MkButton>
			</div>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import type { PageHeaderItem } from '@/types/page-header.js';
import MkButton from '@/components/MkButton.vue';
import MkInput from '@/components/MkInput.vue';
import MkSelect from '@/components/MkSelect.vue';
import MkTextarea from '@/components/MkTextarea.vue';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { genId } from '@/utility/id.js';
import { definePage } from '@/page.js';

type Period = 'indefinitely' | 'oneDay' | 'threeDays' | 'oneWeek' | 'oneMonth' | 'threeMonths' | 'oneYear';

const periodDays: Record<Period, number | null> = {
	indefinitely: null,
	oneDay: 1,
	threeDays: 3,
	oneWeek: 7,
	oneMonth: 30,
	threeMonths: 90,
	oneYear: 365,
};

type Draft = {
	key: string;
	id: string | null;
	name: string;
	items: { id: string; text: string }[];
	reviewMode: 'public' | 'owner';
	period: Period;
};

const reviewModeItems: { label: string; value: 'public' | 'owner' }[] = [
	{ label: i18n.ts.public, value: 'public' },
	{ label: i18n.ts.author, value: 'owner' },
];

const periodItems: { label: string; value: Period }[] = [
	{ label: i18n.ts.indefinitely, value: 'indefinitely' },
	{ label: i18n.ts.oneDay, value: 'oneDay' },
	{ label: i18n.ts.threeDays, value: 'threeDays' },
	{ label: i18n.ts.oneWeek, value: 'oneWeek' },
	{ label: i18n.ts.oneMonth, value: 'oneMonth' },
	{ label: i18n.ts.threeMonths, value: 'threeMonths' },
	{ label: i18n.ts.oneYear, value: 'oneYear' },
];

const drafts = ref<Draft[]>([]);

function periodOf(days: number | null): Period {
	return (Object.entries(periodDays) as [Period, number | null][]).find(([, value]) => value === days)?.[0] ?? 'indefinitely';
}

async function fetchRegulations() {
	if ($i == null) return;
	const regulations = await misskeyApi('expressions/request-regulations/list', $i.isModerator ? {} : { userId: $i.id });
	drafts.value = regulations.map(regulation => ({
		key: regulation.id,
		id: regulation.id,
		name: regulation.name,
		items: regulation.currentVersion.items.map(item => ({ id: item.id, text: item.text })),
		reviewMode: regulation.currentVersion.reviewMode,
		period: periodOf(regulation.currentVersion.abandonPeriodDays),
	}));
}

function canSave(draft: Draft): boolean {
	return draft.name.trim().length > 0 && draft.items.every(item => item.text.trim().length > 0);
}

async function save(draft: Draft) {
	const values = {
		name: draft.name.trim(),
		items: draft.items.map(item => ({ id: item.id, text: item.text.trim() })),
		reviewMode: draft.reviewMode,
		abandonPeriodDays: periodDays[draft.period],
	};
	if (draft.id != null) {
		await os.apiWithDialog('expressions/request-regulations/update', { regulationId: draft.id, ...values });
	} else {
		await os.apiWithDialog('expressions/request-regulations/create', values);
	}
	await fetchRegulations();
}

function create() {
	drafts.value.unshift({ key: genId(), id: null, name: '', items: [], reviewMode: 'public', period: 'indefinitely' });
}

const headerActions = computed<PageHeaderItem[]>(() => [{
	icon: 'ti ti-plus',
	text: i18n.ts.create,
	handler: create,
}]);

fetchRegulations();

definePage(() => ({
	title: i18n.ts._expressionPack.regulation,
	icon: 'ti ti-list-check',
}));
</script>

<style lang="scss" module>
.regulation {
	padding: 16px;
}

.item {
	display: flex;
	align-items: flex-start;
	gap: 8px;
}

.itemText {
	flex: 1;
}

.remove {
	padding: 8px;
}

.footer {
	display: flex;
	justify-content: flex-end;
}
</style>

<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader v-model:tab="tab" :actions="headerActions" :tabs="headerTabs" :swipable="true">
	<div class="_spacer _gaps" style="--MI_SPACER-w: 700px;">
		<MkPagination v-slot="{ items }" :paginator="paginator" class="_gaps" withControl>
			<MkExpressionPackPreview v-for="item in items" :key="item.id" :pack="item" link @updated="isFollowing => paginator.updateItem(item.id, x => ({ ...x, isFollowing }))"/>
		</MkPagination>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, markRaw, ref } from 'vue';
import type { PageHeaderItem } from '@/types/page-header.js';
import MkPagination from '@/components/MkPagination.vue';
import MkExpressionPackPreview from '@/components/MkExpressionPackPreview.vue';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import { hasExpressionPolicy } from '@/utility/expression-policies.js';
import { expressionStatusLabelOf } from '@/utility/expression-status.js';
import { definePage } from '@/page.js';
import { Paginator } from '@/utility/paginator.js';
import { useRouter } from '@/router.js';

const router = useRouter();

const tabs = ['all', 'approved', 'alumni', 'qualified', 'pending', 'wip', 'graveyard'] as const;
const tab = ref<typeof tabs[number]>('all');

const paginator = markRaw(new Paginator('expressions/packs/list', {
	computedParams: computed(() => tab.value === 'all' ? {} : { status: tab.value }),
}));

const headerTabs = computed(() => tabs.map(key => ({
	key,
	title: key === 'all' ? i18n.ts.all : expressionStatusLabelOf(key),
})));

async function create() {
	const { canceled, result } = await os.form(i18n.ts.create, {
		name: {
			type: 'string',
			label: i18n.ts.name,
		},
		description: {
			type: 'string',
			multiline: true,
			required: false,
			label: i18n.ts.description,
		},
	});
	if (canceled || !result.name) return;

	const pack = await os.apiWithDialog('expressions/packs/create', {
		name: result.name,
		description: result.description || null,
	});
	router.push('/expression-packs/:packId/:initialTab?', { params: { packId: pack.id } });
}

const headerActions = computed<PageHeaderItem[]>(() => [
	...(hasExpressionPolicy('canCreateExpressionPackRequestRegulation') ? [{
		icon: 'ti ti-list-check',
		text: i18n.ts._expressionPack.regulation,
		handler: () => router.push('/expression-packs/regulations'),
	}] : []),
	...(hasExpressionPolicy('canCreateExpressionPack') ? [{
		icon: 'ti ti-plus',
		text: i18n.ts.create,
		handler: create,
	}] : []),
]);

definePage(() => ({
	title: i18n.ts._expressionPack.title,
	icon: 'ti ti-mood-happy',
}));
</script>

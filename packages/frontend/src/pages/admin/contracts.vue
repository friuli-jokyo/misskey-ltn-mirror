<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :actions="headerActions">
	<div class="_spacer" style="--MI_SPACER-w: 800px;">
		<div class="_gaps">
			<MkFolder v-for="contract in contracts" :key="contract.id">
				<template #label>{{ contract.title }}</template>
				<template #caption>{{ contract.kind }} <MkTime :time="contract.createdAt"/></template>
				<div class="_gaps_s">
					<MkInput v-model="drafts[contract.id].title">
						<template #label>{{ i18n.ts.title }}</template>
					</MkInput>
					<MkTextarea v-model="drafts[contract.id].text">
						<template #label>{{ i18n.ts.text }}</template>
					</MkTextarea>
					<MkA :to="`/admin/roles/${contract.roleId}`" class="_link">{{ i18n.ts._contract.roleOfVersion }}</MkA>
					<MkA :to="`/contracts/${encodeURIComponent(contract.kind)}`" class="_link">/contracts/{{ contract.kind }}</MkA>
					<MkButton primary @click="save(contract.id)">{{ i18n.ts.save }}</MkButton>
				</div>
			</MkFolder>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import * as Misskey from 'misskey-js';
import MkButton from '@/components/MkButton.vue';
import MkFolder from '@/components/MkFolder.vue';
import MkInput from '@/components/MkInput.vue';
import MkTextarea from '@/components/MkTextarea.vue';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { definePage } from '@/page.js';
import type { PageHeaderItem } from '@/types/page-header.js';

const contracts = ref<Misskey.entities.ContractVersion[]>([]);
const drafts = ref<Record<string, { title: string; text: string }>>({});

async function fetchContracts() {
	contracts.value = await misskeyApi('admin/contracts/list', {});
	drafts.value = Object.fromEntries(contracts.value.map(contract => [contract.id, { title: contract.title, text: contract.text }]));
}

fetchContracts();

async function save(id: string) {
	await os.apiWithDialog('admin/contracts/update', {
		contractVersionId: id,
		title: drafts.value[id].title,
		text: drafts.value[id].text,
	});
	await fetchContracts();
}

async function create() {
	const { canceled, result } = await os.form(i18n.ts.newVersion, {
		kind: {
			type: 'string',
			label: i18n.ts.type,
		},
		title: {
			type: 'string',
			label: i18n.ts.title,
		},
		text: {
			type: 'string',
			multiline: true,
			label: i18n.ts.text,
		},
	});
	if (canceled || !result.kind || !result.title || !result.text) return;

	await os.apiWithDialog('admin/contracts/create', {
		kind: result.kind,
		title: result.title,
		text: result.text,
	});
	await fetchContracts();
}

const headerActions = computed<PageHeaderItem[]>(() => [{
	icon: 'ti ti-plus',
	text: i18n.ts.newVersion,
	handler: create,
}]);

definePage(() => ({
	title: i18n.ts._contract.title,
	icon: 'ti ti-file-certificate',
}));
</script>

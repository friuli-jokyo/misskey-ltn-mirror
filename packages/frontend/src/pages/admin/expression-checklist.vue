<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<div class="_spacer _gaps_s" style="--MI_SPACER-w: 700px;">
		<MkExpressionChecklistItem v-for="(item, i) in items" :key="item.id" :number="i + 1">
			<MkTextarea v-model="item.text" mfmAutocomplete :mfmPreview="true" :class="$style.text"/>
			<button class="_button" :class="$style.remove" @click="items.splice(i, 1)"><i class="ti ti-trash"></i></button>
		</MkExpressionChecklistItem>
		<div :class="$style.footer">
			<MkButton rounded @click="add"><i class="ti ti-plus"></i> {{ i18n.ts.add }}</MkButton>
			<MkButton primary rounded :disabled="!canSave" @click="save"><i class="ti ti-check"></i> {{ i18n.ts.save }}</MkButton>
		</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import MkButton from '@/components/MkButton.vue';
import MkTextarea from '@/components/MkTextarea.vue';
import MkExpressionChecklistItem from '@/components/MkExpressionChecklistItem.vue';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { genId } from '@/utility/id.js';
import { definePage } from '@/page.js';

const items = ref<{ id: string; text: string }[]>([]);

const canSave = computed(() => items.value.every(item => item.text.trim().length > 0));

async function fetchChecklist() {
	const checklist = await misskeyApi('expressions/checklist/show', {});
	items.value = (checklist?.items ?? []).map(item => ({ id: item.id, text: item.text }));
}

function add() {
	items.value.push({ id: genId(), text: '' });
}

async function save() {
	await os.apiWithDialog('admin/expressions/checklist/update', {
		items: items.value.map(item => ({ id: item.id, text: item.text.trim(), kinds: ['emoji' as const] })),
	});
	await fetchChecklist();
}

fetchChecklist();

definePage(() => ({
	title: i18n.ts._expressionPack.checklist,
	icon: 'ti ti-checklist',
}));
</script>

<style lang="scss" module>
.text {
	flex: 1;
	min-width: 0;

	textarea {
		min-height: 72px;
		field-sizing: content;
	}
}

.remove {
	padding: 8px;
}

.footer {
	display: flex;
	justify-content: space-between;
}
</style>

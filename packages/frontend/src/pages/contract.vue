<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader>
	<div class="_spacer" style="--MI_SPACER-w: 800px;">
		<div v-if="contract" class="_gaps">
			<div class="_panel _gaps_s" :class="$style.body">
				<div :class="$style.title">{{ contract.title }}</div>
				<div :class="$style.text">{{ contract.text }}</div>
			</div>
			<div v-if="$i">
				<span v-if="contract.isAgreed"><i class="ti ti-check"></i> {{ i18n.ts._contract.agreed }}</span>
				<MkButton v-else primary rounded @click="agree()">{{ i18n.ts.agree }}</MkButton>
			</div>
		</div>
		<div v-else-if="loaded">{{ i18n.ts.nothing }}</div>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { ref, watch } from 'vue';
import * as Misskey from 'misskey-js';
import MkButton from '@/components/MkButton.vue';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { definePage } from '@/page.js';

const props = defineProps<{
	kind: string;
}>();

const contract = ref<Misskey.entities.ContractVersion | null>(null);
const loaded = ref(false);

async function fetchContract() {
	contract.value = await misskeyApi('contracts/show', { kind: props.kind });
	loaded.value = true;
}

watch(() => props.kind, fetchContract, { immediate: true });

async function agree() {
	if (contract.value == null) return;

	const { canceled } = await os.confirm({
		type: 'question',
		text: i18n.ts._contract.agreeConfirm,
	});
	if (canceled) return;

	await os.apiWithDialog('contracts/agree', { contractVersionId: contract.value.id });
	await fetchContract();
}

definePage(() => ({
	title: contract.value?.title ?? i18n.ts._contract.title,
	icon: 'ti ti-file-certificate',
}));
</script>

<style lang="scss" module>
.body {
	padding: 16px;
}

.title {
	font-weight: bold;
	font-size: 1.2em;
}

.text {
	white-space: pre-wrap;
}
</style>

<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkTooltip ref="tooltip" :showing="showing" :anchorElement="anchorElement" :maxWidth="340" @closed="emit('closed')">
	<div :class="$style.root">
		<MkReactionIcon :reaction="reaction" :class="$style.icon" :noStyle="true"/>
		<div :class="$style.name">{{ toWrittenEmojiKey(reaction.replace('@.', '')) }}</div>
	</div>
</MkTooltip>
</template>

<script lang="ts" setup>
import { } from 'vue';
import MkTooltip from './MkTooltip.vue';
import MkReactionIcon from '@/components/MkReactionIcon.vue';
import { toWrittenEmojiKey } from '@/custom-emojis.js';

defineProps<{
	showing: boolean;
	reaction: string;
	anchorElement: HTMLElement;
}>();

const emit = defineEmits<{
	(ev: 'closed'): void;
}>();
</script>

<style lang="scss" module>
.root {
	text-align: center;
}

.icon {
	display: block;
	height: 60px !important;
	max-width: 100%;
	font-size: 60px;
	margin: 0 auto;
	object-fit: contain;
}

.name {
	font-size: 0.9em;
}
</style>

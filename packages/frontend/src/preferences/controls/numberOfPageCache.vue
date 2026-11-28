<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<MkPreferenceContainer k="numberOfPageCache">
	<MkRange v-model="numberOfPageCache" :min="1" :max="10" :step="1" easing>
		<template #label><SearchLabel>{{ i18n.ts.numberOfPageCache }}</SearchLabel></template>
		<template #caption>{{ i18n.ts.numberOfPageCacheDescription }}</template>
	</MkRange>
</MkPreferenceContainer>
</template>

<script lang="ts" setup>
import MkRange from '@/components/MkRange.vue';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';

const numberOfPageCache = prefer.model('numberOfPageCache');
</script>

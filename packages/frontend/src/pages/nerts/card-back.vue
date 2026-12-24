<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<svg :viewBox="`0 0 ${CARD.width} ${CARD.height}`" :class="$style.root" :style="{ '--line': line }">
	<defs>
		<pattern :id="id" :x="CARD.inset" :y="CARD.inset" :width="CARD.lattice" :height="CARD.lattice" patternUnits="userSpaceOnUse">
			<circle v-if="name === 'dotted'" :cx="CARD.lattice / 2" :cy="CARD.lattice / 2" :r="CARD.dot"/>
			<path v-else :d="LINES[name]" :stroke-width="CARD.line"/>
		</pattern>
	</defs>
	<rect :width="CARD.width" :height="CARD.height" :rx="CARD.corner" :fill="PAPER_FILL" :class="$style.paper"/>
	<rect v-bind="FIELD" :fill="ground"/>
	<rect v-bind="FIELD" :fill="`url(#${id})`"/>
</svg>
</template>

<script lang="ts" setup>
import { computed, useId } from 'vue';
import { CARD_PATTERNS } from 'misskey-games/nerts/index.js';
import type { CardPattern } from 'misskey-games/nerts/index.js';
import { CARD, CARD_GROUNDS, LATTICE_LIGHT, PAPER } from '@/utility/tabletop/card-design.js';

const props = defineProps<{
	color: number;
	pattern: number;
}>();

const FIELD = { x: CARD.inset, y: CARD.inset, width: CARD.width - 2 * CARD.inset, height: CARD.height - 2 * CARD.inset, rx: CARD.corner - CARD.inset };
const PAPER_FILL = `rgb(${PAPER.map(channel => Math.round(channel * 255)).join(' ')})`;
const END = CARD.lattice;
const LINES: Record<Exclude<CardPattern, 'dotted'>, string> = {
	crossed: `M0 0L${END} ${END}M${END} 0L0 ${END}`,
	grid: `M0 0H${END}M0 ${END}H${END}M0 0V${END}M${END} 0V${END}`,
	ruled: `M${END} 0L0 ${END}M-1 1L1 -1M${END - 1} ${END + 1}L${END + 1} ${END - 1}`,
};

const id = useId();
const name = computed(() => CARD_PATTERNS[props.pattern]);
const ground = computed(() => `rgb(${CARD_GROUNDS[props.color].join(' ')})`);
const line = computed(() => `rgb(${CARD_GROUNDS[props.color].map(channel => channel * (1 + LATTICE_LIGHT)).join(' ')})`);
</script>

<style lang="scss" module>
.root {
	display: block;

	path {
		fill: none;
		stroke: var(--line);
	}

	circle {
		fill: var(--line);
	}
}

.paper {
	stroke: rgb(0 0 0 / 20%);
}
</style>

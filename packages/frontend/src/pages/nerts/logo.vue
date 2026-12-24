<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.root" :style="{ '--corner': CORNER }" role="img" :aria-label="i18n.ts._nerts.nerts">
	<div :class="$style.scene">
		<div :class="$style.table">
			<div v-for="[letter, suit] in PILES" :key="letter" :class="[$style.pile, { [$style.red]: suit === '♥' || suit === '♦' }]">
				<span :class="$style.letter">{{ letter }}</span>
				<span :class="$style.suit">{{ suit }}&#xFE0E;</span>
			</div>
		</div>
	</div>
</div>
</template>

<script lang="ts" setup>
import { i18n } from '@/i18n.js';
import { CARD } from '@/utility/tabletop/card-design.js';

const PILES = [['N', '♠'], ['E', '♥'], ['R', '♣'], ['T', '♦'], ['S', '♠']] as const;
const CORNER = `${CARD.corner / CARD.width}em`;
</script>

<style lang="scss" module>
@use "sass:list";
@use "sass:math";

$unit: math.div(1em, 64);
$count: 5;
$height: 90 * $unit;
$pitch: 88 * $unit;
$margin: 28 * $unit;
$sheet: 6;
$sheets: 3;

@function edges($depth, $light, $dark) {
	$shadows: ();
	@for $i from 1 through $depth {
		$shadows: list.append($shadows, (-$i * $unit) ($i * $unit) 0 if(sass($i % $sheet < 2): $dark; else: $light), $separator: comma);
	}
	@return $shadows;
}

.root {
	container-type: inline-size;
	max-width: 400px;
	aspect-ratio: 2;
	margin: auto;
	user-select: none;
}

.scene {
	position: relative;
	height: 100%;
	font-size: math.div(100cqw, 10.5);
}

.table {
	position: absolute;
	top: 50%;
	left: 50%;
	width: $pitch * ($count - 1) + 1em + 2 * $margin;
	height: $height + 2 * $margin;
	border-radius: calc(var(--corner) + $margin);
	background: #2c7a50;
	box-shadow: edges(12, #1c5437, #1c5437), (-20 * $unit) (20 * $unit) (16 * $unit) rgb(0 0 0 / 0.4);
	transform: translate(-50%, -50%) matrix(0.866, -0.5, 0.866, 0.5, 0, 0);
}

.pile {
	position: absolute;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	width: 1em;
	height: $height;
	border-radius: var(--corner);
	background: #fffdf7;
	color: #1a1a1a;
	line-height: 1;

	&::after {
		content: '';
		position: absolute;
		left: var(--corner);
		right: calc(0.1 * var(--corner));
		top: 100%;
		background: rgb(0 0 0 / 0.2);
		transform: skewX(-45deg);
		transform-origin: top;
	}

	@for $i from 1 through $count {
		$depth: ($count - $i + 1) * $sheets * $sheet;

		&:nth-child(#{$i}) {
			z-index: $count - $i;
			top: $margin - $depth * $unit;
			left: $margin + ($i - 1) * $pitch + $depth * $unit;
			box-shadow: edges($depth, #e4e0d4, #b9b4a6), (-$depth * $unit - 4 * $unit) ($depth * $unit + 4 * $unit) (8 * $unit) rgb(0 0 0 / 0.5);

			&::after {
				height: $depth * $unit;
			}
		}
	}
}

.red {
	color: #c8202f;
}

.letter {
	font-size: 0.9em;
	font-weight: bold;
}

.suit {
	font-size: 0.45em;
}
</style>

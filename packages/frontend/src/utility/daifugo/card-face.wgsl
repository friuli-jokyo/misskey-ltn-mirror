/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

const BODY_SUIT: f32 = 40.0 * UNIT;
const JOKER: u32 = 16u;
const HAT_SHAPE: u32 = 17u;
const WORD_SHAPE: u32 = 18u;
const WORD_MIDDLE: f32 = 200.0;
const LETTER_UNITS: f32 = 350.0;
const LETTER_HEIGHT: f32 = 10.5 * UNIT;
const GLYPH_WIDTHS = array<f32, 13>(642.0, 478.0, 494.0, 507.0, 494.0, 493.0, 482.0, 496.0, 493.0, 750.0, 440.0, 652.0, 542.0);

fn mark(at: vec2f, middle: vec2f, size: f32, shape: u32, trail: Trail, px: vec2f) -> f32 {
	let s = SUIT_UNITS / size;
	return fill((at.x - middle.x) * s + 500.0, (at.y - middle.y) * s + 500.0, 1.0 / (s * px), trail, shape);
}

fn ink(at: vec2f, h: f32, rank: u32, suit: u32, trail: Trail, px: vec2f) -> f32 {
	let first = at - 0.5 * abs(trail.span);
	let last = at + 0.5 * abs(trail.span);
	let shape = select(SUIT_SHAPES + suit, HAT_SHAPE, rank == JOKER);
	let beside = INDEX_PADDING + INDEX_SUIT;
	let beneath = INDEX_HEIGHT + INDEX_SUIT;
	let middle = INDEX_PADDING + 0.5 * INDEX_SUIT;
	var sum = 0.0;
	if (last.y > INDEX_HEIGHT && (last.x > beside || last.y > beneath)) {
		sum += mark(at, vec2f(1.0, h) - INDEX_PADDING - 0.5 * BODY_SUIT, BODY_SUIT, shape, trail, px);
	}
	if (rank == JOKER) {
		if (first.x <= beside) {
			let s = LETTER_UNITS / LETTER_HEIGHT;
			sum += fill((at.x - middle) * s + WORD_MIDDLE, (at.y - 0.5 * (INDEX_HEIGHT - GLYPH_HEIGHT)) * s, 1.0 / (s * px), trail, WORD_SHAPE);
		}
		return sum;
	}
	if (last.y > INDEX_HEIGHT && first.y <= beneath && first.x <= beside) {
		sum += mark(at, vec2f(middle, INDEX_HEIGHT + 0.5 * INDEX_SUIT), INDEX_SUIT, shape, trail, px);
	}
	if (first.y <= INDEX_HEIGHT && first.x <= beside + INDEX_PADDING) {
		let s = GLYPH_UNITS / GLYPH_HEIGHT;
		sum += fill((at.x - middle) * s + 0.5 * GLYPH_WIDTHS[rank - 1u], (at.y - 0.5 * (INDEX_HEIGHT - GLYPH_HEIGHT)) * s, 1.0 / (s * px), trail, rank - 1u);
	}
	return sum;
}

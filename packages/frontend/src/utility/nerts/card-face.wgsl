/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

const BODY_SUIT: f32 = 50.0 * UNIT;

fn ink(at: vec2f, h: f32, rank: u32, suit: u32, trail: Trail, px: vec2f) -> f32 {
	let first = at - 0.5 * abs(trail.span);
	let last = at + 0.5 * abs(trail.span);
	let beside = 1.0 - INDEX_PADDING - INDEX_SUIT;
	var sum = 0.0;
	if (last.y > INDEX_HEIGHT) {
		let s = SUIT_UNITS / BODY_SUIT;
		sum += fill((at.x - 0.5) * s + 500.0, (at.y - 0.5 * (INDEX_HEIGHT + h)) * s + 500.0, 1.0 / (s * px), trail, SUIT_SHAPES + suit);
	}
	if (first.y <= INDEX_HEIGHT && last.x > beside) {
		let s = SUIT_UNITS / INDEX_SUIT;
		sum += fill((at.x - 1.0 + INDEX_PADDING + 0.5 * INDEX_SUIT) * s + 500.0, (at.y - 0.5 * INDEX_HEIGHT) * s + 500.0, 1.0 / (s * px), trail, SUIT_SHAPES + suit);
	}
	if (first.y <= INDEX_HEIGHT && first.x <= beside) {
		let s = GLYPH_UNITS / GLYPH_HEIGHT;
		sum += fill((at.x - INDEX_PADDING) * s, (at.y - 0.5 * (INDEX_HEIGHT - GLYPH_HEIGHT)) * s, 1.0 / (s * px), trail, rank - 1u);
	}
	return sum;
}

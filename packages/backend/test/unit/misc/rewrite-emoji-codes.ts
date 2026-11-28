/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { isEmojiCode, rewriteEmojiCodes } from '@/misc/rewrite-emoji-codes.js';

describe('rewriteEmojiCodes', () => {
	const codes = new Map([['foo', '_id1'], ['bar', '_id2']]);

	test('絵文字の code を書き換える', () => {
		expect(rewriteEmojiCodes('a :foo: b :bar: c :baz:', codes)).toBe('a :_id1: b :_id2: c :baz:');
	});

	test('装飾の中の絵文字も書き換える', () => {
		expect(rewriteEmojiCodes('**:foo:** $[spin :bar:]', codes)).toBe('**:_id1:** $[spin :_id2:]');
	});

	test('コードの中は絵文字ではないので書き換えない', () => {
		expect(rewriteEmojiCodes('`:foo:`', codes)).toBe('`:foo:`');
	});

	test('書き換えるものが無ければ元の文字列を返す', () => {
		const text = 'plain  text\n\n:baz:';
		expect(rewriteEmojiCodes(text, codes)).toBe(text);
		expect(rewriteEmojiCodes(null, codes)).toBe(null);
	});
});

describe('isEmojiCode', () => {
	test('MFM で絵文字として読めるものだけ通す', () => {
		expect(isEmojiCode('fox')).toBe(true);
		expect(isEmojiCode('fox_2')).toBe(true);
		expect(isEmojiCode('a b')).toBe(false);
		expect(isEmojiCode('a:b')).toBe(false);
		expect(isEmojiCode('')).toBe(false);
	});
});

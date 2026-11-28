/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { contentDisposition } from '@/misc/content-disposition.js';

describe('misc:content-disposition', () => {
	test('inline', () => {
		expect(contentDisposition('inline', 'foo bar')).toMatch(/^inline; filename="?foo_bar"?; filename\*=UTF-8''foo%20bar$/);
	});
	test('attachment', () => {
		expect(contentDisposition('attachment', 'foo bar')).toMatch(/^attachment; filename="?foo_bar"?; filename\*=UTF-8''foo%20bar$/);
	});
	test('non ascii', () => {
		expect(contentDisposition('attachment', 'ファイル名')).toMatch(/^attachment; filename="?_____"?; filename\*=UTF-8''%E3%83%95%E3%82%A1%E3%82%A4%E3%83%AB%E5%90%8D$/);
	});
	test('filename at limit', () => {
		expect(contentDisposition('inline', `${'a'.repeat(251)}.png`)).toMatch(/^inline; filename="?a{251}\.png"?$/);
	});
	test('long filename', () => {
		expect(contentDisposition('inline', `${'a'.repeat(1000)}.webp`)).toMatch(/^inline; filename="?a{250}\.webp"?$/);
	});
	test('long non ascii filename', () => {
		expect(contentDisposition('inline', `${'あ'.repeat(1000)}.webp`)).toMatch(/^inline; filename="?_{83}\.webp"?; filename\*=UTF-8''(%E3%81%82){83}\.webp$/);
	});
	test('surrogate pair', () => {
		expect(contentDisposition('inline', `${'😀'.repeat(200)}.png`)).toMatch(/^inline; filename="?_{124}\.png"?; filename\*=UTF-8''(%F0%9F%98%80){62}\.png$/);
	});
	test('long extension', () => {
		expect(contentDisposition('inline', `x.${'a'.repeat(1000)}`)).toMatch(/^inline; filename="?x\.a{253}"?$/);
	});
});

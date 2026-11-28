/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, test, assert, afterEach } from 'vitest';
import { render, cleanup, type RenderResult } from '@testing-library/vue';
import { preferState } from '../setup.unit.js';
import { getEmojiName } from '@@/js/emojilist.js';
import { components } from '@/components/index.js';
import { directives } from '@/directives/index.js';
import MkEmoji from '@/components/global/MkEmoji.vue';
import MkCustomEmoji from '@/components/global/MkCustomEmoji.vue';
import MkReactionTooltip from '@/components/MkReactionTooltip.vue';
import MkReactionsViewerDetails from '@/components/MkReactionsViewer.details.vue';
import { customEmojiCodesById } from '@/custom-emojis.js';

describe('Emoji', () => {
	const renderEmoji = (emoji: string): RenderResult => {
		return render(MkEmoji, {
			props: { emoji },
			global: { directives, components },
		});
	};

	afterEach(() => {
		cleanup();
		preferState.emojiStyle = '';
	});

	describe('MkEmoji', () => {
		test('Should render selector-less heart with color in native mode', async () => {
			preferState.emojiStyle = 'native';
			const mkEmoji = await renderEmoji('\u2764'); // monochrome heart
			assert.ok(mkEmoji.queryByText('\u2764\uFE0F')); // colored heart
			assert.ok(!mkEmoji.queryByText('\u2764'));
		});
	});

	describe('ID-based custom emoji keys', () => {
		afterEach(() => {
			customEmojiCodesById.clear();
		});

		test('Should show the viewer\'s code in the reaction tooltip', async () => {
			customEmojiCodesById.set('9abc', 'blobcat');
			const tooltip = render(MkReactionTooltip, {
				props: { showing: true, reaction: ':_9abc@.:', anchorElement: window.document.body },
				global: { directives, components },
			});
			assert.ok(tooltip.queryByText(':blobcat:'));
			assert.ok(!tooltip.queryByText(':_9abc:'));
		});

		test('Should show the viewer\'s code in the reaction details tooltip', async () => {
			customEmojiCodesById.set('9abc', 'blobcat');
			const details = render(MkReactionsViewerDetails, {
				props: { showing: true, reaction: ':_9abc@.:', users: [], count: 0, anchorElement: window.document.body },
				global: { directives, components },
			});
			assert.ok(details.queryByText(':blobcat:'));
		});

		test('Should keep the ID form when the viewer has no code for the emoji', async () => {
			const tooltip = render(MkReactionTooltip, {
				props: { showing: true, reaction: ':_9abc@.:', anchorElement: window.document.body },
				global: { directives, components },
			});
			assert.ok(tooltip.queryByText(':_9abc:'));
		});

		test('Should not map remote reactions', async () => {
			customEmojiCodesById.set('9abc', 'blobcat');
			const tooltip = render(MkReactionTooltip, {
				props: { showing: true, reaction: ':_9abc@remote.example:', anchorElement: window.document.body },
				global: { directives, components },
			});
			assert.ok(tooltip.queryByText(':_9abc@remote.example:'));
		});

		test('Should use the viewer\'s code for the title of a local emoji', async () => {
			customEmojiCodesById.set('9abc', 'blobcat');
			const emoji = render(MkCustomEmoji, {
				props: { name: '_9abc', host: null, url: 'https://example.com/emoji.png' },
				global: { directives, components },
			});
			assert.strictEqual(emoji.container.querySelector('img')?.getAttribute('title'), ':blobcat:');
		});
	});

	describe('Emoji list', () => {
		test('Should get the name of the heart', () => {
			assert.strictEqual(getEmojiName('\u2764'), 'heart');
		});
	});
});

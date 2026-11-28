/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, test, assert, afterEach, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { render, cleanup } from '@testing-library/vue';
import * as Misskey from 'misskey-js';
import type { Reactive } from 'vue';
import { noteEvents, useNoteCapture } from '@/composables/use-note-capture.js';
import type { ReactiveNoteData } from '@/composables/use-note-capture.js';
import { customEmojiIdsByCode } from '@/custom-emojis.js';

vi.mock('@/i.js', async (importOriginal) => ({
	...await importOriginal<typeof import('@/i.js')>(),
	$i: { id: 'me' },
}));

vi.mock('@/utility/misskey-api.js', async (importOriginal) => ({
	...await importOriginal<typeof import('@/utility/misskey-api.js')>(),
	misskeyApi: () => new Promise(() => {}),
}));

describe('useNoteCapture', () => {
	afterEach(() => {
		cleanup();
		customEmojiIdsByCode.clear();
	});

	const capture = (reactions: Record<string, number>): Reactive<ReactiveNoteData> => {
		const note = {
			id: 'n1',
			createdAt: new Date(0).toISOString(),
			reactions,
			reactionCount: Object.values(reactions).reduce((a, b) => a + b, 0),
			reactionEmojis: {},
			myReaction: null,
		} as unknown as Misskey.entities.Note;
		let $note: Reactive<ReactiveNoteData> | undefined;
		render(defineComponent({
			setup() {
				$note = useNoteCapture({ note, parentNote: null, mock: true }).$note;
				return () => h('div');
			},
		}));
		return $note!;
	};

	test('Should count a reaction made with the viewer\'s code under the ID-based key the server uses', () => {
		customEmojiIdsByCode.set('blobcat', '9abc');
		const $note = capture({ ':_9abc@.:': 1 });

		noteEvents.emit('reacted:n1', { userId: 'me', reaction: ':blobcat:' });
		assert.deepEqual({ ...$note.reactions }, { ':_9abc@.:': 2 });
		assert.equal($note.reactionCount, 2);
		assert.equal($note.myReaction, ':_9abc@.:');

		noteEvents.emit('reacted:n1', { userId: 'me', reaction: ':_9abc@.:' });
		assert.deepEqual({ ...$note.reactions }, { ':_9abc@.:': 2 });
		assert.equal($note.reactionCount, 2);

		noteEvents.emit('unreacted:n1', { userId: 'me', reaction: ':blobcat:' });
		assert.deepEqual({ ...$note.reactions }, { ':_9abc@.:': 1 });
		assert.equal($note.myReaction, null);
	});

	test('Should leave Unicode, remote and unknown keys as they are', () => {
		const $note = capture({});

		noteEvents.emit('reacted:n1', { userId: 'a', reaction: '👍' });
		noteEvents.emit('reacted:n1', { userId: 'b', reaction: ':blobcat@remote.example:' });
		noteEvents.emit('reacted:n1', { userId: 'c', reaction: ':unknown:' });
		assert.deepEqual({ ...$note.reactions }, { '👍': 1, ':blobcat@remote.example:': 1, ':unknown@.:': 1 });
	});
});

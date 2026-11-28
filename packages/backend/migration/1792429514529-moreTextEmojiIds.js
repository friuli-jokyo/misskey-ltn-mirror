/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

const tables = ['chat_message', 'channel', 'clip', 'page', 'gallery_post', 'flash', 'abuse_user_report', 'announcement', 'note_draft'];

export class MoreTextEmojiIds1792429514529 {
	name = 'MoreTextEmojiIds1792429514529'

	async up(queryRunner) {
		for (const table of tables) {
			await queryRunner.query(`ALTER TABLE "${table}" ADD "emojiIds" jsonb`);
		}
	}

	async down(queryRunner) {
		for (const table of tables) {
			await queryRunner.query(`ALTER TABLE "${table}" DROP COLUMN "emojiIds"`);
		}
	}
}

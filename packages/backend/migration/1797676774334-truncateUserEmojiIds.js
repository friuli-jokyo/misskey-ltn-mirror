/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export class TruncateUserEmojiIds1797676774334 {
	name = 'TruncateUserEmojiIds1797676774334'

	async up(queryRunner) {
		await queryRunner.query(`
			UPDATE "user" SET "emojiIds" = (
				SELECT coalesce(jsonb_object_agg("t"."k", "t"."v"), '{}'::jsonb)
				FROM jsonb_each("user"."emojiIds") AS "t"("k", "v")
				WHERE "t"."k" = ANY("user"."emojis")
			) WHERE "emojiIds" IS NOT NULL AND (SELECT count(*) FROM jsonb_object_keys("user"."emojiIds")) > 128
		`);
	}

	async down(queryRunner) {
	}
}

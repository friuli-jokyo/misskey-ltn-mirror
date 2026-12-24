/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export const GAME_NAMES = ['nerts', 'daifugo'] as const;

export type GameName = typeof GAME_NAMES[number];

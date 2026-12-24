/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { UNIT } from './card-design.js';
import { FACE, MARK, blend, mix } from './shapes.js';
import type { Point } from 'misskey-games';
import type { Avatar } from './shapes.js';

export const TOKEN_HEIGHT = 2 * UNIT;
const ABSENT_LIGHT = 0.5;

export const avatarToken = (w: number, user: string, { x, y }: Point, present: number, marked: number): Avatar => ({ kind: 'avatar', user, size: w, x, y, light: mix(ABSENT_LIGHT, 1, present), body: present, rim: blend(FACE, MARK, marked), height: TOKEN_HEIGHT * w });

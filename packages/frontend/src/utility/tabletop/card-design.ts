/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

type Channels = readonly [red: number, green: number, blue: number];

export const GROUNDS = {
	orange: [217, 72, 15],
	blue: [25, 113, 194],
	green: [47, 158, 68],
	purple: [156, 54, 181],
	yellow: [224, 161, 0],
	gray: [73, 80, 87],
	cyan: [59, 201, 219],
	pink: [250, 162, 193],
} satisfies Record<string, Channels>;

export const CARD = { width: 64, height: 88, index: 28, corner: 8, inset: 4, lattice: 8, line: 1, dot: 2 } as const;
export const UNIT = 1 / CARD.width;
export const ASPECT = CARD.height * UNIT;
export const CORNER = CARD.corner * UNIT;
export const LATTICE_LIGHT = 0.25;
export const PAPER = [1, 0.9921875, 0.96875].map(channel => channel * 0.96875);
export const CARD_GROUNDS: Channels[] = Object.values(GROUNDS);

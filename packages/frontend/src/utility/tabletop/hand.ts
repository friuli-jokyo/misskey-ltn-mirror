/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { UNIT } from './card-design.js';
import { STRAIGHT } from './piece.js';
import { FACE, fade, mix } from './shapes.js';
import { TOKEN_HEIGHT } from './token.js';
import type { Point } from 'misskey-games';
import type { Color, Frame } from './shapes.js';

const FINGER_RIM = 2 * UNIT;
const FINGER = 16 * UNIT;

export function drawHand(frame: Frame, w: number, tip: Point, color: Color, seen: number, holding: number): void {
	const size = FINGER * w;
	const posture = { x: tip.x - size / 2, y: tip.y - size / 2, lift: mix(1, 0, holding), tiltX: 0, tiltY: 0, angle: 0 };
	frame.cards.push({ kind: 'shadow', ...posture, w: size, h: size, start: posture, bow: STRAIGHT, bowed: { x: 0, y: 0 }, print: 0, color, stack: 1, strength: seen * (1 - holding) });
	frame.hands.push({ kind: 'disc', x: posture.x, y: posture.y, size, depth: -TOKEN_HEIGHT * w, bevel: UNIT * w, fill: fade(color, seen), border: { color: FACE, width: FINGER_RIM * w } });
}

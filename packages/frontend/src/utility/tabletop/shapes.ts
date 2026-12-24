/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { CARD_GROUNDS } from './card-design.js';
import type { Point, Seat } from 'misskey-games';
import type { Bow } from './piece.js';

export type Rectangle = Point & { w: number; h: number };
export type Area = Rectangle & { round: number };
export type Spot = Point & { angle: number };
export type Color = readonly [number, number, number, number];
export type Panel = { fill: Color; border?: { color: Color; width: number }; bevel?: number } & (Rectangle & { kind: 'box'; round: number; depth: number } | Opening & { kind: 'belts'; filled: number } | Point & { kind: 'disc' | 'token'; size: number; depth: number });
export type Opening = Rectangle & { pitch: number; depth: number };
type Letters = Point & { text: string; size: number; bold: boolean; color: Color };
export type Text = Letters & { kind: 'text'; ground: 'paper' | 'felt' };
export type Numeral = Letters & { kind: 'numeral'; opening: Opening; shift: number };
export type Avatar = { kind: 'avatar'; user: string; size: number; x: number; y: number; light: number; body: number; rim: Color; height: number };
export type Posture = Point & { lift: number; tiltX: number; tiltY: number; angle: number };
type Solid = Rectangle & Posture & { start: Posture; bow: Bow; bowed: Point; stack: number; color: Color };
export type Side = { kind: 'face'; rank: number; suit: number } | { kind: 'back'; pattern: number };
export type PlayingCard = Solid & Side & { contact: Point & { strength: number; angle?: number }; grounded: number };
export type Shadow = Solid & { kind: 'shadow'; print: number; strength: number };
export type Slot = Rectangle & { kind: 'slot'; opacity: number };
export type CardShape = PlayingCard | Shadow | Slot;
export type Figure = Rectangle & { fill: Color; edge: Color; shape: Color; form: number };
export type Measure = (text: string, size: number, bold: boolean) => number;
export type Frame = { cards: CardShape[]; panels: Panel[]; hands: Panel[]; labels: (Text | Numeral)[]; avatars: Avatar[]; cardWidth: number; figures?: { flat: Figure[]; standing: Figure[] }; raised?: (PlayingCard | Shadow)[] };

export const covers = ({ x, y, w, h }: Rectangle, at: Point): boolean => at.x >= x && at.x < x + w && at.y >= y && at.y < y + h;

const rgb = (r: number, g: number, b: number): Color => [r / 255, g / 255, b / 255, 1];

export const TINTS = CARD_GROUNDS.map(([r, g, b]) => rgb(r, g, b));
export const SUITS = [rgb(27, 27, 31), rgb(208, 32, 46), rgb(208, 32, 46), rgb(27, 27, 31)];
export const FELT: Color = [0.2, 0.4, 0.31, 1];
export const INK = rgb(29, 70, 52);
export const FACE: Color = [0.96875, 0.96118, 0.93848, 1];
export const MARK = rgb(255, 213, 74);
export const LOCK_DIM = 0.3125;

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const white = (alpha: number): Color => [1, 1, 1, alpha];
export const shade = (amount: number): Color => [0, 0, 0, amount];
export const glow = (amount: number): Color => shade(-amount);
export const fade = (color: Color, alpha: number): Color => [color[0], color[1], color[2], color[3] * alpha];
export const blend = (a: Color, b: Color, t: number): Color => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t), mix(a[3], b[3], t)];
export const tint = (seats: (Seat | null)[], player: number): Color => TINTS[seats[player]?.color ?? player];

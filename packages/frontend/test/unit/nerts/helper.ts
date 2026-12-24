/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { PILES } from 'misskey-games/nerts/index.js';
import { snapshot as commonSnapshot, seat } from '../games/helper.js';
import type { Point } from 'misskey-games';
import type { Card, InputMessage, MatchStage, NertsTypes, Snapshot, View } from 'misskey-games/nerts/index.js';
import type { ButtonId } from '@/utility/nerts/status.js';
import type { CardShape, Frame } from '@/utility/tabletop/shapes.js';
import { Table } from '@/utility/nerts/table.js';

export { gathering, seat } from '../games/helper.js';

export const CANVAS = { width: 1280, height: 2000 };
const LABELS = { nerts: 'nerts', stuck: 'stuck', ready: 'ready', close: 'close' };

const measure = (text: string, size: number) => text.length * size;
const middle = ({ x, y, w, h }: Pick<CardShape, 'x' | 'y' | 'w' | 'h'>): Point => ({ x: x + w / 2, y: y + h / 2 });

export const cardId = (owner: number, suit: number, rank: number): Card => owner * 52 + suit * 13 + rank - 1;

export const playing = (game: View): MatchStage => ({ type: 'playing', round: 1, game });
export const arranging = (game: View, winners: number[] | null = null): MatchStage => ({ type: 'arranging', round: 1, game, winners });
export const tallied = (game: View): MatchStage => ({ type: 'tallied', round: 1, game });
export const finished = (game: View, winners: number[]): MatchStage => ({ type: 'finished', round: 1, game, winners });

export const snapshot = (stage: MatchStage, state: Partial<Snapshot> = {}): Snapshot => commonSnapshot<NertsTypes>(stage, {
	seats: Array.from({ length: stage.type === 'gathering' ? 2 : stage.game.players.length }, (_, player) => seat(player)),
	...state,
});

export function draw(table: Table, elapsed = 0): Frame {
	return table.draw(elapsed, measure, LABELS);
}

export function run(table: Table, seconds: number, act: (elapsed: number) => void = () => {}): void {
	for (let time = 0; time < seconds; time += 1 / 60) {
		draw(table, 1 / 60);
		act(1 / 60);
	}
}

export function facesIn(table: Table): (Point & { suit: number; rank: number; angle: number })[] {
	return draw(table).cards.filter(shape => shape.kind === 'face').map(shape => ({ ...middle(shape), suit: shape.suit, rank: shape.rank, angle: shape.angle }));
}

export function pointAt(table: Table, card: Card): Point {
	const face = facesIn(table).find(({ suit, rank }) => suit * 13 + rank - 1 === card % 52);
	if (face == null) throw new Error(`card ${card} is not shown`);
	return { x: face.x, y: face.y };
}

export function emptySlots(table: Table): Point[] {
	return draw(table).cards.filter(({ kind }) => kind === 'slot').map(middle);
}

export function pilePoints(table: Table, size = 2): Point[] {
	return Array.from({ length: size * PILES }, (_, pile) => table.layout.cardMiddle(table.layout.pile(pile)));
}

export function ownStock({ layout }: Table, player = 0): Point {
	return layout.cardMiddle(layout.stock(player));
}

export function push(table: Table, id: ButtonId): void {
	const label = draw(table).labels.find(candidate => candidate.kind === 'text' && candidate.text === LABELS[id]);
	if (label?.kind !== 'text') throw new Error(`button ${id} is not shown`);
	const x = label.x + measure(label.text, label.size) / 2;
	table.press(x, label.y);
	table.lift(x, label.y);
}

export function drag(table: Table, from: Point, to: Point): void {
	table.press(from.x, from.y);
	table.drag(to.x, to.y);
	table.lift(to.x, to.y);
}

export function openTable({ size = 2, player = 0, calm = false }: { size?: number; player?: number | null; calm?: boolean } = {}) {
	const sent: InputMessage[] = [];
	const closes: true[] = [];
	const table = new Table(size, player, calm, message => sent.push(message) - 1, () => { closes.push(true); });
	table.resize(CANVAS.width, CANVAS.height);
	return { table, sent, closes };
}

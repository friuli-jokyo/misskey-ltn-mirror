/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Sealer } from '../../../../backend/src/games/Sealer.js';
import { snapshot as commonSnapshot, seat } from '../games/helper.js';
import type { Point } from 'misskey-games';
import type { Card, DaifugoTypes, ExchangeView, InputMessage, MatchStage, Snapshot, StateMessage, View } from 'misskey-games/daifugo/index.js';
import type { Frame, Numeral, PlayingCard } from '@/utility/tabletop/shapes.js';
import { Table } from '@/utility/daifugo/table.js';

export { seat } from '../games/helper.js';

export const WIDE = { width: 1280, height: 720 };
export const TALL = { width: 780, height: 1688 };

const measure = (text: string, size: number) => text.length * size / 2;

export const view = (state: Partial<View> = {}): View => ({ hands: [3, 3, 3], field: { type: 'open' }, turn: 1, revolution: false, finished: [], fouled: [], dethroned: null, order: null, ...state });

const standing = (size: number) => ({ round: 1, order: null, totals: Array.from({ length: size }, () => 0) });

export const playing = (game: View): MatchStage => ({ type: 'playing', ...standing(game.hands.length), game });
export const exchanging = (game: ExchangeView, round = 2): MatchStage => ({ type: 'exchanging', ...standing(game.hands.length), round, game });
export const ranked = (game: View, order: number[], totals: number[], winners: number[] | null = null): MatchStage => ({ type: 'ranked', round: 1, order, totals, winners, game: { ...game, order } });
export const finished = (game: View, order: number[], totals: number[], winners: number[]): MatchStage => ({ type: 'finished', round: 1, order, totals, winners, game: { ...game, order } });

export type Bench = Awaited<ReturnType<typeof openTable>>;

export async function openTable({ size = 3, player = 0, calm = false, canvas = WIDE, key = undefined }: { size?: number; player?: number | null; calm?: boolean; canvas?: typeof WIDE; key?: string | null } = {}) {
	const sealer = new Sealer();
	const sent: InputMessage[] = [];
	const closes: true[] = [];
	const changes: true[] = [];
	const time = { now: 0, connected: true };
	const table = new Table({
		size, player, calm,
		key: key !== undefined ? key : player != null ? sealer.key : null,
		send: message => time.connected ? sent.push(message) - 1 : null,
		onClose: () => { closes.push(true); },
		change: () => { changes.push(true); },
		now: () => time.now,
	});
	table.resize(canvas.width, canvas.height);
	const draw = (elapsed = 0): Frame => table.draw(elapsed, measure, 'close');
	const run = (seconds: number, act: () => void = () => {}): Frame => {
		for (let left = seconds; left > 1e-9; left -= 1 / 60) {
			time.now += 1000 / 60;
			draw(1 / 60);
			act();
		}
		return draw();
	};
	const receive = async (message: StateMessage): Promise<void> => {
		const before = changes.length;
		table.receive(structuredClone(message), `c${player}`);
		if (message.type !== 'snapshot' || message.sealed[`c${player}`] == null || key !== undefined) return;
		while (changes.length === before) await new Promise(resolve => setTimeout(resolve, 0));
	};
	const snapshot = (stage: MatchStage, own: Card[] | null = null, state: Partial<Snapshot> = {}): Snapshot => commonSnapshot<DaifugoTypes>(stage, {
		seats: Array.from({ length: size }, (_, index) => seat(index)),
		sealed: own != null ? { [`c${player}`]: sealer.seal(own) } : {},
		...state,
	});
	const show = async (...given: Parameters<typeof snapshot>): Promise<void> => {
		await receive(snapshot(...given));
		run(3);
	};
	return { table, sent, closes, time, draw, run, receive, snapshot, show };
}

const facesIn = (cards: (PlayingCard | { kind: 'shadow' | 'slot' })[]): PlayingCard[] => cards.filter(card => card.kind === 'face');
const cardIn = (card: PlayingCard): Card => card.kind === 'face' ? card.rank === 16 ? 52 + card.suit : card.suit * 13 + card.rank - 1 : -1;

export const heldFaces = ({ raised = [] }: Frame): Card[] => facesIn(raised).map(cardIn);
export const lyingFaces = ({ cards }: Frame): Card[] => facesIn(cards).map(cardIn);
export const backs = ({ cards }: Frame): PlayingCard[] => cards.filter(card => card.kind === 'back');

export function heldCard(frame: Frame, card: Card): PlayingCard {
	const found = frame.raised?.filter(shape => shape.kind === 'face').find(shape => cardIn(shape) === card);
	if (found == null) throw new Error(`card ${card} is not held`);
	return found;
}

export function indexPoint(frame: Frame, card: Card): Point {
	const { x, y, w, h, angle } = heldCard(frame, card);
	const across = -w * 0.38;
	const up = h * 0.32;
	return { x: x + w / 2 + across * Math.cos(angle) + up * Math.sin(angle), y: y + h / 2 + across * Math.sin(angle) - up * Math.cos(angle) };
}

export const middle = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }): Point => ({ x: x + w / 2, y: y + h / 2 });

export function tap({ table }: Pick<Bench, 'table'>, { x, y }: Point): void {
	if (table.press(x, y)) table.lift(x, y);
}

export function pull(bench: Bench, cards: Card[]): void {
	for (const card of cards) {
		tap(bench, indexPoint(bench.draw(), card));
		bench.run(1);
	}
}

export const pressField = (bench: Bench): void => tap(bench, middle(bench.table.layout.fieldArea(0)));

export const numerals = ({ labels }: Frame): Numeral[] => labels.filter(label => label.kind === 'numeral');

export function readCounter(frame: Frame, right: Point): string {
	const reach = frame.cardWidth * 44 / 64;
	return numerals(frame).filter(({ y, x, shift }) => Math.abs(shift) < 0.5 && Math.abs(y - right.y) < reach && x < right.x && x > right.x - reach).sort((a, b) => a.x - b.x).map(({ text }) => text).join('');
}

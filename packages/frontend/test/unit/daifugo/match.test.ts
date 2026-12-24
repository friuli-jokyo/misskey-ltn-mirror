/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { daifugo } from '../../../../backend/src/games/daifugo/daifugo.js';
import { Room } from '../../../../backend/src/games/Room.js';
import { TALL, WIDE, heldFaces, indexPoint, lyingFaces, middle, readCounter, tap } from './helper.js';
import type { Card, DaifugoMatch, StateMessage, View } from 'misskey-games/daifugo/index.js';
import { opponentPlay } from '@/utility/daifugo/opponent.js';
import { laidCards } from '@/utility/daifugo/plays.js';
import { Table } from '@/utility/daifugo/table.js';

const FRAME = 1 / 10;
const measure = (text: string, size: number) => text.length * size / 2;

function createRandom(seed: number): (below: number) => number {
	let state = seed;
	return below => {
		state = Math.imul(state ^ state >>> 15, state | 1) + 0x6d2b79f5 | 0;
		return ((state ^ state >>> 14) >>> 0) % below;
	};
}

function openRoom(size: number, random: (below: number) => number, send: (message: StateMessage) => void) {
	const room = new Room('room', daifugo, 'u0', random, { send: message => { send(message as StateMessage); }, change: () => {} });
	for (let player = 0; player < size; player++) {
		room.admit(`u${player}`, `c${player}`, () => '');
		room.attach(`c${player}`);
		if (player === 0) room.receive('c0', -1, { type: 'settings', size, open: true });
	}
	for (let player = 0; player < size; player++) room.receive(`c${player}`, -1, { type: 'ready', ready: true });
	const { match } = room as unknown as { match: DaifugoMatch };
	return { room, match };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); });
afterEach(() => { vi.useRealTimers(); });

class Client {
	public readonly table: Table;
	public finished = false;
	private mail: { due: number; run: () => void }[] = [];
	private inputs = 0;
	private known: View | null = null;
	private plan: { cards: Card[]; due: number } | null = null;

	constructor(private readonly server: ReturnType<typeof openRoom>, public readonly player: number | null, private readonly random: (below: number) => number, calm: boolean) {
		const { room } = server;
		this.table = new Table({
			size: room.size, player, calm,
			key: player != null ? room.sealingKey(`c${player}`) : null,
			send: message => {
				const index = this.inputs++;
				this.post(() => { room.receive(`c${player}`, index, message); });
				return index;
			},
			onClose: () => { this.finished = true; },
			change: () => {},
			now: () => performance.now(),
		});
		const { width, height } = player === 1 ? TALL : WIDE;
		this.table.resize(width, height);
	}

	private post(run: () => void): void {
		this.mail.push({ due: Math.max(performance.now() + 5 + this.random(60), this.mail.at(-1)?.due ?? 0), run });
	}

	public deliver(message: StateMessage): void {
		const received = structuredClone(message);
		this.post(() => {
			this.table.receive(received, `c${this.player}`);
			this.plan = null;
		});
	}

	public step(): void {
		while (this.mail.length > 0 && this.mail[0].due <= performance.now()) this.mail.shift()!.run();
		const frame = this.table.draw(FRAME, measure, 'close');
		const button = middle(this.table.layout.button);
		if (frame.labels.some(label => label.kind === 'text' && label.text === 'close')) tap(this, button);
		if (this.player == null) return;
		const { type, game } = this.server.match.view();
		const hand = this.server.match.hand(this.player);
		this.known = type === 'playing' ? game as View : null;
		const pending = type === 'exchanging' ? (game as { pending: { winner: number; count: number }[] }).pending.find(({ winner }) => winner === this.player) : null;
		this.plan ??= { due: performance.now() + this.random(300), cards: this.known != null ? opponentPlay(hand, this.player, this.known)?.cards ?? [] : pending != null ? hand.slice(0, pending.count) : [] };
		if (this.plan.cards.length === 0 || performance.now() < this.plan.due) return;
		const held = heldFaces(frame);
		const pulled = (this.table as unknown as { board: { pulled: Set<Card> } }).board.pulled;
		const { cards } = this.plan;
		const missing = held.find(card => cards.includes(card) && !pulled.has(card));
		if (pulled.size === cards.length && (missing == null || this.known?.field.type === 'contested')) tap(this, this.random(2) === 0 ? indexPoint(frame, held.find(card => pulled.has(card))!) : middle(this.table.layout.fieldArea(0)));
		else if (missing == null || pulled.size >= cards.length) tap(this, { x: 4, y: 4 });
		else tap(this, indexPoint(frame, missing));
	}

	public get opening(): boolean {
		return (this.table as unknown as { match: { own: { pending: boolean } } }).match.own.pending;
	}

	public drain(): boolean {
		const due = this.mail.splice(0);
		for (const { run } of due) run();
		return due.length > 0;
	}

	public expectAgreement(): void {
		for (let left = 0; left < 40; left++) this.table.draw(FRAME, measure, 'close');
		const frame = this.table.draw(0, measure, 'close');
		const stage = this.server.match.view();
		const { layout } = this.table;
		if (this.player != null) expect(heldFaces(frame).toSorted((a, b) => a - b)).toEqual(this.server.match.hand(this.player).toSorted((a, b) => a - b));
		for (const player of stage.totals.keys()) {
			expect(readCounter(frame, layout.total(player, 40))).toBe(String(stage.totals[player]));
			if (player !== this.player) expect(readCounter(frame, layout.count(player, 40))).toBe(String(stage.game.hands[player]));
		}
		if (stage.type !== 'playing') return;
		const { field } = stage.game;
		if (field.type === 'contested') expect(lyingFaces(frame).slice(-field.cards.length)).toEqual(laidCards(field));
		else expect(lyingFaces(frame)).toEqual([]);
	}
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test.each([[3, false, 1], [5, true, 2], [8, true, 3]])('%i clients play a whole match against the rules of the server (without animation: %s)', async (size, calm, seed) => {
	const clients: Client[] = [];
	const stages = new Set<string>();
	const server = openRoom(size, createRandom(seed), message => {
		if (clients.length > 0 && message.type === 'snapshot') stages.add(message.stage.type);
		for (const client of clients) client.deliver(message);
	});
	const { room, match } = server;
	for (const [index, player] of [...Array.from({ length: size }, (_, player) => player), null].entries()) clients.push(new Client(server, player, createRandom(100 * seed + index), calm));
	room.sendSnapshot();
	let checks = 0;
	for (let frame = 0; !clients.every(({ finished }) => finished); frame++) {
		if (frame > 10 * 60 * 60) throw new Error(`the match does not end: ${JSON.stringify(match.view())}`);
		vi.advanceTimersByTime(1000 * FRAME);
		for (const client of clients) client.step();
		await flush();
		if (frame % 250 !== 249) continue;
		if (match.readiness !== 'ignored') continue;
		while (clients.filter(client => client.drain() || client.opening).length > 0) await flush();
		if (match.readiness !== 'ignored') continue;
		const returned = new Client(server, checks % size, () => 1, true);
		returned.deliver(room.snapshot() as StateMessage);
		returned.drain();
		while (returned.opening) await flush();
		for (const client of [...clients, returned]) client.expectAgreement();
		checks++;
	}
	expect(checks).toBeGreaterThan(0);
	expect([...stages].sort()).toEqual(['exchanging', 'finished', 'playing', 'ranked']);
	const { totals } = match.view();
	expect(Math.max(...totals)).toBeGreaterThanOrEqual(5 * (size - 1));
});

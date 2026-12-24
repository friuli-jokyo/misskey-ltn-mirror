/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { isSameRound, isWaiting, stageWinners } from 'misskey-games';
import { advance as advanceView, awaitedPlayers, endRound, isDone } from 'misskey-games/nerts/index.js';
import { agrees, correct, load } from './arrangement.js';
import { Deal, isUntouched, undealt } from './deal.js';
import { Ending } from './ending.js';
import { identify, isHovering } from './piece.js';
import { GAUGE_KEYS } from './status.js';
import type { Gauge, Hand, Seat } from 'misskey-games';
import type { Event, MatchStage, Snapshot, StateMessage, View } from 'misskey-games/nerts/index.js';
import type { Board } from './board.js';
import type { Score } from './ending.js';
import type { Hands } from './hands.js';
import type { Pointer } from './pointer.js';
import type { Prediction, Predictions } from './predictions.js';
import { COARSE, approach } from '@/utility/tabletop/motion.js';

type Scene =
	| { type: 'open' }
	| { type: 'dealing'; deal: Deal }
	| { type: 'result'; ending: Ending };
type Arrival = 'continuation' | 'new round' | 'resumed' | 'result';

const changesPiles = ({ type }: Event): boolean => type !== 'stuck' && type !== 'connected';

export class Match {
	public seats: (Seat | null)[];
	public totals: number[];
	public readonly gauges: (Gauge | null)[];
	public stage: MatchStage = { type: 'gathering' };
	private scene: Scene = { type: 'open' };
	private stale = false;

	constructor(
		private readonly board: Board,
		private readonly player: number | null,
		private readonly predictions: Predictions,
		private readonly hands: Hands,
		private readonly pointer: Pointer,
	) {
		this.seats = board.places.map(() => null);
		this.totals = board.places.map(() => 0);
		this.gauges = board.places.map(() => null);
	}

	public get game(): View | null {
		return this.stage.type === 'gathering' ? null : this.stage.game;
	}

	private get winners(): number[] | null {
		return stageWinners(this.stage);
	}

	public get counted(): boolean {
		return this.stage.type === 'tallied' || this.stage.type === 'finished';
	}

	public get ending(): Ending | null {
		return this.scene.type === 'result' ? this.scene.ending : null;
	}

	public get deal(): Deal | null {
		return this.scene.type === 'dealing' ? this.scene.deal : null;
	}

	public get playable(): boolean {
		return this.stage.type === 'playing' && this.deal == null;
	}

	public get movable(): boolean {
		return this.playable || this.game?.ended === true && this.deal == null;
	}

	public get awaiting(): boolean {
		const { stage, player, seats } = this;
		if (isWaiting(stage) || player == null) return false;
		return isDone(stage, player, seats[player]) && awaitedPlayers(seats.map((seat, other) => seat != null ? { ...seat, done: isDone(stage, other, seat) } : null), this.winners != null).length > 0;
	}

	public get moving(): boolean {
		return this.deal != null || this.unacknowledged || this.ending?.isUnfolding(this.counted) === true;
	}

	private get unacknowledged(): boolean {
		return this.ending?.acknowledged === false && this.stage.type === 'tallied' && this.player != null;
	}

	public receive(message: StateMessage, connection: string): void {
		if ('events' in message && message.events.some(changesPiles)) this.cutDeal();
		switch (message.type) {
			case 'snapshot': {
				this.receiveSnapshot(message, message.answered[connection] ?? -1);
				return;
			}
			case 'seats': {
				this.receiveSeats(message.seats);
				return;
			}
			case 'events': {
				this.receiveEvents(message.events, null);
				return;
			}
			case 'answer':
			case 'refusal': {
				this.hands.answer(message.connection, message.input);
				const prediction = message.connection === connection ? this.predictions.take(message.input) : null;
				if (message.type === 'answer') this.receiveEvents(message.events, prediction);
				else if (prediction != null) this.predictions.withdraw(prediction, this.stuck);
				this.hands.putBackAnswered();
				this.reconcile();
				return;
			}
		}
	}

	public receiveGauge(player: number, gauge: Gauge): boolean {
		const known = this.gauges[player];
		this.gauges[player] = gauge;
		return known == null || GAUGE_KEYS.some(key => !Object.is(Math.round(known[key]), Math.round(gauge[key])));
	}

	public receiveHand(connection: string, hand: Hand | null): boolean {
		const player = this.seats.findIndex(seat => seat?.connection === connection);
		if (player < 0 || player === this.player || !this.board.layout.sized) return false;
		if (hand == null) {
			this.hands.lose(player);
			return true;
		}
		if (this.hands.isOutdated(player, connection, hand.time)) return false;
		const measured = this.receiveGauge(player, hand);
		return this.hands.receive(player, connection, hand, this.movable) || measured;
	}

	public release(): void {
		this.pointer.letGo();
		this.hands.loosen();
	}

	public advanceDeal(): void {
		if (this.game != null && this.deal?.advance(this.game)) this.scene = { type: 'open' };
	}

	public advanceLocks(time: number): void {
		const { allLocks, rates } = this.board;
		this.ending?.spread(time);
		for (const lock of allLocks) approach(lock, !this.playable && this.ending?.isLocked(lock) !== false ? 1 : 0, rates.move, time, COARSE);
	}

	public advanceEnding(time: number): void {
		this.ending?.advance(time, this.counted, this.winners);
		if (this.ending?.closed) this.acknowledge();
	}

	public acknowledge(): void {
		const { ending } = this;
		if (ending != null && this.unacknowledged) ending.acknowledged = this.predictions.ask({ type: 'ready', ready: true });
	}

	public catchUp(): void {
		if (this.stale) this.reconcile();
	}

	private get stuck(): boolean {
		return this.player != null && this.game?.players[this.player].stuck === true;
	}

	private cutDeal(): void {
		if (this.game == null || this.deal == null) return;
		this.deal.cut(this.game);
		this.scene = { type: 'open' };
	}

	private load(view: View, fresh: boolean): void {
		this.release();
		load(this.board, view, fresh);
	}

	private classify(stage: Exclude<MatchStage, { type: 'gathering' }>, fresh: boolean): Arrival {
		if (stage.type !== 'playing' && (fresh || this.ending == null)) return 'result';
		if (!fresh || agrees(this.board, stage.game)) return 'continuation';
		return isUntouched(stage.game) && !this.board.calm && this.board.layout.sized ? 'new round' : 'resumed';
	}

	private receiveSnapshot({ stage, seats, answered }: Snapshot, last: number): void {
		const fresh = !isSameRound(stage, this.stage);
		if (stage.type === 'gathering' || stage.type === 'playing' && (fresh || !isUntouched(stage.game))) this.cutDeal();
		this.receiveSeats(seats);
		for (const [from, index] of Object.entries(answered)) this.hands.answer(from, index);
		this.stage = stage;
		if (fresh) this.predictions.clear();
		else this.predictions.withdrawUntil(last, this.stuck);
		this.hands.putBackAnswered();
		if (stage.type === 'gathering') return;
		const { game } = stage;
		const arrival = this.classify(stage, fresh);
		if (fresh || arrival === 'result') {
			this.deal?.end();
			this.scene = { type: 'open' };
			this.totals = game.players.map(player => player.total);
		}
		switch (arrival) {
			case 'continuation': {
				this.ending?.rank(this.winners);
				this.reconcile();
				return;
			}
			case 'result': {
				this.load(game, fresh);
				this.conclude(game, null);
				return;
			}
			case 'new round': {
				this.release();
				if (this.board.pieces().length === 0) load(this.board, undealt(game), true);
				this.scene = { type: 'dealing', deal: new Deal(this.board, game) };
				return;
			}
			case 'resumed': {
				this.load(game, true);
				return;
			}
		}
	}

	private receiveSeats(seats: (Seat | null)[]): void {
		this.seats = seats.map((seat, player) => seat ?? (this.seats[player] != null ? { ...this.seats[player], connection: null, url: null, connected: false, ready: false } : null));
		this.hands.loseAbsent(seats);
	}

	private receiveEvents(events: Event[], prediction: Prediction | null): void {
		const { stage } = this;
		if (stage.type === 'gathering') return;
		const { game } = stage;
		for (const event of events) {
			advanceView(game, event);
			if (event.type === 'ended' && stage.type === 'playing') this.stage = endRound(stage, game.players.map(({ total }) => total));
			this.apply(event, game, 'player' in event && event.player === this.player ? prediction : null);
		}
	}

	private apply(event: Event, game: View, prediction: Prediction | null): void {
		const { board } = this;
		switch (event.type) {
			case 'turned': {
				const place = board.places[event.player];
				const pieces = prediction?.pieces ?? board.turn(place);
				for (const [index, id] of event.cards.entries()) if (place.waste.includes(pieces[index])) identify(pieces[index], id);
				board.settle();
				return;
			}
			case 'recycled': {
				if (prediction == null) board.recycle(board.places[event.player]);
				return;
			}
			case 'moved': {
				const place = board.places[event.player];
				const group = board.pieces().filter(piece => piece.id != null && event.cards.includes(piece.id));
				board.clearStuck();
				this.hands.giveUp(event.player, event.cards);
				if (event.to.type === 'center') board.unclaim(group);
				else board.lower(group);
				const target = event.to.type === 'center' ? board.river[event.to.pile] : place.columns[event.to.column];
				if (prediction == null || group.some(piece => !target.includes(piece))) board.transfer(group, target);
				if (event.from.type === 'nerts') board.reveal(place, event.revealed);
				board.settle(group);
				if (event.to.type === 'center') for (const piece of group) board.land(piece, event.to.pile);
				return;
			}
			case 'stuck': {
				board.places[event.player].stuck = event.declared;
				return;
			}
			case 'connected': {
				board.places[event.player].stuck = false;
				return;
			}
			case 'shuffled': {
				this.release();
				board.clearStuck();
				this.predictions.shuffle();
				return;
			}
			case 'ended': {
				this.hands.loosen();
				board.unclaim();
				this.conclude(game, { by: event.by, players: event.points.map((points, player) => ({ points, paid: 0, owed: game.players[player].nerts })) });
				return;
			}
		}
	}

	private conclude(game: View, score: Score | null): void {
		const ending = new Ending(this.board, this.player, score);
		this.scene = { type: 'result', ending };
		if (agrees(this.board, game)) this.board.settle();
		else this.load(game, false);
		ending.begin(this.winners);
	}

	private reconcile(): void {
		const { stage, board, ending } = this;
		if (stage.type === 'gathering') {
			this.stale = true;
			return;
		}
		this.stale = this.deal != null || this.predictions.waiting || this.pointer.gripping || ending == null && board.pieces().some(isHovering);
		if (this.stale) return;
		if (ending != null) correct(board, stage.game);
		else if (!agrees(board, stage.game)) this.load(stage.game, false);
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { isSameRound, isWaiting, stageWinners } from 'misskey-games';
import { LIMIT, advance as advanceView, isReversed, isTimed, mayPlay } from 'misskey-games/daifugo/index.js';
import { Deal } from './deal.js';
import { OwnHand } from './own-hand.js';
import { laidCards, pickedCards, playableCards, sortedHand, strongestPlay } from './plays.js';
import { finalRanking, roundRanking } from './standings.js';
import type { Seat } from 'misskey-games';
import type { Card, Event, InputMessage, MatchStage, Snapshot, StateMessage, Trade, View } from 'misskey-games/daifugo/index.js';
import type { Board, Setting } from './board.js';
import type { Clock } from './clock.js';
import type { Standings, Ranking } from './standings.js';
import type { Spot } from '@/utility/tabletop/shapes.js';

const isUntouched = (stage: MatchStage): boolean => stage.type === 'exchanging' || stage.type === 'playing' && stage.game.turn === 0;

export class Match {
	public seats: (Seat | null)[];
	public stage: MatchStage = { type: 'gathering' };
	public ranking: Ranking | null = null;
	private readonly own: OwnHand;
	private plays: Card[][] = [];
	public clearing = false;
	public gathered = false;
	private claimed: number | null = null;
	private deal: Deal | null = null;
	private prepared = false;

	constructor(
		private readonly board: Board,
		private readonly clock: Clock,
		private readonly standings: Standings,
		key: string | null,
		private readonly send: (message: InputMessage) => number | null,
		change: () => void,
	) {
		this.seats = Array.from({ length: board.size }, () => null);
		this.own = new OwnHand(key, () => {
			this.refresh();
			change();
		});
	}

	public get view(): View | null {
		return this.stage.type === 'gathering' || this.stage.type === 'exchanging' ? null : this.stage.game;
	}

	public get totals(): number[] | null {
		return this.stage.type === 'gathering' ? null : this.stage.totals;
	}

	public get pending(): Trade[] {
		return this.stage.type === 'exchanging' ? this.stage.game.pending : [];
	}

	public get playable(): boolean {
		return this.board.viewer != null && this.deal == null && this.claimed == null && !this.own.pending && (this.stage.type === 'playing' || this.ownTrade != null);
	}

	private get ownTrade(): Trade | null {
		return this.pending.find(({ winner }) => winner === this.board.viewer) ?? null;
	}

	public get awaiting(): boolean {
		const { stage, seats, pending, board: { viewer } } = this;
		if (viewer == null || isWaiting(stage)) return false;
		if (stage.type === 'exchanging') return this.ownTrade == null && pending.some(({ winner }) => seats[winner]?.away === false);
		return stage.type === 'ranked' && seats[viewer]?.ready === true && seats.some(seat => seat != null && seat.connected && !seat.away && !seat.ready);
	}

	public get moving(): boolean {
		return this.deal != null || this.clearing || this.ranking != null && !this.standings.isComplete(this.ranking) || this.unacknowledged;
	}

	private get unacknowledged(): boolean {
		return !this.prepared && this.stage.type === 'ranked' && this.board.viewer != null;
	}

	public receive(message: StateMessage, connection: string): void {
		switch (message.type) {
			case 'snapshot': {
				this.receiveSnapshot(message, connection);
				return;
			}
			case 'seats': {
				this.seats = message.seats;
				return;
			}
			case 'events': {
				this.receiveEvents(message.events);
				return;
			}
			case 'answer':
			case 'refusal': {
				const settled = message.connection === connection && message.input === this.claimed;
				if (settled && (message.type === 'refusal' || message.events.length > 0)) this.claimed = null;
				if (message.type === 'answer') this.receiveEvents(message.events);
				else if (settled) this.refresh();
				return;
			}
		}
	}

	private receiveSnapshot({ stage, seats, answered, sealed, remaining }: Snapshot, connection: string): void {
		const fresh = !isSameRound(stage, this.stage);
		this.seats = seats;
		this.stage = stage;
		this.clock.start(remaining);
		if (this.claimed != null && this.claimed <= (answered[connection] ?? -1)) this.claimed = null;
		if (stage.type === 'gathering') return;
		this.own.load(sealed[connection]);
		if (fresh) {
			this.board.pulled.clear();
			this.plays = [];
			this.clearing = false;
			this.deal = isUntouched(stage) && !this.board.calm && this.board.layout.sized ? new Deal(this.board) : null;
		}
		this.followField();
		this.rank();
		this.refresh();
	}

	private followField(): void {
		const field = this.view?.field;
		if (field?.type !== 'contested') {
			if (!this.clearing) this.plays = [];
			return;
		}
		const cards = laidCards(field);
		if (this.gathered || this.plays.at(-1)?.join() === cards.join() && !this.clearing) return;
		this.plays = [cards];
		this.clearing = false;
	}

	private rank(): void {
		const { stage } = this;
		const winners = stageWinners(stage);
		if (stage.type === 'finished') {
			this.ranking = finalRanking(stage.totals, winners ?? []);
		} else if (stage.type === 'ranked' && stage.order != null) {
			this.ranking ??= roundRanking(stage.order, stage.totals);
		} else {
			this.ranking = null;
			this.gathered = false;
			this.prepared = false;
		}
	}

	private receiveEvents(events: Event[]): void {
		if (this.stage.type !== 'playing' || events.length === 0) return;
		this.deal = null;
		const { game } = this.stage;
		for (const event of events) this.apply(event, game);
		this.clock.start(isTimed(game) ? LIMIT : null);
		this.refresh();
	}

	private apply(event: Event, game: View): void {
		const contested = game.field.type === 'contested';
		advanceView(game, event);
		if (event.type === 'played') {
			if (this.clearing) this.plays = [];
			this.clearing = false;
			this.plays.push(laidCards(event));
			if (event.player === this.board.viewer) this.own.play(event.cards);
		} else if (event.type === 'dethroned') {
			if (event.player === this.board.viewer) this.own.play(this.own.cards ?? []);
		} else if (event.type !== 'ended') {
			this.clearing ||= contested;
		}
	}

	private readSetting(most = Infinity): Setting {
		const { stage, own, board: { size, viewer, pieces } } = this;
		const blind = pieces.length % size;
		if (stage.type === 'gathering' || this.gathered) return { hands: Array.from({ length: size }, () => []), field: [], blind };
		const reversed = this.view != null && isReversed(this.view);
		return {
			hands: stage.game.hands.map((count, player) => player === viewer && own.cards != null ? sortedHand(own.cards.slice(0, most), reversed) : Array.from({ length: Math.min(count, most) }, () => null)),
			field: this.plays,
			blind,
		};
	}

	public refresh(): void {
		const { board, own } = this;
		if (this.deal != null || own.pending) return;
		for (const card of board.pulled) if (own.cards?.includes(card) !== true) board.pulled.delete(card);
		if (this.claimed == null && this.stuck) board.pulled.clear();
		board.arrange(this.readSetting());
		if (this.claimed == null) board.unclaim();
	}

	public sweep(): void {
		if (!this.clearing) return;
		this.clearing = false;
		this.plays = [];
		this.refresh();
	}

	public advance(time: number): void {
		const { board, standings } = this;
		if (this.deal != null && !this.own.pending && this.deal.advance(most => this.readSetting(most))) {
			this.deal = null;
			this.refresh();
		}
		const settled = !board.moving;
		if (this.ranking != null && !this.gathered && settled) {
			this.gathered = true;
			this.plays = [];
			this.clearing = false;
			this.refresh();
		} else if (this.ranking == null || this.gathered && settled || standings.shown != null) {
			standings.advance(this.ranking, time);
		}
		if (standings.isComplete(this.ranking)) this.acknowledge();
	}

	public acknowledge(): void {
		if (this.unacknowledged) this.prepared = this.send({ type: 'ready', ready: true }) != null;
	}

	private get picked(): Card[] {
		return this.board.own.flatMap(({ id }) => id != null && this.board.pulled.has(id) ? [id] : []);
	}

	private get permitted(): boolean {
		const { view, board: { viewer } } = this;
		return view != null && viewer != null && mayPlay(viewer, view.field);
	}

	private get stuck(): boolean {
		const { stage, own: { cards }, picked } = this;
		if (stage.type !== 'playing' || stage.game.field.type !== 'contested' || !this.permitted || cards == null) return false;
		const playable = playableCards(cards, stage.game);
		return picked.some(card => !playable.has(card));
	}

	private choose(card: Card): Card[] {
		const { board, stage, own: { cards }, picked } = this;
		if (cards == null) return picked;
		if (stage.type === 'playing') return pickedCards(cards, picked, card, this.permitted ? stage.game : { ...stage.game, field: { type: 'open' } });
		const count = this.ownTrade?.count ?? 0;
		return count > 0 ? [...board.pulled, card].slice(-count) : [];
	}

	public grab(card: Card): void {
		if (this.board.pulled.has(card)) return;
		const cards = this.choose(card);
		if (cards.length > 0) this.board.pick(cards);
	}

	public tap(card: Card): void {
		const { board } = this;
		if (!board.pulled.has(card)) {
			this.grab(card);
			return;
		}
		if (this.commit()) return;
		if (this.stage.type !== 'playing') {
			board.pick(this.picked.filter(other => other !== card));
			return;
		}
		if (!this.permitted) {
			board.pick(this.picked.filter(other => other !== card));
			return;
		}
		const cards = this.choose(card);
		board.pick(cards.length > board.pulled.size ? cards : this.picked.filter(other => other !== card));
	}

	public commit(): boolean {
		const { board, stage, picked: cards } = this;
		if (!this.playable || cards.length === 0) return false;
		if (stage.type === 'playing') {
			const play = this.permitted ? strongestPlay(cards, stage.game) : null;
			if (play == null) return false;
			return this.claim({ type: 'play', ...play, onto: stage.game.turn }, play.cards, index => board.layout.played(play.cards.length, index, true));
		}
		const trade = this.ownTrade;
		if (trade == null || cards.length !== trade.count) return false;
		const counts = this.pending.map(({ count }) => count);
		const index = this.pending.indexOf(trade);
		return this.claim({ type: 'give', cards }, cards, card => board.layout.given(counts, index, card));
	}

	private claim(message: InputMessage, cards: Card[], spot: (index: number) => Spot): boolean {
		const input = this.send(message);
		if (input == null) return false;
		this.claimed = input;
		this.board.claim(cards, spot);
		return true;
	}
}

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { cardOwner, cardSuit, fitsCenter } from 'misskey-games/nerts/index.js';
import { listRoom } from '@/games/listing.js';
import { Room } from '@/games/Room.js';
import { nerts } from '@/games/nerts/nerts.js';
import type { RoomChange } from '@/games/Room.js';
import type { InputMessage, StateMessage, View } from 'misskey-games/nerts/index.js';

function openRoom(size: number, random = (below: number) => below - 1) {
	const sent: StateMessage[] = [];
	const changes: RoomChange[] = [];
	const room = new Room('room', nerts, 'u0', random, {
		send: message => { sent.push(message as StateMessage); },
		change: change => { changes.push(change); },
	});
	const enter = (user: string, connection: string) => {
		const player = room.admit(user, connection, () => `https://relay.example/${connection}`);
		room.attach(connection);
		return player;
	};
	const everyone = (input: InputMessage) => {
		for (let player = 0; player < size; player++) room.receive(`c${player}`, 0, input);
	};
	enter('u0', 'c0');
	room.receive('c0', 0, { type: 'settings', size, open: true });
	for (let player = 1; player < size; player++) enter(`u${player}`, `c${player}`);
	return { room, sent, changes, enter, everyone };
}

const ready: InputMessage = { type: 'ready', ready: true };
const stuck: InputMessage = { type: 'stuck', declared: true };

function endRound(everyone: (input: InputMessage) => void) {
	for (let count = 0; count < 3; count++) everyone(stuck);
}

function gameIn(room: Room): View {
	const { stage } = room.snapshot();
	if (!('game' in stage)) throw new Error('no game');
	return stage.game as View;
}

function dealPlayable(): () => number {
	const triples = Array.from({ length: 13 }, (_, index) => [3 * index, 3 * index + 1, 3 * index + 2]).reverse();
	const wanted = [...Array.from({ length: 13 }, (_, index) => 51 - index), ...triples.flat()];
	const deck = Array.from({ length: 52 }, (_, index) => index);
	const picks: number[] = [];
	for (let index = 51; index > 0; index--) {
		const pick = deck.indexOf(wanted[index]);
		picks.push(pick);
		[deck[index], deck[pick]] = [deck[pick], deck[index]];
	}
	let calls = 0;
	return () => picks[calls++ % picks.length];
}

function playOut(room: Room) {
	for (let index = 0; index < 200; index++) {
		const { players, center } = gameIn(room);
		const { nerts, top, waste, columns, stock } = players[0];
		if (nerts === 0 && stock === 0 && waste.length === 0 && columns.every(cards => cards.length === 0)) {
			room.receive('c0', index, { type: 'nerts' });
			return;
		}
		const moves = [top, ...[waste, ...columns].map(cards => cards.at(-1) ?? null)].flatMap(card => {
			if (card == null) return [];
			const pile = 4 * cardOwner(card) + cardSuit(card);
			const onto = center[pile].at(-1) ?? null;
			return fitsCenter(card, onto) ? [{ type: 'center' as const, card, pile, onto }] : [];
		});
		room.receive('c0', index, moves.at(0) ?? { type: 'turn' });
	}
	throw new Error('cards left');
}

describe('Room', () => {
	test('starts when every seat is ready', () => {
		const { room } = openRoom(2);
		room.receive('c0', 0, ready);
		expect(room.snapshot().stage.type).toBe('gathering');
		expect(room.undecided).toBe(false);
		room.receive('c1', 0, ready);
		expect(room.snapshot().stage).toMatchObject({ type: 'playing', round: 1 });
		expect(room.undecided).toBe(true);
	});

	test('starts only with every seat taken, connected and ready', () => {
		const { room, sent, enter } = openRoom(2);
		room.leave('u1');
		room.receive('c0', 1, ready);
		expect(room.snapshot().stage.type).toBe('gathering');
		enter('u1', 'c1');
		room.receive('c1', 1, ready);
		expect(room.snapshot().stage.type).toBe('playing');
		room.leave('u1');
		expect(room.admit('u1', 'c9', () => '')).toBe(1);
		room.receive('c0', 2, ready);
		room.receive('c9', 0, ready);
		expect(room.snapshot().stage.type).toBe('finished');
		expect(sent.at(-1)).toMatchObject({ type: 'seats', seats: [{ ready: true }, { connected: false, ready: true }] });
	});

	test('refuses moves, reports no presence and goes on without nobody before the first match', () => {
		const { room, sent } = openRoom(4);
		sent.length = 0;
		room.receive('c0', 1, { type: 'turn' });
		expect(sent.splice(0)).toEqual([{ type: 'refusal', connection: 'c0', input: 1, player: 0, reason: 'ended' }]);
		room.detach('c1');
		expect(sent.splice(0).map(({ type }) => type)).toEqual(['seats']);
		room.receive('c0', 2, { type: 'proceed' });
		expect(sent.map(({ type }) => type)).toEqual(['answer']);
		expect(room.snapshot().seats.map(seat => seat!.away)).toEqual([false, false, false, false]);
		expect(room.snapshot().stage).toEqual({ type: 'gathering' });
	});

	test('skips nobody after the match and keeps one result when more people leave', () => {
		const { room, everyone } = openRoom(4);
		everyone(ready);
		room.leave('u3');
		const { results } = structuredClone(room.snapshot());
		expect(results).toEqual([{ players: ['u0', 'u1', 'u2', 'u3'].map(user => ({ user, total: 0 })), winners: [0, 1, 2] }]);
		room.receive('c0', 1, { type: 'proceed' });
		expect(room.snapshot().seats).toMatchObject([{ away: false }, { away: false }, { away: false }, null]);
		room.leave('u2');
		expect(room.snapshot()).toMatchObject({ stage: { type: 'finished', winners: [0, 1, 2] }, results });
		expect(room.snapshot().results.length).toBe(1);
	});

	test('tells its matches apart', () => {
		const { room, enter, everyone } = openRoom(2);
		everyone(ready);
		const first = room.matchKey;
		endRound(everyone);
		expect(room.matchKey).toBe(first);
		room.leave('u1');
		enter('u1', 'c1');
		everyone(ready);
		expect(room.undecided).toBe(true);
		expect(room.matchKey).not.toBe(first);
	});

	test('knows whether a connection still belongs to the seat of a user', () => {
		const { room } = openRoom(2);
		expect(room.linkState('u1', 'c1')).toBe('current');
		expect(room.linkState('u1', 'c0')).toBe('superseded');
		expect(room.linkState('stranger', 'c1')).toBe('superseded');
		room.detach('c1');
		expect(room.linkState('u1', 'c1')).toBe('lost');
		room.leave('u1');
		expect(room.linkState('u1', 'c1')).toBe('superseded');
	});

	test('counts once everyone is ready and deals once everyone is ready again', () => {
		const { room, everyone } = openRoom(2);
		everyone(ready);
		endRound(everyone);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'arranging', round: 1, game: { ended: true } } });
		room.receive('c0', 1, ready);
		expect(room.snapshot().stage.type).toBe('arranging');
		room.receive('c1', 1, ready);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'tallied', round: 1 }, seats: [{ ready: false }, { ready: false }] });
		everyone(ready);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'playing', round: 2, game: { ended: false } } });
	});

	test('counts without a player who disconnects while arranging', () => {
		const { room, everyone } = openRoom(4);
		everyone(ready);
		endRound(everyone);
		for (const connection of ['c0', 'c1', 'c2']) room.receive(connection, 1, ready);
		expect(room.snapshot().stage.type).toBe('arranging');
		room.detach('c3');
		expect(room.snapshot().stage.type).toBe('tallied');
	});

	test('asks everyone to be ready again after someone leaves an unfinished match', () => {
		const { room, everyone } = openRoom(4);
		everyone(ready);
		endRound(everyone);
		room.receive('c0', 1, ready);
		room.leave('u2');
		expect(room.snapshot().seats).toMatchObject([{ ready: false }, { ready: false }, null, { ready: false }]);
	});

	test('keeps the result when a nerts call arrives after someone left', () => {
		const { room, sent, everyone } = openRoom(2);
		everyone(ready);
		const play = (input: InputMessage) => {
			room.receive('c0', 1, input);
			return sent.at(-1);
		};
		room.leave('u1');
		expect(play({ type: 'turn' })).toMatchObject({ type: 'refusal', reason: 'ended' });
		expect(play({ type: 'nerts' })).toMatchObject({ type: 'refusal', reason: 'ended' });
		expect(room.snapshot()).toMatchObject({ stage: { type: 'finished', winners: [0], game: { players: [{ waste: [] }, {}] } } });
	});

	test('empties the seat in one step when someone leaves before the match', () => {
		const { room, sent } = openRoom(2);
		sent.length = 0;
		room.leave('u1');
		expect(sent).toMatchObject([{ type: 'seats', seats: [{ user: 'u0' }, null] }]);
	});

	test('keeps the seat of a player who disconnects during the match', () => {
		const { room, everyone, enter } = openRoom(2);
		everyone(ready);
		room.detach('c1');
		expect(room.snapshot().stage.type).toBe('playing');
		expect(room.availableSeat('stranger')).toBeNull();
		expect(room.snapshot()).toMatchObject({ seats: [{}, { connected: false }], stage: { game: { players: [{ connected: true }, { connected: false }] } } });
		expect(listRoom(room.entry, 'stranger')).toMatchObject({ started: true, users: ['u0', 'u1'], joinable: false });
		expect(enter('u1', 'c9')).toBe(1);
		expect(room.snapshot()).toMatchObject({ seats: [{}, { connected: true }], stage: { game: { players: [{ connected: true }, { connected: true }] } }, answered: { c0: 0, c9: -1 } });
		expect(room.snapshot().answered).not.toHaveProperty('c1');
	});

	test('gives the seat of someone who never arrived to the next person', () => {
		const { room, enter } = openRoom(2);
		room.leave('u1');
		expect(room.admit('ghost', 'c8', () => '')).toBe(1);
		expect(enter('guest', 'c9')).toBe(1);
		expect(room.attach('c8')).toBeNull();
		expect(room.users).toEqual(['u0', 'guest']);
	});

	test('is listed with the people present until the match starts and with everyone seated afterwards', () => {
		const { room, enter, everyone } = openRoom(2);
		expect(listRoom(room.entry, 'stranger')).toMatchObject({ game: 'nerts', started: false, users: ['u0', 'u1'], joinable: false });
		room.detach('c1');
		expect(listRoom(room.entry, 'stranger')).toMatchObject({ users: ['u0'], seated: false, joinable: true });
		expect(listRoom(room.entry, 'u1')).toMatchObject({ users: ['u0'], seated: true, joinable: false });
		expect(room.users).toEqual(['u0', 'u1']);
		enter('u1', 'c1');
		everyone(ready);
		expect(listRoom(room.entry, 'stranger')).toMatchObject({ started: true, users: ['u0', 'u1'] });
	});

	test('takes invitations from seated players until the match starts', () => {
		const { room, enter, everyone } = openRoom(2);
		room.detach('c1');
		room.receive('c0', 1, { type: 'settings', open: false });
		room.leave('u1');
		expect(room.invite('stranger', 'friend')).toBe(false);
		expect(listRoom(room.entry, 'friend')).toMatchObject({ invited: false, joinable: false });
		expect(room.invite('u0', 'friend')).toBe(true);
		expect(listRoom(room.entry, 'friend')).toMatchObject({ invited: true, joinable: true });
		expect(listRoom(room.entry, 'stranger')).toMatchObject({ invited: false, joinable: false });
		expect(listRoom(room.entry, 'u0')).toMatchObject({ invited: false, seated: true });
		enter('friend', 'c1');
		everyone(ready);
		expect(room.invite('u0', 'other')).toBe(false);
	});

	test('plays another match in the same room with other people and another size', () => {
		const { room, enter, everyone } = openRoom(4);
		everyone(ready);
		room.leave('u0');
		expect(room.availableSeat('guest')).toBe(0);
		room.leave('u1');
		room.receive('c3', 1, { type: 'settings', size: 6 });
		expect(room.size).toBe(4);
		room.receive('c2', 0, { type: 'settings', size: 2, open: true });
		expect(room.users).toEqual(['u2', 'u3']);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'gathering' }, open: true });
		room.receive('c2', 1, ready);
		room.receive('c3', 2, ready);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'playing', round: 1, game: { players: [{ total: 0 }, { total: 0 }] } } });
		expect(enter('guest', 'c9')).toBeNull();
	});

	test('keeps the result until the next match starts', () => {
		const { room, enter } = openRoom(2);
		room.receive('c0', 1, ready);
		room.receive('c1', 1, ready);
		room.leave('u1');
		enter('guest', 'c9');
		expect(room.snapshot()).toMatchObject({ stage: { type: 'finished', round: 1, winners: [0] } });
		room.receive('c0', 2, ready);
		room.receive('c9', 0, ready);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'playing', round: 1, game: { ended: false } } });
	});

	test('changes settings only while waiting and never below the number of people present', () => {
		const { room, everyone } = openRoom(4);
		room.receive('c0', 1, ready);
		room.receive('c0', 2, { type: 'settings', size: 2, open: false });
		expect(room.snapshot()).toMatchObject({ open: true, seats: [{ ready: true }, {}, {}, {}] });
		room.receive('c0', 3, { type: 'settings', size: 5, open: false });
		expect(room.snapshot()).toMatchObject({ open: true, seats: [{ ready: true }, {}, {}, {}] });
		room.receive('c0', 3, { type: 'settings', size: 4, open: false });
		expect(room.snapshot()).toMatchObject({ open: false, seats: [{ ready: false }, {}, {}, {}] });
		everyone(ready);
		room.receive('c0', 4, { type: 'settings', size: 6, open: true });
		expect(room.snapshot().seats.length).toBe(4);
		expect(room.snapshot().open).toBe(false);
	});

	test('gives everyone a different card color and lets them change it while waiting', () => {
		const { room, enter, everyone } = openRoom(4);
		const designs = () => room.snapshot().seats.map(seat => [seat?.color, seat?.pattern]);
		expect(designs()).toEqual([[0, 0], [1, 0], [2, 0], [3, 0]]);
		room.receive('c0', 1, { type: 'design', color: 1, pattern: 2 });
		expect(designs()[0]).toEqual([0, 0]);
		room.receive('c0', 2, { type: 'design', color: 5, pattern: 2 });
		expect(designs()[0]).toEqual([5, 2]);
		room.leave('u2');
		enter('guest', 'c2');
		expect(designs()).toEqual([[5, 2], [1, 0], [0, 0], [3, 0]]);
		everyone(ready);
		room.receive('c0', 3, { type: 'design', color: 4, pattern: 1 });
		expect(designs()[0]).toEqual([5, 2]);
	});

	test('keeps the results of earlier matches after people and the size change', () => {
		const { room, enter } = openRoom(2);
		room.receive('c0', 1, ready);
		room.receive('c1', 1, ready);
		expect(room.snapshot().results).toEqual([]);
		room.leave('u1');
		const first = { players: [{ user: 'u0', total: 0 }, { user: 'u1', total: 0 }], winners: [0] };
		expect(room.snapshot().results).toEqual([first]);
		enter('guest', 'c9');
		room.receive('c0', 2, ready);
		room.receive('c9', 0, ready);
		room.leave('u0');
		room.receive('c9', 1, { type: 'settings', size: 4, open: false });
		expect(room.snapshot().stage).toEqual({ type: 'gathering' });
		expect(room.snapshot().results).toEqual([first, { players: [{ user: 'u0', total: 0 }, { user: 'guest', total: 0 }], winners: [1] }]);
	});

	test('records a match won by points only after the tally signal', () => {
		const { room, everyone } = openRoom(2, dealPlayable());
		everyone(ready);
		playOut(room);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'arranging', winners: null, game: { ended: true, players: [{ total: 52 }, { total: -20 }] } } });
		everyone(ready);
		everyone(ready);
		playOut(room);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'arranging', round: 2, winners: [0] }, results: [] });
		expect(room.waiting).toBe(false);
		expect(room.undecided).toBe(false);
		everyone(ready);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'finished' }, results: [{ players: [{ user: 'u0', total: 104 }, { user: 'u1', total: -40 }], winners: [0] }] });
		expect(room.waiting).toBe(true);
		everyone(ready);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'playing', round: 1, game: { players: [{ total: 0 }, { total: 0 }] } } });
	});

	test.each(['leave', 'detach'] as const)('counts the last round of a match when the player it waits for goes (%s)', way => {
		const { room, everyone } = openRoom(2, dealPlayable());
		everyone(ready);
		playOut(room);
		everyone(ready);
		everyone(ready);
		playOut(room);
		room.receive('c0', 200, ready);
		expect(room.snapshot().stage.type).toBe('arranging');
		if (way === 'leave') room.leave('u1');
		else room.detach('c1');
		expect(room.snapshot()).toMatchObject({ stage: { type: 'finished', winners: [0] }, results: [{ winners: [0] }] });
	});

	test('takes column moves after a round until the match is over', () => {
		const { room, sent, everyone } = openRoom(2);
		everyone(ready);
		const act = (index: number, input: InputMessage) => {
			room.receive('c0', index, input);
			return sent.at(-1);
		};
		expect(act(1, { type: 'nerts' })).toMatchObject({ type: 'refusal', input: 1, reason: 'illegal' });
		expect(act(2, { type: 'center', card: 13, pile: 0, onto: null })).toMatchObject({ type: 'answer' });
		endRound(everyone);
		expect(act(3, { type: 'turn' })).toMatchObject({ type: 'refusal', reason: 'ended' });
		expect(act(4, { type: 'column', card: 10, column: 3, onto: null })).toMatchObject({ type: 'answer', events: [{ type: 'moved', cards: [10] }] });
		room.leave('u1');
		expect(act(5, { type: 'column', card: 11, column: 0, onto: null })).toMatchObject({ type: 'refusal', reason: 'ended' });
	});

	test('reports when its listing changes and when a player has left', () => {
		const { room, changes, enter } = openRoom(2);
		const take = () => changes.splice(0);
		take();
		room.admit('u1', 'c9', () => '');
		expect(take()).toEqual(['listing']);
		expect(room.invite('stranger', 'friend')).toBe(false);
		expect(take()).toEqual([]);
		expect(room.invite('u0', 'friend')).toBe(true);
		expect(take()).toEqual(['listing']);
		room.leave('u1');
		expect(take()).toEqual(['listing', 'left']);
		room.leave('u0');
		expect(take()).toEqual(['listing', 'left']);
		room.leave('u0');
		expect(take()).toEqual([]);
		enter('u2', 'c2');
		expect(take()).toEqual(['listing']);
	});

	test('reports that a player has left when they are moved to the audience or their seat is removed', () => {
		const { room, changes } = openRoom(4);
		const take = () => changes.splice(0).filter(change => change === 'left');
		take();
		room.receive('c0', 1, { type: 'unseat', user: 'u2', connection: 'c2' });
		expect(take()).toEqual(['left']);
		room.receive('c0', 2, { type: 'settings', size: 6 });
		expect(take()).toEqual([]);
		room.detach('c3');
		room.receive('c0', 3, { type: 'settings', size: 2 });
		expect(room.users).toEqual(['u0', 'u1']);
		expect(take()).toEqual(['left']);
	});

	test('sends the answer before the new state and nothing without a change', () => {
		const { sent, everyone, room } = openRoom(2);
		const take = () => sent.splice(0).map(({ type }) => type);
		take();
		everyone(ready);
		expect(take()).toEqual(['answer', 'seats', 'answer', 'seats', 'snapshot']);
		endRound(everyone);
		expect(take()).toEqual([...Array.from({ length: 6 }, () => 'answer'), 'snapshot']);
		everyone(ready);
		expect(take()).toEqual(['answer', 'seats', 'answer', 'seats', 'snapshot']);
		everyone(ready);
		take();
		room.detach('c1');
		expect(sent).toMatchObject([{ type: 'events', events: [{ type: 'connected', player: 1, connected: false }] }, { type: 'seats', seats: [{}, { connected: false }] }]);
		take();
		room.attach('c1');
		expect(take()).toEqual([]);
		room.admit('u1', 'c9', () => '');
		expect(take()).toEqual([]);
		room.attach('c9');
		expect(take()).toEqual(['events', 'snapshot']);
	});

	test('forgets that a player was ready when they disconnect', () => {
		const { room, enter } = openRoom(4);
		room.receive('c1', 1, ready);
		room.detach('c1');
		enter('u1', 'c9');
		expect(room.snapshot().seats[1]).toMatchObject({ connected: true, ready: false });
	});

	test('shows the device of each player and keeps everyone ready when it changes', () => {
		const { room } = openRoom(2);
		expect(room.snapshot().seats).toMatchObject([{ device: null }, { device: null }]);
		room.receive('c0', 1, ready);
		room.receive('c1', 1, { type: 'device', device: 'smartphone' });
		expect(room.snapshot().seats).toMatchObject([{ device: null, ready: true }, { device: 'smartphone' }]);
		room.receive('c1', 2, { type: 'device', device: 'tablet' });
		room.receive('c0', 2, { type: 'device', device: 'desktop' });
		expect(room.snapshot().seats).toMatchObject([{ device: 'desktop', ready: true }, { device: 'tablet' }]);
		room.receive('c1', 3, ready);
		room.receive('c1', 4, { type: 'device', device: 'desktop' });
		expect(room.snapshot()).toMatchObject({ stage: { type: 'playing', round: 1 }, seats: [{}, { device: 'desktop' }] });
	});

	test('without free participation seats only invited people and those who already had a seat', () => {
		const { room, enter } = openRoom(4);
		room.leave('u3');
		room.receive('c0', 1, { type: 'settings', size: 4, open: false });
		expect(room.availableSeat('u3')).toBeNull();
		expect(enter('stranger', 'c8')).toBeNull();
		room.leave('u2');
		expect(enter('u2', 'c2')).toBe(2);
		room.receive('c1', 1, { type: 'settings', open: true });
		room.leave('u0');
		room.receive('c1', 2, { type: 'settings', open: false });
		expect(room.snapshot().seats.length).toBe(4);
		expect(enter('u0', 'c0')).toBe(0);
		room.invite('u0', 'friend');
		expect(enter('friend', 'c9')).toBe(3);
	});

	test('shows each spectator once and whether they may take a seat', () => {
		const { room, sent } = openRoom(4);
		room.receive('c0', 1, { type: 'settings', size: 4, open: false });
		sent.length = 0;
		const leaves = [room.addSpectator('friend'), room.addSpectator('friend'), room.addSpectator('stranger')];
		room.invite('u0', 'friend');
		const audience = [{ user: 'friend', admitted: true }, { user: 'stranger', admitted: false }];
		expect(sent.at(-1)).toEqual({ type: 'audience', audience });
		leaves[0]();
		expect(room.snapshot().audience).toEqual([audience[1], audience[0]].sort((a, b) => a.user < b.user ? -1 : 1));
		leaves[1]();
		leaves[1]();
		expect(sent.at(-1)).toEqual({ type: 'audience', audience: [audience[1]] });
	});

	test('gives the room to the longest seated person present and back to its creator', () => {
		const { room, enter } = openRoom(4);
		const owner = () => room.snapshot().seats.findIndex(seat => seat?.owner);
		expect(owner()).toBe(0);
		room.detach('c0');
		expect(owner()).toBe(1);
		expect(room.invite('u2', 'friend')).toBe(false);
		expect(room.invite('u1', 'friend')).toBe(true);
		room.leave('u1');
		enter('u1', 'c1');
		expect(owner()).toBe(2);
		enter('u0', 'c9');
		expect(owner()).toBe(room.seatedAs('u0'));
	});

	test.each([2, 4])('goes on without a silent player of %i only when the owner says so', size => {
		const { room, everyone } = openRoom(size);
		const proceed: InputMessage = { type: 'proceed' };
		const present = () => gameIn(room).players.map(({ connected }) => connected);
		const others = Array.from({ length: size }, (_, player) => player < size - 1);
		everyone(ready);
		room.receive('c0', 0, proceed);
		expect(present()).toEqual(others.map(() => true));
		endRound(everyone);
		room.receive('c0', 1, proceed);
		for (let player = 0; player < size - 1; player++) room.receive(`c${player}`, 2, ready);
		room.receive(`c${size - 1}`, 2, proceed);
		expect(room.snapshot().stage.type).toBe('arranging');
		room.receive('c0', 3, proceed);
		expect(room.snapshot().stage.type).toBe('tallied');
		for (let player = 0; player < size - 1; player++) room.receive(`c${player}`, 4, ready);
		expect(room.snapshot().stage).toMatchObject({ type: 'playing', round: 2 });
		expect(present()).toEqual(others);
		room.receive(`c${size - 1}`, 5, { type: 'turn' });
		expect(present()).toEqual(others.map(() => true));
	});

	test('reshuffles without a silent player when the owner is stuck and goes on', () => {
		const { room, everyone } = openRoom(2);
		everyone(ready);
		for (let count = 1; count <= 3; count++) {
			room.receive('c1', count, { type: 'turn' });
			room.receive('c0', 2 * count, stuck);
			expect(gameIn(room)).toMatchObject({ idle: count - 1, ended: false });
			room.receive('c0', 2 * count + 1, { type: 'proceed' });
		}
		expect(gameIn(room)).toMatchObject({ idle: 3, ended: true });
	});

	test('lets only the owner go on', () => {
		const { room, everyone } = openRoom(4);
		everyone(ready);
		endRound(everyone);
		room.receive('c1', 1, ready);
		room.receive('c1', 2, { type: 'proceed' });
		expect(room.snapshot().seats.some(seat => seat!.away)).toBe(false);
	});

	test('takes a skipped player back when they are ready after a round', () => {
		const { room, everyone } = openRoom(4);
		everyone(ready);
		room.receive('c0', 1, stuck);
		room.receive('c0', 2, { type: 'proceed' });
		expect(room.snapshot().seats.map(seat => seat!.away)).toEqual([false, true, true, true]);
		for (let count = 0; count < 2; count++) room.receive('c0', 3 + count, stuck);
		expect(gameIn(room).ended).toBe(true);
		room.receive('c2', 1, ready);
		expect(room.snapshot().seats).toMatchObject([{}, { away: true }, { away: false, ready: true }, { away: true }]);
	});

	test('takes everyone back once the match is over', () => {
		const { room, everyone } = openRoom(4);
		everyone(ready);
		room.receive('c0', 1, stuck);
		room.receive('c0', 2, { type: 'proceed' });
		room.leave('u3');
		expect(room.snapshot().seats).toMatchObject([{ away: false }, { away: false }, { away: false }, null]);
	});

	test('does not wait for a skipped player in the next round either', () => {
		const { room, everyone } = openRoom(2);
		everyone(ready);
		endRound(everyone);
		room.receive('c0', 1, ready);
		room.receive('c0', 2, { type: 'proceed' });
		room.receive('c0', 3, ready);
		room.receive('c0', 4, stuck);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'playing', round: 2, game: { idle: 1 } } });
	});

	test('gives the room to someone else while its owner is skipped', () => {
		const { room, sent, enter, everyone } = openRoom(4);
		everyone(ready);
		const owner = () => room.snapshot().seats.findIndex(seat => seat?.owner);
		room.detach('c0');
		room.receive('c1', 2, stuck);
		room.receive('c1', 3, { type: 'proceed' });
		enter('u0', 'c0');
		expect(room.snapshot().seats).toMatchObject([{ connected: true, away: true }, { away: false }, {}, {}]);
		expect(owner()).toBe(1);
		expect(sent.filter(message => message.type === 'events' && message.events.length === 0)).toEqual([]);
		room.receive('c0', 0, { type: 'turn' });
		expect(owner()).toBe(0);
	});

	test('keeps a skipped player away through late automatic messages and reconnection until they act', () => {
		const { room, everyone, enter } = openRoom(2);
		const away = () => room.snapshot().seats[1]!.away;
		everyone(ready);
		endRound(everyone);
		room.receive('c0', 1, ready);
		room.receive('c0', 2, { type: 'proceed' });
		room.receive('c0', 3, ready);
		expect(room.snapshot()).toMatchObject({ stage: { type: 'playing', round: 2 } });
		room.receive('c1', 4, ready);
		expect(away()).toBe(true);
		enter('u1', 'c8');
		room.receive('c8', 0, { type: 'device', device: 'desktop' });
		expect(away()).toBe(true);
		expect(gameIn(room).players[1].connected).toBe(false);
		room.receive('c8', 1, { type: 'turn' });
		expect(away()).toBe(false);
		expect(gameIn(room).players[1].connected).toBe(true);
	});

	test('waits for a disconnected opponent until the owner goes on', () => {
		const { room, everyone } = openRoom(2);
		everyone(ready);
		room.receive('c0', 1, stuck);
		room.detach('c1');
		expect(gameIn(room)).toMatchObject({ idle: 0, ended: false });
		room.receive('c0', 2, { type: 'proceed' });
		expect(gameIn(room)).toMatchObject({ idle: 1, ended: false });
		room.receive('c0', 3, stuck);
		room.receive('c0', 4, stuck);
		expect(gameIn(room).ended).toBe(true);
		room.receive('c0', 5, ready);
		expect(room.snapshot().stage.type).toBe('tallied');
		room.receive('c0', 6, ready);
		expect(room.snapshot().stage).toMatchObject({ type: 'playing', round: 2 });
	});

	test('does not count a round alone before the owner goes on', () => {
		const { room, everyone } = openRoom(2);
		everyone(ready);
		endRound(everyone);
		room.detach('c1');
		room.receive('c0', 1, ready);
		expect(room.snapshot().stage.type).toBe('arranging');
		room.receive('c0', 2, { type: 'proceed' });
		expect(room.snapshot().stage.type).toBe('tallied');
	});

	test('does not move a player who is still connecting to the audience', () => {
		const { room } = openRoom(4);
		room.admit('u0', 'c8', () => 'https://relay.example/c8');
		room.receive('c1', 1, { type: 'unseat', user: 'u0', connection: 'c8' });
		expect(room.seatedAs('u0')).toBe(0);
	});

	test('lets only the owner move another player to the audience', () => {
		const { room } = openRoom(4);
		room.receive('c1', 1, { type: 'unseat', user: 'u2', connection: 'c2' });
		expect(room.seatedAs('u2')).toBe(2);
		room.receive('c0', 1, { type: 'settings', open: false });
		room.receive('c0', 2, { type: 'unseat', user: 'u2', connection: 'c2' });
		expect(room.users).toEqual(['u0', 'u1', 'u3']);
		expect(room.availableSeat('u2')).toBeNull();
		room.receive('c0', 3, { type: 'settings', size: 6 });
		room.receive('c0', 4, { type: 'unseat', user: 'u0', connection: 'c0' });
		expect(room.seatedAs('u0')).toBe(0);
	});

	test('takes back the invitation of a player moved to the audience, but not during a match', () => {
		const { room, sent, enter, everyone } = openRoom(2);
		room.leave('u1');
		room.receive('c0', 1, { type: 'settings', open: false });
		room.invite('u0', 'friend');
		enter('friend', 'c1');
		room.addSpectator('friend');
		sent.length = 0;
		room.receive('c0', 2, { type: 'unseat', user: 'friend', connection: 'c1' });
		expect(sent.slice(1)).toMatchObject([{ type: 'seats', seats: [{ user: 'u0' }, null] }, { type: 'audience', audience: [{ user: 'friend', admitted: false }] }]);
		expect(room.availableSeat('friend')).toBeNull();
		room.invite('u0', 'friend');
		enter('friend', 'c1');
		everyone(ready);
		room.receive('c0', 3, { type: 'unseat', user: 'friend', connection: 'c1' });
		expect(room.users).toEqual(['u0', 'friend']);
	});

	test('lets the owner empty the seat of someone who disconnected, who may take it again', () => {
		const { room, sent, enter, everyone } = openRoom(2);
		room.receive('c0', 1, { type: 'settings', open: false });
		room.detach('c1');
		room.receive('c0', 2, { type: 'unseat', user: 'u1', connection: 'c1' });
		expect(room.seatedAs('u1')).toBe(1);
		sent.length = 0;
		room.receive('c0', 3, { type: 'unseat', user: 'u1', connection: null });
		expect(sent.slice(1)).toMatchObject([{ type: 'seats', seats: [{ user: 'u0' }, null] }, { type: 'audience' }]);
		expect(room.users).toEqual(['u0']);
		expect(enter('u1', 'c1')).toBe(1);
		room.receive('c0', 4, { type: 'unseat', user: 'u1', connection: null });
		expect(room.seatedAs('u1')).toBe(1);
		everyone(ready);
		room.detach('c1');
		room.receive('c0', 5, { type: 'unseat', user: 'u1', connection: null });
		expect(room.seatedAs('u1')).toBe(1);
	});

	test('shows the seat of a player and nothing else about them', () => {
		const { room } = openRoom(2);
		expect(room.snapshot().seats[1]).toEqual({ user: 'u1', color: 1, pattern: 0, device: null, connection: 'c1', url: 'https://relay.example/c1', connected: true, away: false, ready: false, owner: false });
	});

	test('answers inputs of seated connections only', () => {
		const { room, sent, everyone } = openRoom(2);
		everyone(ready);
		sent.length = 0;
		room.receive('stranger', 0, { type: 'turn' });
		expect(sent).toEqual([]);
		room.receive('c0', 1, { type: 'turn' });
		expect(sent).toMatchObject([{ type: 'answer', connection: 'c0', input: 1, player: 0 }]);
	});
});

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { Sealer } from '@/games/Sealer.js';
import { Seats } from '@/games/Seats.js';

const link = (user: string, connected: boolean) => ({ connection: `c:${user}`, url: `https://relay.example/${user}`, connected, sealer: new Sealer() });

function openSeats(size: number, users: string[]) {
	const seats = new Seats('creator', 2, 6);
	seats.resize(size);
	for (const [player, user] of users.entries()) seats.take(player, user).member.link = link(user, true);
	return seats;
}

describe('Seats', () => {
	test('offers an empty seat, then one without a connection, then one whose connection has not arrived', () => {
		const seats = openSeats(4, ['a', 'b', 'c', 'd']);
		expect(seats.nextSeat).toBeNull();
		seats.withUser('a')!.member.link = link('a', false);
		expect(seats.nextSeat).toBe(0);
		seats.withUser('b')!.member.link = null;
		expect(seats.nextSeat).toBe(1);
		seats.empty(2);
		expect(seats.nextSeat).toBe(2);
	});

	test('gives the color of a replaced member to the next one', () => {
		const seats = openSeats(2, ['a', 'b']);
		expect(seats.take(0, 'c').member.color).toBe(0);
		expect(seats.isColorFree(1, 0)).toBe(false);
		expect(seats.isColorFree(1, 1)).toBe(true);
	});

	test('starts with the given size', () => {
		expect(new Seats('creator', 3, 6).size).toBe(3);
	});

	test('prefers the creator, then the earliest arrival, and anyone who is not away', () => {
		const seats = openSeats(4, ['a', 'b', 'creator']);
		expect(seats.owner).toBe(2);
		seats.withUser('creator')!.member.away = true;
		expect(seats.owner).toBe(0);
		seats.withUser('a')!.member.link = null;
		expect(seats.owner).toBe(1);
		seats.empty(1);
		expect(seats.owner).toBe(2);
		seats.empty(2);
		expect(seats.owner).toBeNull();
	});

	test('keeps connected members when it shrinks', () => {
		const seats = openSeats(4, ['a', 'b', 'c', 'd']);
		seats.withUser('a')!.member.link = null;
		seats.withUser('c')!.member.link = link('c', false);
		seats.resize(2);
		expect(seats.users).toEqual(['d', 'b']);
		expect(seats.connectedUsers).toEqual(['d', 'b']);
	});

	test('shows a member whose connection has not arrived and one without a connection', () => {
		const seats = openSeats(2, ['a', 'b']);
		seats.withUser('a')!.member.link = link('a', false);
		seats.withUser('b')!.member.link = null;
		expect(seats.view).toMatchObject([
			{ user: 'a', connection: 'c:a', url: 'https://relay.example/a', connected: false, owner: false },
			{ user: 'b', connection: null, url: null, connected: false, owner: false },
		]);
		expect(seats.withConnection('c:a')?.player).toBe(0);
		expect(seats.withConnection('c:b')).toBeNull();
	});
});

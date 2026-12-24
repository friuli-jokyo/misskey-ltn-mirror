/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { connectionName, decodeEchoes, decodeHand, decodeMessage, encodeEchoes, encodeHand, encodeJson, isCommand, isIndex, isUndecided, isWaiting, serverName, stageWinners } from 'misskey-games';
import type { Command, GatheringStage, InputFields, StartedStage } from 'misskey-games';

const hex = (payload: Uint8Array) => Array.from(payload, byte => byte.toString(16).padStart(2, '0')).join('');

function embed(payload: Uint8Array): Uint8Array {
	const surrounding = new Uint8Array(payload.byteLength + 8).fill(0xff);
	surrounding.set(payload, 3);
	return surrounding.subarray(3, 3 + payload.byteLength);
}

const hand = { time: 1234.5, inputs: 7, at: { x: 0.5, y: 2 }, card: 51, reach: { x: 0.25, y: 0.75 }, ping: 12, jitter: 1.5, loss: 0 };

describe('hand', () => {
	test('survives a round trip', () => {
		expect(decodeHand(encodeHand(hand))).toEqual(hand);
	});

	test('carries no card without a position', () => {
		expect(decodeHand(encodeHand({ ...hand, at: null }))).toEqual({ ...hand, at: null, card: null });
	});

	test('carries a position without a card', () => {
		expect(decodeHand(encodeHand({ ...hand, card: null }))).toEqual({ ...hand, card: null });
	});

	test('drops the card when its reach is not finite', () => {
		const reach = { x: NaN, y: 0.75 };
		expect(decodeHand(encodeHand({ ...hand, reach }))).toEqual({ ...hand, reach, card: null });
	});

	test('keeps unmeasured gauges as NaN', () => {
		const gauges = { ping: NaN, jitter: NaN, loss: NaN };
		expect(decodeHand(encodeHand({ ...hand, ...gauges }))).toEqual({ ...hand, ...gauges });
		expect(decodeHand(encodeHand({ ...hand, jitter: NaN }))).toEqual({ ...hand, jitter: NaN });
	});

	test('reads negative gauges as unmeasured', () => {
		expect(decodeHand(encodeHand({ ...hand, ping: -1, jitter: -1, loss: -1 }))).toEqual({ ...hand, ping: NaN, jitter: NaN, loss: NaN });
	});

	test('is refused without a finite time', () => {
		expect(decodeHand(encodeHand({ ...hand, time: NaN }))).toBeNull();
		expect(decodeHand(encodeHand({ ...hand, time: Infinity }))).toBeNull();
	});

	test.each([0, 3, 41, 43])('is refused at a length of %i', length => {
		expect(decodeHand(new Uint8Array(length))).toBeNull();
	});

	test('keeps its byte layout', () => {
		expect(hex(encodeHand(hand))).toBe('40934a0000000000' + '00000007' + '0033' + '3f000000' + '40000000' + '3e800000' + '3f400000' + '41400000' + '3fc00000' + '00000000');
	});

	test('is read from the middle of a buffer', () => {
		expect(decodeHand(embed(encodeHand(hand)))).toEqual(hand);
	});
});

describe('echoes', () => {
	const echoes = [{ player: 0, time: 1.5, held: 0.25 }, { player: 5, time: 99, held: 16 }];

	test('survive a round trip', () => {
		expect(decodeEchoes(encodeEchoes(echoes))).toEqual(echoes);
		expect(decodeEchoes(encodeEchoes([]))).toEqual([]);
	});

	test('keep their byte layout', () => {
		expect(hex(encodeEchoes(echoes))).toBe('00' + '3ff8000000000000' + '3e800000' + '05' + '4058c00000000000' + '41800000');
	});

	test('are read from the middle of a buffer', () => {
		expect(decodeEchoes(embed(encodeEchoes(echoes)))).toEqual(echoes);
	});

	test('leave out a truncated last entry', () => {
		expect(decodeEchoes(encodeEchoes(echoes).subarray(0, -1))).toEqual(echoes.slice(0, 1));
	});
});

test('names keep servers and connections apart', () => {
	expect([serverName('id'), connectionName('id')]).toEqual([['games', 'server', 'id'], ['games', 'player', 'id']]);
});

test.each<[GatheringStage | StartedStage, boolean, boolean, number[] | null]>([
	[{ type: 'gathering' }, true, false, null],
	[{ type: 'playing', round: 1, game: null }, false, true, null],
	[{ type: 'arranging', round: 1, game: null, winners: null }, false, true, null],
	[{ type: 'arranging', round: 1, game: null, winners: [0] }, false, false, [0]],
	[{ type: 'tallied', round: 1, game: null }, false, true, null],
	[{ type: 'finished', round: 1, game: null, winners: [0] }, true, false, [0]],
])('at %o waiting for a match is %s, being undecided is %s and the winners are %o', (stage, waiting, undecided, winners) => {
	expect(isWaiting(stage)).toBe(waiting);
	expect(isUndecided(stage)).toBe(undecided);
	expect(stageWinners(stage)).toEqual(winners);
});

const COMMANDS: { [Type in Command['type']]: Extract<Command, { type: Type }>[] } = {
	ready: [{ type: 'ready', ready: true }, { type: 'ready', ready: false }],
	settings: [{ type: 'settings' }, { type: 'settings', size: 4 }, { type: 'settings', open: false }, { type: 'settings', size: 6, open: true }],
	device: [{ type: 'device', device: 'smartphone' }, { type: 'device', device: 'tablet' }, { type: 'device', device: 'desktop' }],
	design: [{ type: 'design', color: 0, pattern: 0 }, { type: 'design', color: 1, pattern: 0 }],
	proceed: [{ type: 'proceed' }],
	unseat: [{ type: 'unseat', user: 'user', connection: 'connection' }, { type: 'unseat', user: 'user', connection: null }],
};

test('commands to the room are told apart from moves', () => {
	for (const command of Object.values(COMMANDS).flat()) expect(isCommand(command)).toBe(true);
	expect(isCommand({ type: 'play' })).toBe(false);
});

describe('decodeMessage', () => {
	const rules = {
		designs: { colors: 2, patterns: 1 },
		decodeInput: ({ type, card }: InputFields) => type === 'play' && isIndex(card) ? { type, card } : null,
	};
	const decode = (value: unknown) => decodeMessage(new TextEncoder().encode(JSON.stringify(value)), rules);

	test.each(Object.values(COMMANDS).flat().map(command => [JSON.stringify(command), command] as const))('accepts %s', (_, command) => {
		expect(decodeMessage(encodeJson(command), rules)).toEqual(command);
	});

	test.each(Object.values(COMMANDS).map(([command]) => [command.type, command] as const))('keeps known fields only in %s', (_, command) => {
		expect(decode({ ...command, extra: true })).toEqual(command);
	});

	test.each(['{', 'null', '[]', '1', '{"type":"unknown"}', '{"type":"ready","ready":"true"}', '{"type":"settings","size":"4"}', '{"type":"settings","open":1}', '{"type":"design","color":0}', '{"type":"device"}', '{"type":"device","device":"toString"}', '{"type":"unseat"}', '{"type":"unseat","user":"user"}', '{"type":"unseat","connection":null}'])('refuses %s', source => {
		expect(decodeMessage(new TextEncoder().encode(source), rules)).toBeNull();
	});

	test('reads the moves of the given game next to the commands of the room', () => {
		expect(decode({ type: 'play', card: 3, extra: true })).toEqual({ type: 'play', card: 3 });
		expect(decode({ type: 'play', card: -1 })).toBeNull();
		expect(decode({ type: 'ready', ready: true, extra: true })).toEqual({ type: 'ready', ready: true });
	});

	test('takes designs within the counts of the given game', () => {
		expect(decode({ type: 'design', color: 1, pattern: 0 })).toEqual({ type: 'design', color: 1, pattern: 0 });
		expect(decode({ type: 'design', color: 2, pattern: 0 })).toBeNull();
		expect(decode({ type: 'design', color: 0, pattern: 1 })).toBeNull();
	});
});

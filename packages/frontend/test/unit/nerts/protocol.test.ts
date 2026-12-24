/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { decodeMessage, encodeJson, isCommand } from 'misskey-games';
import { DESIGNS, decodeMove, endRound, tallyRound } from 'misskey-games/nerts/index.js';
import type { Input, InputMessage } from 'misskey-games/nerts/index.js';

const INPUTS: { [Type in Input['type'] | 'design']: Extract<InputMessage, { type: Type }>[] } = {
	turn: [{ type: 'turn' }],
	center: [{ type: 'center', card: 0, pile: 0, onto: null }, { type: 'center', card: 311, pile: 23, onto: 310 }],
	column: [{ type: 'column', card: 3, column: 1, onto: null }, { type: 'column', card: 3, column: 0, onto: 0 }],
	stuck: [{ type: 'stuck', declared: true }, { type: 'stuck', declared: false }],
	nerts: [{ type: 'nerts' }],
	design: [{ type: 'design', color: 0, pattern: 0 }, { type: 'design', color: 5, pattern: 3 }],
};

test('a round ends with the winners its totals decide and is then tallied', () => {
	expect(endRound({ type: 'playing', round: 2, game: null }, [100, 10])).toEqual({ type: 'arranging', round: 2, game: null, winners: [0] });
	const stage = endRound({ type: 'playing', round: 2, game: null }, [99, 10]);
	expect(stage).toEqual({ type: 'arranging', round: 2, game: null, winners: null });
	expect(tallyRound(stage)).toEqual({ type: 'tallied', round: 2, game: null });
});

test('no move is a command to the room', () => {
	for (const input of Object.values(INPUTS).flat()) expect(isCommand(input)).toBe(input.type === 'design');
});

const decode = (payload: Uint8Array) => decodeMessage(payload, { designs: DESIGNS, decodeInput: decodeMove });

describe('the moves and designs', () => {
	test.each(Object.values(INPUTS).flat().map(input => [JSON.stringify(input), input] as const))('accepts %s', (_, input) => {
		expect(decode(encodeJson(input))).toEqual(input);
	});

	test.each(Object.values(INPUTS).map(([input]) => [input.type, input] as const))('keeps known fields only in %s', (_, input) => {
		expect(decode(new TextEncoder().encode(JSON.stringify({ ...input, extra: true })))).toEqual(input);
	});

	test.each(['{"type":"center","card":-1,"pile":0,"onto":null}', '{"type":"column","card":1.5,"column":0,"onto":null}', '{"type":"stuck"}', '{"type":"unknown"}', '{"type":"design","color":6,"pattern":0}', '{"type":"design","color":0,"pattern":4}', '{"type":"center","card":1,"pile":0}', '{"type":"center","card":1,"pile":-1,"onto":null}', '{"type":"column","card":1,"column":0,"onto":"0"}', '{"type":"stuck","declared":1}'])('refuses %s', source => {
		expect(decode(new TextEncoder().encode(source))).toBeNull();
	});
});

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { errors, readResponse } from '@/server/api/endpoints/games/api.js';
import type { ControlResponse } from '@/games/control.js';

describe('readResponse', () => {
	test('returns an answer that is not a refusal', () => {
		for (const response of [{ type: 'done' }, { type: 'created', room: 'room' }, { type: 'rooms', rooms: [] }] satisfies ControlResponse[]) expect(readResponse(response)).toBe(response);
	});

	test.each<[ControlResponse | null, { code: string; id: string }, unknown]>([
		[null, errors.unavailable, undefined],
		[{ type: 'superseded' }, errors.unavailable, undefined],
		[{ type: 'unreachable' }, errors.unavailable, { retriable: true }],
		[{ type: 'noSuchRoom' }, errors.noSuchRoom, undefined],
		[{ type: 'matchStarted' }, errors.matchStarted, undefined],
		[{ type: 'seatedElsewhere', room: 'room' }, errors.seatedElsewhere, { room: 'room' }],
	])('throws the error of the refusal %o', (response, { code, id }, info) => {
		expect(() => readResponse(response)).toThrow(expect.objectContaining({ code, id, info }));
	});
});

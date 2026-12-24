/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { Game, shuffledDeals } from 'misskey-games/nerts/index.js';
import { MatchRecorder } from '@/games/MatchRecorder.js';
import type { MatchStage, Snapshot } from 'misskey-games/nerts/index.js';

const game = new Game(shuffledDeals([0, 0], below => below - 1)).view();
const snapshot = (stage: MatchStage): Snapshot => ({ type: 'snapshot', stage, seats: [null, null], answered: {}, sealed: {}, remaining: null, open: false, audience: [], results: [] });

function openRecorder() {
	const directory = mkdtempSync(join(tmpdir(), 'games-'));
	onTestFinished(() => { rmSync(directory, { recursive: true }); });
	const onError = vi.fn();
	const files = () => readdirSync(directory);
	const records = () => files().map(name => gunzipSync(readFileSync(join(directory, name))).toString().trimEnd().split('\n').map(line => (JSON.parse(line) as { type: string }).type));
	return { recorder: new MatchRecorder('nerts', { directory, onError }), files, records, onError };
}

describe('MatchRecorder', () => {
	test('records from the first deal to the winners and starts again with the next match', async () => {
		const { recorder, records, onError } = openRecorder();
		recorder.state(snapshot({ type: 'gathering' }));
		recorder.input(0, 0, { type: 'turn' });
		for (let match = 0; match < 2; match++) {
			recorder.state(snapshot({ type: 'playing', round: 1, game }));
			recorder.state(snapshot({ type: 'playing', round: 1, game }));
			recorder.input(0, 1, { type: 'turn' });
			recorder.state(snapshot({ type: 'arranging', round: 1, game, winners: [0] }));
			recorder.state(snapshot({ type: 'finished', round: 1, game, winners: [0] }));
			recorder.input(0, 2, { type: 'turn' });
		}
		await vi.waitFor(() => { expect(records()).toEqual([1, 2].map(() => ['match', 'round', 'input', 'ended'])); });
		expect(onError).not.toHaveBeenCalled();
	});

	test('finishes the record when it closes and starts no other', async () => {
		const { recorder, files, records } = openRecorder();
		recorder.state(snapshot({ type: 'playing', round: 1, game }));
		await recorder.close();
		recorder.state(snapshot({ type: 'playing', round: 1, game }));
		recorder.state(snapshot({ type: 'finished', round: 1, game, winners: [0] }));
		recorder.state(snapshot({ type: 'playing', round: 1, game }));
		await new Promise(resolve => { setTimeout(resolve, 50); });
		expect(files().length).toBe(1);
		expect(records()).toEqual([['match', 'round']]);
	});
});

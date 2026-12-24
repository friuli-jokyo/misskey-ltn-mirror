/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { describe, expect, test, vi } from 'vitest';
import { CloudflareRelays } from '@/games/CloudflareRelays.js';
import { selectRelayProvider } from '@/games/RelayProvider.js';
import { SelfHostedRelays } from '@/games/SelfHostedRelays.js';

function answerFetch(answers: { status?: number; success?: boolean; result?: unknown }[]) {
	const requests: { method: string; url: string; authorization: string | null; body: unknown }[] = [];
	vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
		const request = new Request(input, init);
		const body = await request.text();
		requests.push({ method: request.method, url: request.url, authorization: request.headers.get('authorization'), body: body !== '' ? JSON.parse(body) : null });
		const { status = 200, success = true, result = null } = answers.shift()!;
		return Response.json({ success, result }, { status });
	});
	return requests;
}

const API = 'https://api.cloudflare.com/client/v4/accounts/account/moq/relays';
const RELAY = 'https://draft-18.cloudflare.mediaoverquic.com';
const reading = { operations: ['subscribe'], secret: 'reading' };
const writing = { operations: ['publish', 'subscribe'], secret: 'writing' };
const openCloudflare = () => new CloudflareRelays({ account: 'account', token: 'token' }, 'misskey-games example');

describe('CloudflareRelays', () => {
	test('creates a relay with one url for reading and one for writing, and deletes it', async () => {
		const requests = answerFetch([{ result: { uid: 'one', issuers: [{}, { cloudflare_tokens: [writing] }, { cloudflare_tokens: [reading] }] } }, {}]);
		const relay = await openCloudflare().open();
		expect(relay.readUrl()).toBe(`${RELAY}/reading`);
		expect(relay.writeUrl()).toBe(`${RELAY}/writing`);
		expect(relay.lifetime).toBeNull();
		await relay.close();
		expect(requests).toEqual([
			{ method: 'POST', url: API, authorization: 'Bearer token', body: { name: 'misskey-games example' } },
			{ method: 'DELETE', url: `${API}/one`, authorization: 'Bearer token', body: null },
		]);
	});

	test.each([
		['no tokens', undefined],
		['no token for writing', [{ cloudflare_tokens: [reading] }]],
		['no token for reading', [{ cloudflare_tokens: [writing] }]],
	])('deletes a relay that comes with %s', async (_, issuers) => {
		const requests = answerFetch([{ result: { uid: 'one', issuers } }, {}]);
		await expect(openCloudflare().open()).rejects.toThrow('cloudflare tokens');
		expect(requests.map(({ method, url }) => [method, url])).toEqual([['POST', API], ['DELETE', `${API}/one`]]);
	});

	test.each([{ status: 500 }, { success: false }])('fails to open when the answer is %o', async answer => {
		answerFetch([answer]);
		await expect(openCloudflare().open()).rejects.toThrow(`cloudflare POST ${answer.status ?? 200}`);
	});

	test('sweeps only the relays with its own name and goes on after a failure', async () => {
		const name = 'misskey-games example';
		const requests = answerFetch([{ result: [{ uid: 'one', name }, { uid: 'two', name: 'misskey-games other' }, { uid: 'three' }, { uid: 'four', name }] }, { status: 500 }, {}]);
		const onError = vi.fn();
		await openCloudflare().prepare(onError);
		expect(requests.map(({ method, url }) => [method, url])).toEqual([['GET', API], ['DELETE', `${API}/one`], ['DELETE', `${API}/four`]]);
		expect(onError.mock.calls).toEqual([[new Error('cloudflare DELETE 500')]]);
	});

	test('reports a sweep that cannot list the relays', async () => {
		const requests = answerFetch([{ status: 403 }]);
		const onError = vi.fn();
		await openCloudflare().prepare(onError);
		expect(requests.length).toBe(1);
		expect(onError.mock.calls).toEqual([[new Error('cloudflare GET 403')]]);
	});

	test('reaches a relay at its public url', () => {
		expect(openCloudflare().reach(`${RELAY}/reading`)).toBe(`${RELAY}/reading`);
	});
});

describe('SelfHostedRelays', () => {
	const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
	const key = privateKey.export({ format: 'jwk' });

	function readToken(url: string) {
		const [header, payload, signature] = new URL(url).searchParams.get('jwt')!.split('.');
		const read = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString()) as Record<string, unknown>;
		const valid = verify('sha256', Buffer.from(`${header}.${payload}`), { key: createPublicKey(privateKey), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
		return { header: read(header), payload: read(payload), valid };
	}

	test('signs separate rights for reading and writing one path for twelve hours', async () => {
		vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_900);
		const relay = await new SelfHostedRelays({ url: 'https://relay.example/moq', key: { ...key, kid: 'first' } }).open('games/player/one');
		const header = { alg: 'ES256', typ: 'JWT', kid: 'first' };
		const times = { iat: 1_700_000_000, exp: 1_700_043_200 };
		expect(relay.readUrl()).toMatch(/^https:\/\/relay\.example\/moq\?jwt=/);
		expect(readToken(relay.readUrl())).toEqual({ header, payload: { root: '', publish: [], subscribe: ['games/player/one'], ...times }, valid: true });
		expect(readToken(relay.writeUrl())).toEqual({ header, payload: { root: '', publish: ['games/player/one'], subscribe: [], ...times }, valid: true });
		expect(relay.lifetime).toBe(times.exp - times.iat);
		await relay.close();
	});

	test('leaves out the key id when the key has none', async () => {
		const relay = await new SelfHostedRelays({ url: 'https://relay.example/', key }).open('path');
		expect(readToken(relay.readUrl()).header).toEqual({ alg: 'ES256', typ: 'JWT' });
	});

	test('reaches a relay through the internal url with the same token', () => {
		const url = 'https://relay.example/moq?jwt=token';
		expect(new SelfHostedRelays({ url: 'https://relay.example/moq', key }).reach(url)).toBe(url);
		expect(new SelfHostedRelays({ url: 'https://relay.example/moq', internalUrl: 'https://localhost:4443/inner', key }).reach(url)).toBe('https://localhost:4443/inner?jwt=token');
	});
});

describe('selectRelayProvider', () => {
	test('uses the relays of the configuration', async () => {
		const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
		const own = selectRelayProvider({ socket: 'socket', relay: { url: 'https://relay.example/moq', key: privateKey.export({ format: 'jwk' }) } }, 'example');
		expect(own).toBeInstanceOf(SelfHostedRelays);
		expect((await own.open('path')).readUrl()).toMatch(/^https:\/\/relay\.example\/moq\?jwt=/);
		const requests = answerFetch([{ result: { uid: 'one', issuers: [{ cloudflare_tokens: [reading, writing] }] } }]);
		const cloudflare = selectRelayProvider({ socket: 'socket', relay: { cloudflare: { account: 'account', token: 'token' } } }, 'example');
		expect(cloudflare).toBeInstanceOf(CloudflareRelays);
		await cloudflare.open('path');
		expect(requests).toEqual([{ method: 'POST', url: API, authorization: 'Bearer token', body: { name: 'misskey-games example' } }]);
	});
});

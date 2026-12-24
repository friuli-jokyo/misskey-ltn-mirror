/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import { defineComponent, h } from 'vue';
import type { ListedRoom } from '@/utility/games/room-listing.js';
import XIndex from '@/pages/nerts/index.vue';
import { components } from '@/components/index.js';
import { directives } from '@/directives/index.js';
import { i18n } from '@/i18n.js';

const mocks = vi.hoisted(() => ({ policies: { canCreateGameRoom: true, canPlayGames: true }, api: vi.fn(async (_: string, __: object): Promise<unknown> => ({})), alert: vi.fn(async () => {}), confirm: vi.fn(), push: vi.fn(), dispose: vi.fn(), changed: [] as ((rooms: ListedRoom[]) => void)[] }));

vi.mock('@/page.js', () => ({ definePage: () => {} }));
vi.mock('@/router.js', async load => ({ ...await load<object>(), useRouter: () => ({ pushByPath: mocks.push }) }));
vi.mock('@/stream.js', () => ({ useStream: () => ({ useChannel: () => ({ on: (_: string, listener: (rooms: ListedRoom[]) => void) => mocks.changed.push(listener), dispose: mocks.dispose }) }) }));
vi.mock('@/os.js', () => ({ alert: mocks.alert, confirm: mocks.confirm }));
vi.mock('@/i.js', async load => ({ ...await load<object>(), $i: { id: 'u0', policies: mocks.policies } }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: mocks.api }));

const listed = (id: string, state: Partial<ListedRoom> = {}, count = 1): ListedRoom => ({
	id, game: 'nerts', size: 4, started: false, seated: false, invited: false, joinable: false,
	users: Array.from({ length: count }, (_, index) => ({ id: `${id}-${index}` })) as ListedRoom['users'],
	...state,
});

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
let answers: Record<string, (request: { leaveOther?: boolean }) => unknown>;

async function show(rooms: ListedRoom[]) {
	const { container, unmount } = render(XIndex, {
		global: {
			components: {
				...components,
				PageWithHeader: defineComponent((_, { slots }) => () => slots.default?.()),
				MkAvatar: defineComponent({ props: ['user'], setup: ({ user }) => () => h('img', { alt: user.id }) }),
				MkA: defineComponent({ props: ['to'], setup: (props, { slots }) => () => h('a', { href: props.to }, slots.default?.()) }),
			},
			directives,
			stubs: { MkFolder: defineComponent((_, { slots }) => () => h('section', [h('h1', slots.label?.()), slots.default?.()])) },
		},
	});
	for (const listener of mocks.changed) listener(rooms);
	await settle();
	const groups = () => [...container.querySelectorAll('section')].map(group => [group.querySelector('h1')!.textContent, ...[...group.querySelectorAll('a')].map(room => [
		room.getAttribute('href'), room.querySelectorAll('img').length, room.querySelectorAll('[class*="_vacancy_"]').length, room.textContent.trim(),
	])]);
	const create = () => [...container.querySelectorAll('button')].find(({ textContent }) => textContent.trim() === i18n.ts.create)!;
	return { groups, create, unmount };
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.changed = [];
	answers = { 'i/registry/get-all': () => ({}) };
	mocks.api.mockImplementation(async (endpoint: string, request: object) => answers[endpoint](request));
});

afterEach(cleanup);

describe('the list of rooms', () => {
	test('sorts every room into one group', async () => {
		const { groups } = await show([
			listed('open', { joinable: true }),
			listed('closed'),
			listed('running', { started: true }, 4),
			listed('own', { seated: true }, 2),
			listed('own-running', { seated: true, started: true, invited: true }, 3),
			listed('invited', { invited: true, joinable: true }, 3),
			listed('invited-full', { invited: true }, 4),
			listed('invited-running', { invited: true, started: true }, 4),
			listed('invited-own', { invited: true, seated: true }, 4),
		]);
		const vacancies = (n: number) => i18n.tsx._games.vacancies({ n });
		const { spectate } = i18n.ts._games;
		const { playing: running } = i18n.ts._reversi;
		expect(groups()).toEqual([
			[i18n.ts.invitations, ['/nerts/r/invited', 3, 1, vacancies(1)], ['/nerts/r/invited-full', 4, 0, spectate]],
			[i18n.ts._reversi.myGames, ['/nerts/r/own', 2, 2, vacancies(2)], ['/nerts/r/own-running', 3, 0, running], ['/nerts/r/invited-own', 4, 0, vacancies(0)]],
			[i18n.ts._games.waitingRooms, ['/nerts/r/open', 1, 3, vacancies(3)]],
			[i18n.ts._reversi.allGames, ['/nerts/r/closed', 1, 3, spectate], ['/nerts/r/running', 4, 0, running], ['/nerts/r/invited-running', 4, 0, running]],
		]);
	});

	test('leaves out the rooms of other games', async () => {
		const { groups } = await show([listed('one', { joinable: true }), listed('two', { joinable: true, game: 'other' as never })]);
		expect(groups()).toEqual([[i18n.ts._games.waitingRooms, ['/nerts/r/one', 1, 3, i18n.tsx._games.vacancies({ n: 3 })]]]);
	});

	test('follows changes until the page is left', async () => {
		const { groups, unmount } = await show([listed('one', { joinable: true })]);
		mocks.changed[0]([]);
		await settle();
		expect(groups()).toEqual([]);
		unmount();
		expect(mocks.dispose).toHaveBeenCalledOnce();
	});

	test.each(['canCreateGameRoom', 'canPlayGames'] as const)('hides the button to create a room without %s', async policy => {
		mocks.policies[policy] = false;
		onTestFinished(() => { mocks.policies[policy] = true; });
		expect((await show([])).create()).toBeUndefined();
	});

	test('opens a room that was created and reports a failure', async () => {
		const { create } = await show([]);
		answers['games/create'] = () => ({ room: 'new' });
		create().click();
		await settle();
		expect(mocks.api).toHaveBeenLastCalledWith('games/create', { game: 'nerts', leaveOther: false });
		expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/nerts/r/new');
		answers['games/create'] = () => { throw new TypeError(); };
		create().click();
		await settle();
		expect(mocks.alert).toHaveBeenCalledExactlyOnceWith({ type: 'error', text: i18n.ts._games.cannotConnect });
		expect(mocks.push).toHaveBeenCalledOnce();
	});

	test('opens a room that was created after the page was closed', async () => {
		const { create, unmount } = await show([]);
		const created = Promise.withResolvers<{ room: string }>();
		answers['games/create'] = () => created.promise;
		create().click();
		await settle();
		unmount();
		created.resolve({ room: 'new' });
		await settle();
		expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/nerts/r/new');
	});
});

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import { defineComponent, h, ref } from 'vue';
import { seat } from './helper.js';
import type { Command, MatchResult, Seat, Spectator } from 'misskey-games';
import type { SeatAccess } from '@/utility/games/room-session.js';
import XRoom from '@/pages/nerts/room.vue';
import { components } from '@/components/index.js';
import { directives } from '@/directives/index.js';
import { i18n } from '@/i18n.js';

const mocks = vi.hoisted(() => ({ session: {}, selectUser: vi.fn() }));

vi.mock('@/page.js', () => ({ definePage: () => {} }));
vi.mock('@/router.js', async load => ({ ...await load<object>(), useRouter: () => ({ pushByPath: () => {} }) }));
vi.mock('@/os.js', async load => ({ ...await load<object>(), selectUser: mocks.selectUser, success: async () => {} }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: async () => {} }));
vi.mock('@/utility/games/room-session.js', () => ({ RoomSession: class {
	constructor() {
		return mocks.session;
	}
} }));
vi.mock('@/pages/nerts/practice.js', () => ({ openPractice: () => {} }));
vi.mock('@/pages/nerts/table-canvas.vue', () => ({ default: { render: () => null } }));
vi.mock('@/utility/haptic.js', () => ({ haptic: () => {} }));
vi.mock('@/components/MkFolder.vue', async () => {
	const { defineComponent: define, h: create } = await import('vue');
	return { default: define((_, { slots }) => () => create('section', [slots.label?.(), slots.default?.()])) };
});

const names = ['u0', 'u1', 'u2', 'u3'];
const users = new Map(names.map(id => [id, { id }]));

const stubs = {
	...components,
	PageWithHeader: defineComponent((_, { slots }) => () => slots.default?.()),
	MkAvatar: defineComponent({ props: ['user'], setup: ({ user }) => () => h('img', { alt: user.id }) }),
	MkUserName: defineComponent({ props: ['user'], setup: ({ user }) => () => h('b', user.id) }),
};

type State = { seats: (Seat | null)[]; open?: boolean; audience?: Spectator[]; results?: MatchResult[]; own?: Seat | null; seatAccess?: SeatAccess; known?: string[] };

function show({ seats, open = false, audience = [], results = [], own = null, seatAccess = 'unknown', known = names }: State) {
	const commands: Command[] = [];
	const events: string[] = [];
	mocks.selectUser.mockImplementation(async () => {
		events.push('invite');
		return { id: 'u9' };
	});
	mocks.session = {
		status: ref({ type: 'connected' }), room: ref({ seats, open, audience, results }), own: ref(own), seatAccess: ref(seatAccess),
		users: ref(new Map([...users].filter(([id]) => known.includes(id)))),
		awaiting: ref(false), surrenderable: ref(false), table: { visible: ref(false) },
		resume: () => {}, suspend: () => {}, focus: () => {}, sendDevice: () => {},
		execute: (command: Command) => { commands.push(command); },
		leave: async () => {
			events.push('leave');
			return false;
		},
		spectate: async () => { events.push('spectate'); },
		takeSeat: () => { events.push('join'); },
	};
	const { container } = render(XRoom, {
		props: { roomId: 'room' },
		global: { components: stubs, directives },
	});
	const all = <E extends Element = HTMLElement>(selector: string) => [...container.querySelectorAll<E>(selector)];
	const button = (label: string) => all<HTMLButtonElement>('button').find(({ textContent }) => textContent.trim() === label);
	const texts = () => container.textContent;
	return { container, all, button, texts, commands, events };
}

const row = (view: ReturnType<typeof show>, index: number) => view.all('[class*="_seat_"]')[index];

afterEach(cleanup);

describe('the seats', () => {
	test('show who sits there, what they won and who is missing', () => {
		const view = show({
			seats: [seat(0, { ready: true }), seat(1, { connected: false }), null, seat(3)],
			results: [{ players: [{ user: 'u1', total: 100 }, { user: 'u0', total: 80 }], winners: [0] }, { players: [{ user: 'u1', total: 100 }, { user: 'u0', total: 100 }], winners: [0, 1] }],
			known: ['u0', 'u1'],
		});
		const names = [0, 1, 2, 3].map(index => row(view, index).querySelector('b')?.textContent);
		expect(names).toEqual(['u0', 'u1', undefined, undefined]);
		expect([0, 1, 3].map(index => row(view, index).querySelector('[class*="_wins_"]')!.textContent.trim())).toEqual(['1', '2', '0']);
		expect([0, 1].map(index => row(view, index).querySelectorAll('[class*="_disconnected_"]').length)).toEqual([0, 2]);
		expect([0, 1, 2, 3].map(index => row(view, index).querySelectorAll('[class*="_vacancy_"]').length)).toEqual([0, 0, 1, 0]);
		expect([0, 1, 3].map(index => row(view, index).querySelectorAll('.ti-user-star').length)).toEqual([1, 0, 0]);
		expect([0, 1, 3].map(index => row(view, index).textContent.includes(i18n.ts._reversi.ready))).toEqual([true, false, false]);
		expect(row(view, 0).querySelector('img')!.style.width).toBe('42px');
		expect(view.texts()).toContain(i18n.tsx._games.vacancies({ n: 2 }));
	});

	test('warn once about each device that is too small for the size', () => {
		const seats = [seat(0, { device: 'smartphone' }), seat(1, { device: 'smartphone' }), seat(2, { device: 'tablet' }), seat(3, { device: 'desktop' })];
		const warning = (device: string, n: number) => i18n.tsx._nerts.exceedsRecommendedSize({ device, n });
		const view = show({ seats });
		expect(view.texts().split(warning(i18n.ts.smartphone, 2))).toHaveLength(2);
		expect(view.texts()).not.toContain(warning(i18n.ts.tablet, 4));
		expect([0, 1, 2, 3].map(index => row(view, index).querySelectorAll('[class*="_exceeded_"]').length)).toEqual([1, 1, 0, 0]);
	});

	test('can be cleared by the owner unless someone is still arriving', () => {
		const seats = [seat(0), seat(1), seat(2, { connected: false }), seat(3, { connected: false, connection: null })];
		const view = show({ seats, own: seat(0) });
		expect(view.all('.ti-user-minus')).toHaveLength(2);
		for (const index of [1, 3]) row(view, index).querySelector<HTMLButtonElement>('button')!.click();
		expect(view.commands).toEqual([{ type: 'unseat', user: 'u1', connection: 'c1' }, { type: 'unseat', user: 'u3', connection: null }]);
		expect(show({ seats, own: seat(1) }).all('.ti-user-minus')).toHaveLength(0);
	});
});

describe('the own seat', () => {
	test('gives the owner every choice', () => {
		const view = show({ seats: [seat(0), seat(1), null, null], own: seat(0) });
		view.button(i18n.ts.invite)!.click();
		view.button(i18n.ts._games.spectate)!.click();
		view.button(i18n.ts._games.leave)!.click();
		expect(view.events).toEqual(['invite', 'spectate', 'leave']);
		const choices = view.all<HTMLButtonElement>('[class*="_choice_"]');
		expect(choices.map(({ disabled }) => disabled)).toEqual([false, true, ...Array.from({ length: 8 }, () => false)]);
		choices[2].click();
		choices[8].click();
		for (const option of view.all('[role="checkbox"]')) option.click();
		view.container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
		view.button(i18n.ts._reversi.ready)!.click();
		expect(view.commands).toEqual([
			{ type: 'design', color: 2, pattern: 0 },
			{ type: 'design', color: 0, pattern: 2 },
			{ type: 'settings', size: 2 },
			{ type: 'settings', size: 4 },
			{ type: 'settings', size: 6 },
			{ type: 'settings', open: true },
			{ type: 'ready', ready: true },
		]);
	});

	test('leaves the settings to the owner', () => {
		const view = show({ seats: [seat(0), seat(1, { ready: true })], open: true, own: seat(1, { ready: true }) });
		expect(view.button(i18n.ts.invite)).toBeUndefined();
		for (const option of view.all('[role="checkbox"]')) option.click();
		expect(view.container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.disabled).toBe(true);
		view.button(i18n.ts._reversi.cancelReady)!.click();
		expect(view.commands).toEqual([{ type: 'ready', ready: false }]);
	});

	test('cannot be made ready by somebody who may not play', () => {
		const view = show({ seats: [seat(0), seat(1)], own: seat(1), seatAccess: 'forbidden' });
		expect(view.button(i18n.ts._reversi.ready)).toBeUndefined();
		view.button(i18n.ts._games.leave)!.click();
		expect(view.events).toEqual(['leave']);
	});

	test('cannot be exchanged for watching an empty room, nor the room made too small', () => {
		expect(show({ seats: [seat(0), null], own: seat(0) }).button(i18n.ts._games.spectate)).toBeUndefined();
		const view = show({ seats: [seat(0), seat(1), seat(2), null], own: seat(0) });
		view.all('[role="checkbox"]')[0].click();
		expect(view.commands).toEqual([]);
	});
});

describe('without a seat', () => {
	test.each([
		['admitted', [seat(0), null], true, false],
		['admitted', [seat(0), seat(1, { connected: false })], true, false],
		['admitted', [seat(0), seat(1)], false, false],
		['uninvited', [seat(0), null], false, true],
		['unknown', [seat(0), null], false, false],
		['forbidden', [seat(0), null], false, false],
	] as const)('someone %s may join %j: %s, and is told about invitations: %s', (seatAccess, seats, joinable, told) => {
		const view = show({ seats: [...seats], seatAccess });
		expect(view.button(i18n.ts._chat.join) != null).toBe(joinable);
		expect(view.texts().includes(i18n.ts._games.invitationRequired)).toBe(told);
		expect(view.button(i18n.ts._games.leave)).toBeUndefined();
		view.button(i18n.ts._chat.join)?.click();
		expect(view.events).toEqual(joinable ? ['join'] : []);
	});
});

test('the audience lists known users without a seat', () => {
	const audience = ['u1', 'u2', 'u9'].map(user => ({ user, admitted: false }));
	const view = show({ seats: [seat(0), seat(1)], audience });
	expect(view.all('[class*="_spectator_"]').map(({ textContent }) => textContent)).toEqual(['u2']);
	expect(show({ seats: [seat(0), seat(1)] }).texts()).not.toContain(i18n.ts._games.audience);
});

test('the history starts with the last match and ranks its players', () => {
	const view = show({
		seats: [seat(0), seat(1)],
		results: [{ players: [{ user: 'u0', total: 101 }, { user: 'u1', total: 3 }], winners: [0] }, { players: [{ user: 'u0', total: 50 }, { user: 'u9', total: 120 }], winners: [1] }],
	});
	expect(view.all('[class*="_result_"]').map(result => [...result.children].map(({ textContent, className, children }) => [textContent, className.includes('won'), children.length]))).toEqual([
		[['120', true, 2], ['50', false, 2]],
		[['101', true, 3], ['3', false, 2]],
	]);
	expect(show({ seats: [seat(0), seat(1)] }).texts()).not.toContain(i18n.ts._chat.history);
});

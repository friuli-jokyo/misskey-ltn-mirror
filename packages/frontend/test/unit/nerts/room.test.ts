/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { KeepAlive, createApp, defineComponent, h, nextTick, ref } from 'vue';
import { Game } from 'misskey-games/nerts/index.js';
import { arranging, finished, gathering, playing, seat, snapshot } from './helper.js';
import type { App } from 'vue';
import type { Admission, Command, Hand, HandState, Seat } from 'misskey-games';
import type { InputMessage, MatchStage, NertsTypes, StateMessage } from 'misskey-games/nerts/index.js';
import type { ConnectionHandlers } from '@/utility/games/connection.js';
import type { ConnectionEnd } from '@/utility/games/outgoing.js';
import type { RoomState, SeatAccess } from '@/utility/games/room-session.js';
import type { TableCanvas } from '@/utility/nerts/table-canvas.js';
import XRoom from '@/pages/nerts/room.vue';
import { i18n } from '@/i18n.js';

const mocks = vi.hoisted(() => ({
	api: vi.fn(),
	open: vi.fn(),
	confirm: vi.fn(),
	alert: vi.fn(async () => {}),
	selectUser: vi.fn(async () => ({ id: 'u5' })),
	success: vi.fn(async () => {}),
	push: vi.fn(),
	stream: null as unknown,
	host: null as unknown,
	deviceKind: null as unknown,
	waiting: null as unknown,
}));

vi.mock('@/i.js', () => ({ $i: { id: 'u0', policies: { canPlayGames: true } } }));
vi.mock('@/page.js', () => ({ definePage: () => {} }));
vi.mock('@/router.js', () => ({ useRouter: () => ({ pushByPath: mocks.push }) }));
vi.mock('@/stream.js', () => ({ useStream: () => mocks.stream }));
vi.mock('@/os.js', () => ({ confirm: mocks.confirm, alert: mocks.alert, selectUser: mocks.selectUser, success: mocks.success }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: mocks.api }));
vi.mock('@/pages/nerts/practice.js', () => ({ openPractice: () => {} }));
vi.mock('@/utility/games/connection.js', () => ({ RoomConnection: { open: mocks.open } }));
vi.mock('@/preferences.js', async () => {
	const { ref: createRef } = await import('vue');
	mocks.deviceKind = createRef(null);
	return { prefer: { s: {}, r: { overridedDeviceKind: mocks.deviceKind } } };
});
vi.mock('@/pages/nerts/table-canvas.vue', async () => {
	const { defineComponent: define, h: create } = await import('vue');
	return { default: define({ setup(_, { expose }) {
		expose({ host: mocks.host });
		return () => create('canvas');
	} }) };
});
vi.mock('@/pages/games/room.waiting.vue', async () => {
	const { defineComponent: define, h: create } = await import('vue');
	return { default: define({ inheritAttrs: false, setup(_, { attrs }) {
		return () => {
			mocks.waiting = { ...attrs };
			return create('section');
		};
	} }) };
});

type Table = ReturnType<TableCanvas['open']>;
type TableOptions = Parameters<TableCanvas['open']>[0];
type Action = { icon: string; handler: () => void };
type Waiting = {
	room: RoomState;
	own: Seat | null;
	seatAccess: SeatAccess;
	users: ReadonlyMap<string, unknown>;
	onCommand: (command: Command) => void;
	onInvite: () => Promise<void>;
	onLeave: () => void;
	onSpectate: () => void;
	onJoin: () => void;
};

const HELD: HandState = { at: { x: 1, y: 2 }, card: 3, reach: { x: 0, y: 0 } };
const HAND: Hand = { ...HELD, time: 1, inputs: 0, ping: 4, jitter: 5, loss: 6 };
const failure = (code: string, info?: object) => ({ code, info });
const RETRIABLE = failure('UNAVAILABLE', { retriable: true });
const HELD_ELSEWHERE = failure('SEATED_ELSEWHERE');

class FakeConnection {
	private readonly end = Promise.withResolvers<ConnectionEnd>();
	public readonly closed = this.end.promise;
	public readonly sent: InputMessage[] = [];
	public readonly opening = Promise.withResolvers<FakeConnection | 'displaced'>();
	public open = true;
	public followed = false;

	constructor(public readonly admission: Admission, public readonly handlers: ConnectionHandlers<NertsTypes>) {}

	public send(message: InputMessage): number | null {
		return this.sent.push(message) - 1;
	}

	public follow(): void {
		this.followed = true;
	}

	public finish(end: ConnectionEnd): void {
		this.open = false;
		this.end.resolve(end);
	}

	public close(): void {
		this.finish('closed');
	}
}

class FakeStream extends EventTarget {
	public state = 'connected';
	public readonly channels: { name: string; params: object; dispose: ReturnType<typeof vi.fn> }[] = [];

	public on(type: string, listener: () => void): void {
		this.addEventListener(type, listener);
	}

	public off(type: string, listener: () => void): void {
		this.removeEventListener(type, listener);
	}

	public useChannel(name: string, params: object) {
		const channel = { name, params, dispose: vi.fn() };
		this.channels.push(channel);
		return channel;
	}
}

const game = () => new Game([0, 1].map(owner => ({ deck: Array.from({ length: 52 }, (_, card) => owner * 52 + card), nerts: 13, total: 0 }))).view();
const running = () => snapshot(playing(game()));
const ended = () => snapshot(finished(game(), [0]));
const lobby = (state: Parameters<typeof snapshot>[1] = {}) => snapshot(gathering, state);
const watched = (stage: MatchStage = gathering) => snapshot(stage, { seats: [seat(1), seat(2)] });

let app: App;
let root: HTMLElement;
let connections: FakeConnection[];
let tables: { options: TableOptions; table: { awaiting: boolean; hand: () => HandState } }[];
let host: Record<'prepare' | 'open' | 'close' | 'receive' | 'receiveHand' | 'receiveGauge' | 'loadAvatar' | 'wakeSpeaker', ReturnType<typeof vi.fn>>;
let stream: FakeStream;
let writable: boolean;
let answers: Record<string, (request: Record<string, unknown>) => unknown>;
let actions: Action[];
let online: boolean;
const shown = ref(true);

async function settle(): Promise<void> {
	for (let turn = 0; turn < 3; turn++) await new Promise(resolve => setTimeout(resolve, 0));
	await nextTick();
}

const requests = (endpoint: string): Record<string, unknown>[] => mocks.api.mock.calls.filter(([name]) => name === endpoint).map(([, request]) => request);
const waiting = (): Waiting => mocks.waiting as Waiting;
const newest = (): FakeConnection => connections.at(-1)!;
const canvasShown = (): boolean => root.querySelector('canvas[class*="hidden"]') == null;
const action = (icon: string): Action | undefined => actions.find(candidate => candidate.icon === `ti ti-${icon}`);

function screen(): string {
	if (root.querySelector('i')) return 'loading';
	if (root.querySelector('section')) return 'waiting';
	const text = root.textContent;
	switch (text) {
		case '': return 'table';
		case i18n.ts._games.unsupported: return 'unsupported';
		case i18n.ts._games.roomNotFound: return 'missing';
		case i18n.ts._games.cannotConnect: return 'unreachable';
		default: throw new Error(text ?? '');
	}
}

async function mount(): Promise<void> {
	app = createApp(() => h(KeepAlive, () => shown.value ? h(XRoom, { roomId: 'room' }) : h(defineComponent(() => () => h('hr')))));
	app.component('PageWithHeader', defineComponent({ props: ['actions'], setup: (props, { slots }) => () => {
		actions = props.actions as Action[];
		return slots.default?.();
	} }));
	app.component('MkLoading', defineComponent(() => () => h('i')));
	app.mount(root);
	await settle();
}

async function accept(connection = newest()): Promise<FakeConnection> {
	connection.opening.resolve(connection);
	await settle();
	return connection;
}

async function receive(message: StateMessage, connection = newest()): Promise<void> {
	connection.handlers.state(message);
	await settle();
}

async function enter(message: StateMessage = lobby()): Promise<FakeConnection> {
	await mount();
	await receive(message);
	return await accept();
}

async function focus(): Promise<void> {
	window.dispatchEvent(new Event('focus'));
	await settle();
}

async function show(value: boolean): Promise<void> {
	shown.value = value;
	await settle();
}

beforeEach(() => {
	vi.clearAllMocks();
	connections = [];
	tables = [];
	actions = [];
	writable = true;
	online = true;
	shown.value = true;
	(mocks.deviceKind as { value: string | null }).value = 'tablet';
	mocks.waiting = null;
	stream = new FakeStream();
	mocks.stream = stream;
	host = {
		prepare: vi.fn(async () => true),
		open: vi.fn((options: TableOptions) => {
			const table = { awaiting: false, hand: () => HELD };
			tables.push({ options, table });
			return table as unknown as Table;
		}),
		close: vi.fn(),
		receive: vi.fn(),
		receiveHand: vi.fn(),
		receiveGauge: vi.fn(),
		loadAvatar: vi.fn(async () => {}),
		wakeSpeaker: vi.fn(),
	};
	mocks.host = { ...host, failed: new Promise(() => {}) };
	answers = {
		'games/join': () => ({ readUrl: 'read', writeUrl: writable ? 'write' : null, room: 'room', connection: `c${connections.length === 0 ? 0 : `0-${connections.length}`}` }),
		'games/leave': () => undefined,
		'games/refresh': () => undefined,
		'games/invite': () => undefined,
		'users/show': ({ userIds }) => (userIds as string[]).map(id => ({ id })),
	};
	mocks.api.mockImplementation(async (endpoint: string, request: Record<string, unknown>) => await answers[endpoint](request));
	mocks.confirm.mockResolvedValue({ canceled: false });
	mocks.open.mockImplementation((admission: Admission, handlers: ConnectionHandlers<NertsTypes>) => {
		const connection = new FakeConnection(admission, handlers);
		connections.push(connection);
		return connection.opening.promise;
	});
	vi.stubGlobal('WebTransport', class {});
	vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => online);
	root = window.document.createElement('div');
});

afterEach(() => {
	app.unmount();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const own = (connection = newest(), state: Partial<Seat> = {}) => seat(0, { connection: connection.admission.connection, ...state });

describe('connecting', () => {
	test('asks to watch, then shows the waiting room', async () => {
		await mount();
		expect(screen()).toBe('loading');
		expect(requests('games/join')).toEqual([{ roomId: 'room', seat: false, leaveOther: false }]);
		await receive(lobby());
		expect(screen()).toBe('loading');
		const connection = await accept();
		expect(screen()).toBe('waiting');
		expect(canvasShown()).toBe(false);
		expect(waiting()).toMatchObject({ room: { seats: [seat(0), seat(1)], open: false, audience: [], results: [] }, own: seat(0) });
		expect(connection.sent).toEqual([{ type: 'device', device: 'tablet' }]);
		expect(stream.channels).toEqual([]);
	});

	test('reports its connection once it is ready to receive', async () => {
		await enter();
		await newest().handlers.sync();
		expect(requests('games/refresh')).toEqual([{ roomId: 'room', connection: 'c0' }]);
	});

	test('asks for the state again as a spectator and joins the audience', async () => {
		writable = false;
		const connection = await enter(watched());
		await connection.handlers.sync();
		expect(requests('games/refresh')).toEqual([{ roomId: 'room' }]);
		expect(stream.channels.map(({ name, params }) => [name, params])).toEqual([['gamesAudience', { roomId: 'room' }]]);
		expect(waiting().own).toBeNull();
	});

	test('shows nothing until the state arrives when it arrives late', async () => {
		writable = false;
		await mount();
		await accept();
		expect(root.querySelector('section')).toBeNull();
		await receive({ type: 'audience', audience: [{ user: 'u0', admitted: true }] });
		expect(root.querySelector('section')).toBeNull();
		await receive(watched());
		expect(screen()).toBe('waiting');
	});

	test('needs WebTransport and a renderer', async () => {
		vi.unstubAllGlobals();
		await mount();
		expect(screen()).toBe('unsupported');
		expect(host.prepare).not.toHaveBeenCalled();
		app.unmount();
		vi.stubGlobal('WebTransport', class {});
		host.prepare.mockResolvedValue(false);
		await mount();
		expect(screen()).toBe('unsupported');
		await focus();
		expect(host.prepare).toHaveBeenCalledOnce();
		expect(requests('games/join')).toEqual([]);
	});
});

describe('refusals', () => {
	test('stops at a missing room, also on focus', async () => {
		answers['games/join'] = () => { throw failure('NO_SUCH_ROOM'); };
		await mount();
		expect(screen()).toBe('missing');
		await focus();
		expect(requests('games/join')).toHaveLength(1);
	});

	test('stops at any other refusal and starts again on focus', async () => {
		const { 'games/join': join } = answers;
		answers['games/join'] = () => { throw failure('UNAVAILABLE'); };
		await mount();
		expect(screen()).toBe('unreachable');
		answers['games/join'] = join;
		await focus();
		expect(screen()).toBe('loading');
		expect(requests('games/join')).toHaveLength(2);
		await focus();
		expect(requests('games/join')).toHaveLength(2);
	});

	test.each([['a retriable refusal', RETRIABLE], ['an error without a code', new TypeError()], ['an error with a numeric code', { code: 19 }]])('asks again at once after %s and keeps the wish for a seat', async (_, error) => {
		await enter();
		const { 'games/join': join } = answers;
		let left = 2;
		answers['games/join'] = request => {
			if (left-- > 0) throw error;
			return join(request);
		};
		waiting().onJoin();
		await settle();
		expect(requests('games/join').slice(1)).toEqual(Array.from({ length: 3 }, () => ({ roomId: 'room', seat: true, leaveOther: false })));
		expect(screen()).toBe('unreachable');
		await accept();
		expect(screen()).toBe('waiting');
	});

	test('waits for the network and the stream before asking again', async () => {
		online = false;
		stream.state = 'reconnecting';
		const { 'games/join': join } = answers;
		answers['games/join'] = () => { throw RETRIABLE; };
		await mount();
		expect(screen()).toBe('unreachable');
		await focus();
		expect(requests('games/join')).toHaveLength(1);
		online = true;
		window.dispatchEvent(new Event('online'));
		await settle();
		expect(requests('games/join')).toHaveLength(1);
		answers['games/join'] = join;
		stream.state = 'connected';
		stream.dispatchEvent(new Event('_connected_'));
		await settle();
		expect(requests('games/join')).toHaveLength(2);
	});

	test('asks again when the connection cannot be opened', async () => {
		await mount();
		newest().opening.reject(new Error('refused'));
		await settle();
		expect(connections).toHaveLength(2);
		expect(screen()).toBe('unreachable');
	});

	test('gives up waiting when the page is left', async () => {
		online = false;
		answers['games/join'] = () => { throw RETRIABLE; };
		await mount();
		await show(false);
		online = true;
		window.dispatchEvent(new Event('online'));
		await settle();
		expect(requests('games/join')).toHaveLength(1);
	});
});

describe('a seat in another match', () => {
	const seatedElsewhere = () => {
		const { 'games/join': join } = answers;
		answers['games/join'] = request => {
			if (request.seat && !request.leaveOther) throw HELD_ELSEWHERE;
			return join(request);
		};
	};

	test('is given up on consent', async () => {
		await enter();
		seatedElsewhere();
		waiting().onJoin();
		await settle();
		expect(mocks.confirm).toHaveBeenCalledExactlyOnceWith({ type: 'warning', text: i18n.ts._games.leaveOtherConfirm });
		expect(requests('games/join').slice(1)).toEqual([{ roomId: 'room', seat: true, leaveOther: false }, { roomId: 'room', seat: true, leaveOther: true }]);
		expect(connections).toHaveLength(2);
	});

	test('is kept by watching instead', async () => {
		await enter();
		seatedElsewhere();
		mocks.confirm.mockResolvedValue({ canceled: true });
		waiting().onJoin();
		await settle();
		expect(requests('games/join').slice(1)).toEqual([{ roomId: 'room', seat: true, leaveOther: false }, { roomId: 'room', seat: false, leaveOther: false }]);
		expect(screen()).toBe('loading');
		await accept();
		expect(screen()).toBe('waiting');
	});

	describe('that started after this room was created', () => {
		const reserved = () => {
			const { 'games/join': join } = answers;
			let seated = true;
			answers['games/join'] = request => {
				if (seated && !request.leaveOther) throw HELD_ELSEWHERE;
				return join(request);
			};
			answers['games/leave'] = () => { seated = false; };
		};

		test('is given up on consent', async () => {
			reserved();
			await mount();
			expect(mocks.confirm).toHaveBeenCalledOnce();
			expect(requests('games/join')).toEqual([false, true].map(leaveOther => ({ roomId: 'room', seat: false, leaveOther })));
			expect(requests('games/leave')).toEqual([]);
		});

		test('is kept by giving up the seat in this room, asking once', async () => {
			reserved();
			mocks.confirm.mockResolvedValue({ canceled: true });
			await mount();
			expect(mocks.confirm).toHaveBeenCalledOnce();
			expect(requests('games/leave')).toEqual([{ roomId: 'room', surrender: false }]);
			expect(requests('games/join')).toEqual(Array.from({ length: 2 }, () => ({ roomId: 'room', seat: false, leaveOther: false })));
			expect(connections).toHaveLength(1);
		});

		test('is kept also when the page was left before the answer', async () => {
			reserved();
			const answer = Promise.withResolvers<{ canceled: boolean }>();
			mocks.confirm.mockReturnValue(answer.promise);
			await mount();
			await show(false);
			answer.resolve({ canceled: true });
			await settle();
			expect(requests('games/leave')).toEqual([{ roomId: 'room', surrender: false }]);
			expect(requests('games/join')).toHaveLength(1);
		});

		test('is not asked about again by an older question once the page was opened again', async () => {
			reserved();
			const answer = Promise.withResolvers<{ canceled: boolean }>();
			mocks.confirm.mockReturnValueOnce(answer.promise);
			await mount();
			await show(false);
			await show(true);
			await receive(lobby());
			await accept();
			answer.resolve({ canceled: true });
			await settle();
			expect(requests('games/leave')).toEqual([]);
			expect(screen()).toBe('waiting');
		});

		test('is asked about once although giving up the seat in this room fails at first', async () => {
			reserved();
			const { 'games/leave': leave } = answers;
			let left = 2;
			answers['games/leave'] = request => {
				if (left-- > 0) throw RETRIABLE;
				return leave(request);
			};
			mocks.confirm.mockResolvedValue({ canceled: true });
			await mount();
			expect(mocks.confirm).toHaveBeenCalledOnce();
			expect(requests('games/leave')).toHaveLength(3);
			expect(requests('games/join')).toHaveLength(2);
			expect(connections).toHaveLength(1);
		});

		test('stops when giving up the seat in this room is refused', async () => {
			reserved();
			answers['games/leave'] = () => { throw failure('NO_SUCH_ROOM'); };
			mocks.confirm.mockResolvedValue({ canceled: true });
			await mount();
			expect(screen()).toBe('missing');
			expect(requests('games/join')).toHaveLength(1);
		});

		test('leads to the missing room when nobody else has a seat in this one', async () => {
			answers['games/join'] = () => { throw requests('games/leave').length === 0 ? HELD_ELSEWHERE : failure('NO_SUCH_ROOM'); };
			mocks.confirm.mockResolvedValue({ canceled: true });
			await mount();
			expect(screen()).toBe('missing');
			expect(mocks.confirm).toHaveBeenCalledOnce();
		});
	});

	test.each([true, false])('is left alone when the page was left before the answer (canceled: %s)', async canceled => {
		await enter();
		seatedElsewhere();
		const answer = Promise.withResolvers<{ canceled: boolean }>();
		mocks.confirm.mockReturnValue(answer.promise);
		waiting().onJoin();
		await settle();
		await show(false);
		answer.resolve({ canceled });
		await settle();
		expect(requests('games/join')).toHaveLength(2);
	});
});

describe('losing the connection', () => {
	test('connects again without asking for a seat', async () => {
		const first = await enter();
		first.finish('closed');
		await settle();
		expect(screen()).toBe('loading');
		expect(requests('games/join').at(-1)).toEqual({ roomId: 'room', seat: false, leaveOther: false });
		await receive(lobby());
		await accept();
		expect(screen()).toBe('waiting');
	});

	test('rests when another tab took the seat, until the focus returns', async () => {
		const first = await enter();
		first.finish('displaced');
		await settle();
		expect(screen()).toBe('unreachable');
		expect(connections).toHaveLength(1);
		await focus();
		expect(screen()).toBe('loading');
		expect(connections).toHaveLength(2);
	});

	test('rests when the seat is taken while opening', async () => {
		await mount();
		newest().opening.resolve('displaced');
		await settle();
		expect(screen()).toBe('unreachable');
		expect(connections).toHaveLength(1);
		await focus();
		expect(connections).toHaveLength(2);
	});

	test('ignores the focus while connected', async () => {
		await enter();
		await focus();
		expect(connections).toHaveLength(1);
	});

	test('rests as a spectator whose user plays in another tab', async () => {
		writable = false;
		const first = await enter(snapshot(gathering, { seats: [seat(0, { connection: 'other' }), null] }));
		first.finish('closed');
		await settle();
		expect(screen()).toBe('unreachable');
		expect(stream.channels[0].dispose).not.toHaveBeenCalled();
		await focus();
		expect(stream.channels[0].dispose).toHaveBeenCalledOnce();
		expect(connections).toHaveLength(2);
	});

	test('connects again as a spectator whose user is away from the seat', async () => {
		writable = false;
		const first = await enter(snapshot(gathering, { seats: [seat(0, { connection: null, connected: false }), null] }));
		first.finish('closed');
		await settle();
		expect(stream.channels[0].dispose).toHaveBeenCalledOnce();
		expect(connections).toHaveLength(2);
	});

	test('finds the room gone when every seat is empty', async () => {
		writable = false;
		const first = await enter(watched());
		answers['games/join'] = () => { throw failure('NO_SUCH_ROOM'); };
		await receive({ type: 'seats', seats: [null, null] });
		expect(first.open).toBe(false);
		expect(screen()).toBe('missing');
	});
});

describe('leaving the page', () => {
	test('joins once when the page is first shown', async () => {
		await enter();
		expect(requests('games/join')).toHaveLength(1);
	});

	test('closes the connection and opens a new one on return', async () => {
		writable = false;
		const first = await enter(watched());
		await show(false);
		expect(first.open).toBe(false);
		expect(stream.channels[0].dispose).toHaveBeenCalledOnce();
		await focus();
		expect(connections).toHaveLength(1);
		await show(true);
		expect(screen()).toBe('loading');
		expect(connections).toHaveLength(2);
	});

	test('returns to a displaced seat', async () => {
		const first = await enter();
		first.finish('displaced');
		await settle();
		await show(false);
		await focus();
		expect(connections).toHaveLength(1);
		await show(true);
		expect(connections).toHaveLength(2);
	});

	test('closes a connection that opens too late and ignores what it says', async () => {
		await mount();
		const [late] = connections;
		await show(false);
		await receive(running(), late);
		await accept(late);
		expect(late.open).toBe(false);
		expect(late.followed).toBe(false);
		expect(host.open).not.toHaveBeenCalled();
		await show(true);
		await accept();
		expect(newest().open).toBe(true);
		expect(newest().followed).toBe(true);
	});

	test('does not join after a preparation that ends too late', async () => {
		const preparing = Promise.withResolvers<boolean>();
		host.prepare.mockReturnValue(preparing.promise);
		await mount();
		await show(false);
		preparing.resolve(false);
		await settle();
		expect(requests('games/join')).toEqual([]);
		await show(true);
		expect(screen()).toBe('unsupported');
	});

	test('closes everything when the page is discarded', async () => {
		const connection = await enter();
		connection.finish('displaced');
		await settle();
		app.unmount();
		await focus();
		expect(connections).toHaveLength(1);
	});
});

describe('giving up the seat', () => {
	test('returns to the list of rooms', async () => {
		const connection = await enter();
		const leaving = Promise.withResolvers<void>();
		answers['games/leave'] = () => leaving.promise;
		waiting().onLeave();
		await settle();
		expect(requests('games/leave')).toEqual([{ roomId: 'room', surrender: false }]);
		expect(screen()).toBe('waiting');
		expect(connection.open).toBe(true);
		await receive(running());
		expect(host.open).not.toHaveBeenCalled();
		connection.finish('closed');
		await settle();
		expect(connections).toHaveLength(1);
		expect(mocks.push).not.toHaveBeenCalled();
		leaving.resolve();
		await settle();
		expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/nerts');
		expect(connections).toHaveLength(1);
	});

	test('returns to the list when the room is gone', async () => {
		await enter();
		answers['games/leave'] = () => { throw failure('NO_SUCH_ROOM'); };
		waiting().onLeave();
		await settle();
		expect(mocks.push).toHaveBeenCalledOnce();
		expect(mocks.alert).not.toHaveBeenCalled();
		expect(connections).toHaveLength(1);
	});

	test('stays without a word when the match has started', async () => {
		await enter();
		answers['games/leave'] = () => { throw failure('MATCH_STARTED'); };
		waiting().onLeave();
		await settle();
		expect(mocks.push).not.toHaveBeenCalled();
		expect(mocks.alert).not.toHaveBeenCalled();
		expect(connections).toHaveLength(2);
		expect(connections[0].open).toBe(false);
	});

	test.each(['onLeave', 'onSpectate'] as const)('reports a failure of %s and connects again', async operation => {
		await enter();
		answers['games/leave'] = () => { throw new TypeError(); };
		waiting()[operation]();
		await settle();
		expect(mocks.alert).toHaveBeenCalledExactlyOnceWith({ type: 'error', text: i18n.ts._games.cannotConnect });
		expect(mocks.push).not.toHaveBeenCalled();
		expect(connections).toHaveLength(2);
	});

	test('does not navigate from a page that was left meanwhile', async () => {
		await enter();
		const leaving = Promise.withResolvers<void>();
		answers['games/leave'] = () => leaving.promise;
		waiting().onLeave();
		await settle();
		await show(false);
		leaving.resolve();
		await settle();
		expect(mocks.push).not.toHaveBeenCalled();
		await show(true);
		expect(connections).toHaveLength(2);
	});

	test('continues as a spectator', async () => {
		const connection = await enter();
		waiting().onSpectate();
		await settle();
		expect(requests('games/leave')).toEqual([{ roomId: 'room', surrender: false }]);
		expect(connection.open).toBe(false);
		expect(requests('games/join').at(-1)).toEqual({ roomId: 'room', seat: false, leaveOther: false });
		expect(connections).toHaveLength(2);
		expect(mocks.push).not.toHaveBeenCalled();
	});

	test('surrenders a running match on consent', async () => {
		await enter(running());
		mocks.confirm.mockResolvedValueOnce({ canceled: true });
		action('flag')!.handler();
		await settle();
		expect(mocks.confirm).toHaveBeenCalledExactlyOnceWith({ type: 'warning', text: i18n.ts._games.surrenderConfirm });
		expect(requests('games/leave')).toEqual([]);
		action('flag')!.handler();
		await settle();
		expect(requests('games/leave')).toEqual([{ roomId: 'room', surrender: true }]);
		expect(mocks.push).toHaveBeenCalledOnce();
	});
});

describe('the table', () => {
	test('opens with a match and takes its messages', async () => {
		await enter(running());
		expect(screen()).toBe('table');
		expect(canvasShown()).toBe(true);
		expect(tables.map(({ options: { size, player } }) => [size, player])).toEqual([[2, 0]]);
		await receive({ type: 'events', events: [] });
		await receive({ type: 'seats', seats: [seat(0), seat(1)] });
		await receive({ type: 'audience', audience: [] });
		expect(host.receive.mock.calls.map(([{ type }, connection]) => [type, connection])).toEqual([['snapshot', 'c0'], ['events', 'c0'], ['seats', 'c0']]);
		expect(tables[0].options.send({ type: 'turn' })).toBe(1);
		await receive(running());
		expect(tables).toHaveLength(1);
	});

	test('sends nothing while there is no connection', async () => {
		await mount();
		await receive(running());
		expect(tables[0].options.send({ type: 'turn' })).toBeNull();
	});

	test('is watched without a seat', async () => {
		writable = false;
		await enter(watched(playing(game())));
		expect(tables[0].options.player).toBeNull();
		expect(action('flag')).toBeUndefined();
	});

	test('stays after the match until it is closed', async () => {
		await enter(running());
		await receive(ended());
		expect(host.receive).toHaveBeenCalledTimes(2);
		await receive({ type: 'events', events: [] });
		await receive(ended());
		await receive(lobby());
		expect(host.receive).toHaveBeenCalledTimes(2);
		expect(screen()).toBe('table');
		tables[0].options.onClose!();
		await settle();
		expect(screen()).toBe('waiting');
		expect(canvasShown()).toBe(false);
		expect(host.close).toHaveBeenCalledOnce();
		await receive(ended());
		expect(tables).toHaveLength(1);
		await receive(running());
		expect(tables).toHaveLength(2);
	});

	test('closes when a running match is reset', async () => {
		await enter(running());
		await receive(lobby());
		expect(host.close).toHaveBeenCalled();
		expect(screen()).toBe('waiting');
	});

	test('is rebuilt once after a new connection', async () => {
		const first = await enter(running());
		first.finish('closed');
		await settle();
		expect(screen()).toBe('loading');
		expect(canvasShown()).toBe(true);
		expect(tables).toHaveLength(1);
		await receive(running());
		await receive(running());
		expect(tables).toHaveLength(2);
	});

	test('shows hands and the own gauge', async () => {
		const { handlers } = await enter(running());
		handlers.hand('c1', HAND);
		handlers.hand('c1', null);
		expect(host.receiveHand.mock.calls).toEqual([['c1', HAND], ['c1', null]]);
		handlers.gauge(HAND);
		expect(host.receiveGauge.mock.calls).toEqual([[0, HAND]]);
		await receive(ended());
		handlers.gauge(HAND);
		expect(host.receiveGauge).toHaveBeenCalledOnce();
	});

	test('still takes the hands that end with the old connection', async () => {
		const { handlers } = await enter(running());
		newest().finish('closed');
		await settle();
		handlers.hand('c1', null);
		expect(host.receiveHand).toHaveBeenCalledWith('c1', null);
	});

	test('gives the held card to the connection', async () => {
		const { handlers } = await enter();
		expect(handlers.sample()).toEqual({ at: null, card: null, reach: { x: 0, y: 0 } });
		await receive(running());
		expect(handlers.sample()).toEqual(HELD);
	});
});

describe('the header', () => {
	test('offers to proceed to an owner who is waiting', async () => {
		const connection = await enter(running());
		expect(action('player-track-next')).toBeUndefined();
		tables[0].table.awaiting = true;
		await receive({ type: 'events', events: [] });
		action('player-track-next')!.handler();
		expect(connection.sent.at(-1)).toEqual({ type: 'proceed' });
		await receive({ type: 'seats', seats: [seat(0, { owner: false }), seat(1, { owner: true })] });
		expect(action('player-track-next')).toBeUndefined();
	});

	test('offers to surrender only while the match is undecided', async () => {
		const connection = await enter();
		expect(action('flag')).toBeUndefined();
		await receive(running());
		expect(action('flag')).toBeDefined();
		await receive(snapshot(arranging(game())));
		expect(action('flag')).toBeDefined();
		await receive(snapshot(arranging(game(), [0])));
		expect(action('flag')).toBeUndefined();
		await receive(running());
		tables[0].table.awaiting = true;
		await receive({ type: 'events', events: [] });
		connection.finish('closed');
		await settle();
		expect(action('flag')).toBeUndefined();
		expect(action('player-track-next')).toBeUndefined();
	});
});

describe('the waiting room', () => {
	test('passes on what is chosen', async () => {
		const connection = await enter();
		waiting().onCommand({ type: 'settings', size: 4 });
		waiting().onCommand({ type: 'design', color: 1, pattern: 2 });
		expect(host.wakeSpeaker).not.toHaveBeenCalled();
		waiting().onCommand({ type: 'ready', ready: true });
		expect(host.wakeSpeaker).toHaveBeenCalledOnce();
		waiting().onCommand({ type: 'unseat', user: 'u1', connection: 'c1' });
		(mocks.deviceKind as { value: string | null }).value = 'smartphone';
		await settle();
		expect(connection.sent.slice(1)).toEqual([
			{ type: 'settings', size: 4 },
			{ type: 'design', color: 1, pattern: 2 },
			{ type: 'ready', ready: true },
			{ type: 'unseat', user: 'u1', connection: 'c1' },
			{ type: 'device', device: 'smartphone' },
		]);
		expect(host.wakeSpeaker).toHaveBeenCalledOnce();
	});

	test('invites a user', async () => {
		await enter();
		await waiting().onInvite();
		expect(requests('games/invite')).toEqual([{ roomId: 'room', userId: 'u5' }]);
		expect(mocks.success).toHaveBeenCalledOnce();
		answers['games/invite'] = () => { throw failure('UNAVAILABLE'); };
		await waiting().onInvite();
		expect(mocks.alert).toHaveBeenCalledExactlyOnceWith({ type: 'error', text: i18n.ts._games.cannotInvite });
		expect(mocks.success).toHaveBeenCalledOnce();
	});

	test('follows the seats and the audience', async () => {
		await enter(lobby({ open: true }));
		await receive({ type: 'seats', seats: [seat(0), null] });
		await receive({ type: 'audience', audience: [{ user: 'u7', admitted: false }] });
		expect(waiting()).toMatchObject({ room: { seats: [seat(0), null], open: true, audience: [{ user: 'u7', admitted: false }] } });
	});

	test('finds the own seat under the newest connection', async () => {
		const first = await enter();
		first.finish('closed');
		await settle();
		await receive(lobby({ seats: [seat(1), own()] }));
		await accept();
		expect(waiting().own).toEqual(own());
	});
});

describe('the users', () => {
	test('are loaded once each, with their avatars', async () => {
		await enter(lobby({ audience: [{ user: 'u7', admitted: false }], results: [{ players: [{ user: 'u8', total: 1 }, { user: 'u0', total: 2 }], winners: [1] }] }));
		await receive(lobby());
		expect(requests('users/show')).toEqual([{ userIds: ['u7'] }, { userIds: ['u0', 'u1'] }, { userIds: ['u8'] }]);
		expect([...waiting().users.keys()].sort()).toEqual(['u0', 'u1', 'u7', 'u8']);
		expect(host.loadAvatar).toHaveBeenCalledTimes(4);
	});

	test('are asked for again after a failure', async () => {
		const { 'users/show': show } = answers;
		answers['users/show'] = () => { throw new TypeError(); };
		await enter();
		answers['users/show'] = show;
		expect(waiting().users.size).toBe(0);
		await receive(lobby());
		expect(waiting().users.size).toBe(2);
	});

	test('are shown even when an avatar fails', async () => {
		host.loadAvatar.mockRejectedValue(new Error());
		await enter();
		expect(waiting().users.size).toBe(2);
	});
});

/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Payload } from './moq/codec.js';
import type { Name } from './moq/framing.js';
import type { GatheringStage, StartedStage } from './stage.js';

const DEVICES = ['smartphone', 'tablet', 'desktop'] as const;
export type Device = typeof DEVICES[number];

export type Design = { color: number; pattern: number };
export type Designs = { colors: number; patterns: number };

export type Seat = Design & { user: string; device: Device | null; connection: string | null; url: string | null; connected: boolean; away: boolean; ready: boolean; owner: boolean };
export type Spectator = { user: string; admitted: boolean };
export type MatchResult = { players: { user: string; total: number }[]; winners: number[] };

export type GameInput = { type: string };

export type GameTypes = {
	stage: StartedStage;
	event: unknown;
	input: GameInput;
	rejection: string;
};

export type Snapshot<Types extends GameTypes = GameTypes> = {
	type: 'snapshot';
	stage: GatheringStage | Types['stage'];
	seats: (Seat | null)[];
	answered: Record<string, number>;
	sealed: Record<string, string>;
	remaining: number | null;
	open: boolean;
	audience: Spectator[];
	results: MatchResult[];
};

export type Settings = { size?: number; open?: boolean };

export type StateMessage<Types extends GameTypes = GameTypes> =
	| Snapshot<Types>
	| { type: 'answer'; connection: string; input: number; player: number; events: Types['event'][] }
	| { type: 'refusal'; connection: string; input: number; player: number; reason: Types['rejection'] | 'ended' }
	| { type: 'events'; events: Types['event'][] }
	| { type: 'seats'; seats: (Seat | null)[] }
	| { type: 'audience'; audience: Spectator[] };

export type Command =
	| { type: 'ready'; ready: boolean }
	| { type: 'settings' } & Settings
	| { type: 'device'; device: Device }
	| { type: 'design' } & Design
	| { type: 'proceed' }
	| { type: 'unseat'; user: string; connection: string | null };

export type InputMessage<Types extends GameTypes = GameTypes> = Types['input'] | Command;

const COMMANDS: Record<Command['type'], true> = { ready: true, settings: true, device: true, design: true, proceed: true, unseat: true };
export const isCommand = (message: GameInput): message is Command => message.type in COMMANDS;

export type Admission = { readUrl: string; writeUrl: string | null; room: string; connection: string; key: string | null };

export const TRACKS = { state: 'state', input: 'input', hand: 'hand', echo: 'echo' } as const;

const ROOT = 'games';
export const SERVER_PREFIX: Name = [ROOT, 'server'];
export const serverName = (room: string): Name => [...SERVER_PREFIX, room];
export const connectionName = (connection: string): Name => [ROOT, 'player', connection];
export const namePath = (name: Name): string => name.join('/');

export const encodeJson = (value: StateMessage | InputMessage): Payload => new TextEncoder().encode(JSON.stringify(value));
export const decodeState = <Types extends GameTypes = GameTypes>(payload: Uint8Array): StateMessage<Types> => JSON.parse(new TextDecoder().decode(payload)) as StateMessage<Types>;

export type InputFields = Record<string, unknown>;

export const isIndex = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isDevice = (value: unknown): value is Device => DEVICES.some(device => device === value);

function readFields(payload: Uint8Array): InputFields | null {
	try {
		const value: unknown = JSON.parse(new TextDecoder().decode(payload));
		return typeof value === 'object' && value != null ? value as InputFields : null;
	} catch {
		return null;
	}
}

function decodeCommand({ type, ready, size, open, device, color, pattern, user, connection }: InputFields, designs: Designs): Command | null {
	switch (type) {
		case 'proceed': return { type };
		case 'ready': return typeof ready === 'boolean' ? { type, ready } : null;
		case 'settings': return (size === undefined || isIndex(size)) && (open === undefined || typeof open === 'boolean') ? { type, size, open } : null;
		case 'device': return isDevice(device) ? { type, device } : null;
		case 'design': return isIndex(color) && color < designs.colors && isIndex(pattern) && pattern < designs.patterns ? { type, color, pattern } : null;
		case 'unseat': return typeof user === 'string' && (connection === null || typeof connection === 'string') ? { type, user, connection } : null;
		default: return null;
	}
}

export function decodeMessage<Input extends GameInput>(payload: Uint8Array, { designs, decodeInput }: { designs: Designs; decodeInput: (fields: InputFields) => Input | null }): Input | Command | null {
	const fields = readFields(payload);
	return fields != null ? decodeCommand(fields, designs) ?? decodeInput(fields) : null;
}

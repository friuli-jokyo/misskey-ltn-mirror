/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { Admission } from 'misskey-games';
import type { GameName } from './names.js';
import type { RoomEntry } from './listing.js';

type Done = { type: 'done' };
type Invited = { type: 'invited'; game: GameName };
type Created = { type: 'created'; room: string };
type Admitted = { type: 'admission'; admission: Admission };
type Rooms = { type: 'rooms'; rooms: RoomEntry[] };

type Unreachable = { type: 'unreachable' };
type Superseded = { type: 'superseded' };
export type NoSuchRoom = { type: 'noSuchRoom' };
type MatchStarted = { type: 'matchStarted' };
export type SeatedElsewhere = { type: 'seatedElsewhere'; room: string };

export type Refusal = Unreachable | Superseded | NoSuchRoom | MatchStarted | SeatedElsewhere;

type Operations = {
	create: { request: { game: GameName; leaveOther: boolean }; response: Created | Unreachable | SeatedElsewhere };
	join: { request: { room: string; seat: boolean; barred: boolean; leaveOther: boolean }; response: Admitted | Unreachable | NoSuchRoom | SeatedElsewhere };
	leave: { request: { room: string; surrender: boolean }; response: Done | NoSuchRoom | MatchStarted };
	arrive: { request: { room: string; connection: string }; response: Done | Unreachable | Superseded | NoSuchRoom };
	republish: { request: { room: string }; response: Done | NoSuchRoom };
	invite: { request: { room: string; invitee: string }; response: Invited | Done | NoSuchRoom };
	list: { request: object; response: Rooms };
};

export type ControlType = keyof Operations;

export type ControlRequest<T extends ControlType = ControlType> = { [K in T]: { type: K } & (K extends 'list' ? { user?: undefined } : { user: string }) & Operations[K]['request'] }[T];

export type ControlResponse<T extends ControlType = ControlType> = Operations[T]['response'];

export type ControlHandlers = { [K in ControlType]: (request: ControlRequest<K>) => ControlResponse<K> | Promise<ControlResponse<K>> };

export type WatchRequest = { type: 'watch'; user: string; room: string };

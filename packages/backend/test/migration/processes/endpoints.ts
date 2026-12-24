/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Module } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { CoreModule } from '@/core/CoreModule.js';
import { ApiLoggerService } from '@/server/api/ApiLoggerService.js';
import { GetterService } from '@/server/api/GetterService.js';
import { endpointRegistry } from '@/server/api/endpoint-registry.js';
import type { MiLocalUser } from '@/models/User.js';
import type { TestingModule } from '@nestjs/testing';

export type Endpoint = { exec: (params: Record<string, unknown>, user: MiLocalUser | null, token: null) => Promise<unknown> };

@Module({ imports: [CoreModule], providers: [GetterService, ApiLoggerService] })
export class EndpointsModule {}

export async function createEndpoint(app: TestingModule, name: string): Promise<Endpoint> {
	const { handler } = endpointRegistry.find(endpoint => endpoint.name === name)!;
	return await app.select(EndpointsModule).get(ModuleRef, { strict: true }).create(handler) as Endpoint;
}

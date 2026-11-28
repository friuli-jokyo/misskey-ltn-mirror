/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { readdirSync, readFileSync } from 'node:fs';
import { setPriority } from 'node:os';
import * as Bull from 'bullmq';

export type QueuePaceProbe = {
	threadSwitches: () => number | null;
	redisSwitches: () => (number | null)[];
	connectionWaiting: () => boolean;
};

export function parseVoluntarySwitches(text: string): number | null {
	const match = /^voluntary_ctxt_switches:\s*(\d+)$/m.exec(text);
	return match ? Number(match[1]) : null;
}

export function readVoluntarySwitches(path: string): number | null {
	try {
		return parseVoluntarySwitches(readFileSync(path, 'utf8'));
	} catch {
		return null;
	}
}

export function lowerThreadPriority(): void {
	let tids: string[];
	try {
		tids = readdirSync('/proc/self/task');
	} catch {
		return;
	}
	for (const tid of tids) {
		try {
			setPriority(Number(tid), 19);
		} catch {
			continue;
		}
	}
}

export function parseRedisServerInfo(text: string): { pid: number; port: number } | null {
	const pid = /^process_id:(\d+)/m.exec(text);
	const port = /^tcp_port:(\d+)/m.exec(text);
	return pid && port ? { pid: Number(pid[1]), port: Number(port[1]) } : null;
}

export function localRedisStatusPath(info: { pid: number; port: number } | null): string | null {
	if (info == null) return null;
	try {
		const cmdline = readFileSync(`/proc/${info.pid}/cmdline`, 'utf8');
		return cmdline.includes(`:${info.port}`) ? `/proc/${info.pid}/status` : null;
	} catch {
		return null;
	}
}

function slept(now: number | null, mark: number | null): boolean {
	return now == null || mark == null || now > mark;
}

export class QueuePace {
	private held = 0;
	private threadMark: number | null = null;
	private redisMarks: (number | null)[] = [];
	private waiters: (() => void)[] = [];

	constructor(private probe: QueuePaceProbe) {}

	public canTake(releasing = 0): boolean {
		if (this.held - releasing <= 0) return true;
		if (this.probe.connectionWaiting()) return false;
		if (!slept(this.probe.threadSwitches(), this.threadMark)) return false;
		return this.probe.redisSwitches().every((now, i) => slept(now, this.redisMarks[i] ?? null));
	}

	public mark(): void {
		this.threadMark = this.probe.threadSwitches();
		this.redisMarks = this.probe.redisSwitches();
	}

	public hold(): void {
		this.held++;
	}

	public release(): void {
		this.held--;
		this.notify();
	}

	public notify(): void {
		const waiters = this.waiters;
		this.waiters = [];
		for (const resolve of waiters) resolve();
	}

	public changed(): Promise<void> {
		return new Promise(resolve => this.waiters.push(resolve));
	}
}

export class PacedWorker<DataType = any, ResultType = any, NameType extends string = string> extends Bull.Worker<DataType, ResultType, NameType> {
	private pace: QueuePace;
	private unstarted = 0;

	constructor(
		name: string,
		processor: Bull.Processor<DataType, ResultType, NameType>,
		opts: Bull.WorkerOptions,
		pace: QueuePace,
	) {
		super(name, processor, { ...opts, concurrency: Number.MAX_SAFE_INTEGER });
		this.pace = pace;
	}

	protected override async moveToActive(token: string, name?: string): Promise<Bull.Job<DataType, ResultType, NameType>> {
		if (!this.pace.canTake()) {
			if (this.unstarted === 0) await this.pace.changed();
			return undefined as unknown as Bull.Job<DataType, ResultType, NameType>;
		}
		this.pace.mark();
		const job = await super.moveToActive(token, name);
		if (job) {
			this.pace.hold();
			this.unstarted++;
		}
		return job;
	}

	public override async processJob(
		job: Bull.Job<DataType, ResultType, NameType>,
		token: string,
		fetchNextCallback = () => true,
	): Promise<void | Bull.Job<DataType, ResultType, NameType>> {
		let next: void | Bull.Job<DataType, ResultType, NameType> = undefined;
		this.unstarted--;
		try {
			next = await super.processJob(job, token, () => {
				if (!fetchNextCallback() || !this.pace.canTake(1)) return false;
				this.pace.mark();
				return true;
			});
		} finally {
			if (next) {
				this.unstarted++;
				this.pace.notify();
			} else {
				this.pace.release();
			}
		}
		return next;
	}

	public override async close(force?: boolean): Promise<void> {
		const closing = super.close(force);
		this.pace.notify();
		await closing;
	}
}

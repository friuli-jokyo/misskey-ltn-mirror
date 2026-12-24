/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Module, OnApplicationShutdown } from '@nestjs/common';
import * as Bull from 'bullmq';
import { Redis } from 'ioredis';
import { DI } from '@/di-symbols.js';
import type { Config } from '@/config.js';
import { baseQueueOptions, QUEUE, queueRedisOptions } from '@/queue/const.js';
import { allSettled } from '@/misc/promise-tracker.js';
import { GlobalEventService } from '@/core/GlobalEventService.js';
import {
	DeliverJobData,
	EndedPollNotificationJobData,
	InboxJobData,
	DbJobData,
	DbJobMap,
	RelationshipJobData,
	UserWebhookDeliverJobData,
	SystemWebhookDeliverJobData,
	PostScheduledNoteJobData,
} from '../queue/types.js';
import type { Provider } from '@nestjs/common';

export type SystemQueue = Bull.Queue<Record<string, unknown>>;
export type EndedPollNotificationQueue = Bull.Queue<EndedPollNotificationJobData>;
export type PostScheduledNoteQueue = Bull.Queue<PostScheduledNoteJobData>;
export type DeliverQueue = Bull.Queue<DeliverJobData>;
export type InboxQueue = Bull.Queue<InboxJobData>;
export type DbQueue = Bull.Queue<DbJobData<keyof DbJobMap>>;
export type RelationshipQueue = Bull.Queue<RelationshipJobData>;
export type ObjectStorageQueue = Bull.Queue;
export type UserWebhookDeliverQueue = Bull.Queue<UserWebhookDeliverJobData>;
export type SystemWebhookDeliverQueue = Bull.Queue<SystemWebhookDeliverJobData>;

const $redisForQueueProducers: Provider = {
	provide: DI.redisForQueueProducers,
	useFactory: (config: Config) => {
		const { url, ...redisOptions } = queueRedisOptions(config);
		const options = {
			// 接続を自前で作る場合も BullMQ の RedisConnection と同じ間隔で再接続する
			retryStrategy: (times: number) => Math.max(1000, Math.min(Math.exp(times), 20000)),
			...redisOptions,
		};
		return url ? new Redis(url, options) : new Redis(options);
	},
	inject: [DI.config],
};

const queueProviders: Provider[] = Object.values(QUEUE).map(queueName => {
	// 配送と受信はコマンドが集中するため、それぞれ専用の接続を使う
	const dedicated = queueName === QUEUE.DELIVER || queueName === QUEUE.INBOX;
	return {
		provide: `queue:${queueName}`,
		useFactory: (config: Config, connection?: Redis) => new Bull.Queue(queueName, baseQueueOptions(config, queueName, connection)),
		inject: dedicated ? [DI.config] : [DI.config, DI.redisForQueueProducers],
	};
});

@Module({
	providers: [GlobalEventService, $redisForQueueProducers, ...queueProviders],
	exports: queueProviders,
})
export class QueueModule implements OnApplicationShutdown {
	private closing?: Promise<void>;
	private queueEventListeners: Bull.QueueEvents[] = [];
	private jobCache: Map<string, Bull.Job> = new Map();

	constructor(
		@Inject(DI.redisForQueueProducers) private readonly sharedConnection: Redis,
		@Inject(DI.config)
		private config: Config,

		private globalEventService: GlobalEventService,

		@Inject('queue:system') public systemQueue: SystemQueue,
		@Inject('queue:endedPollNotification') public endedPollNotificationQueue: EndedPollNotificationQueue,
		@Inject('queue:postScheduledNote') public postScheduledNoteQueue: PostScheduledNoteQueue,
		@Inject('queue:deliver') public deliverQueue: DeliverQueue,
		@Inject('queue:inbox') public inboxQueue: InboxQueue,
		@Inject('queue:db') public dbQueue: DbQueue,
		@Inject('queue:relationship') public relationshipQueue: RelationshipQueue,
		@Inject('queue:objectStorage') public objectStorageQueue: ObjectStorageQueue,
		@Inject('queue:userWebhookDeliver') public userWebhookDeliverQueue: UserWebhookDeliverQueue,
		@Inject('queue:systemWebhookDeliver') public systemWebhookDeliverQueue: SystemWebhookDeliverQueue,
	) {}

	public startQueueEventListeners(): void {
		if (this.queueEventListeners.length > 0) return;
		this.initQueueEventListeners();
	}

	private getJobCacheKey(queueName: string, jobId: string): string {
		return `${queueName}:${jobId}`;
	}

	private async getJobFromCache(jobId: string, queue: Bull.Queue, queueName: string): Promise<Bull.Job | undefined> {
		const cacheKey = this.getJobCacheKey(queueName, jobId);
		let job = this.jobCache.get(cacheKey);
		if (!job) {
			job = await queue.getJob(jobId);
			if (job) {
				this.jobCache.set(cacheKey, job);
			}
		}
		return job;
	}

	private setupQueueEvents(queueName: string, queue: Bull.Queue) {
		const queueEvents = new Bull.QueueEvents(queueName, baseQueueOptions(this.config, queueName));
		this.queueEventListeners.push(queueEvents);

		queueEvents.on('progress', async ({ jobId, data }) => {
			const job = await this.getJobFromCache(jobId, queue, queueName);
			if (job?.data?.user?.id && job.id) {
				const state = await job.getState();
				const progress = typeof data === 'number'
					? data
					: typeof job.progress === 'number'
						? job.progress
						: null;

				this.globalEventService.publishJobStream(job.data.user.id, 'jobProgress', {
					id: job.id,
					name: job.name,
					state,
					progress,
					timestamp: job.timestamp,
					completedAt: job.finishedOn ?? null,
				});
			}
		});

		queueEvents.on('completed', async ({ jobId }) => {
			const job = await this.getJobFromCache(jobId, queue, queueName);
			if (job?.data?.user?.id && job.id) {
				const state = await job.getState();
				this.globalEventService.publishJobStream(job.data.user.id, 'jobCompleted', {
					id: job.id,
					name: job.name,
					state,
					progress: typeof job.progress === 'number' ? job.progress : null,
					timestamp: job.timestamp,
					completedAt: job.finishedOn ?? null,
				});
			}
			this.jobCache.delete(this.getJobCacheKey(queueName, jobId));
		});

		queueEvents.on('failed', async ({ jobId }) => {
			const job = await this.getJobFromCache(jobId, queue, queueName);
			if (job?.data?.user?.id && job.id) {
				const state = await job.getState();
				this.globalEventService.publishJobStream(job.data.user.id, 'jobFailed', {
					id: job.id,
					name: job.name,
					state,
					progress: typeof job.progress === 'number' ? job.progress : null,
					timestamp: job.timestamp,
					completedAt: job.finishedOn ?? null,
				});
			}
			this.jobCache.delete(this.getJobCacheKey(queueName, jobId));
		});
	}

	private initQueueEventListeners() {
		this.setupQueueEvents(QUEUE.SYSTEM, this.systemQueue);
		this.setupQueueEvents(QUEUE.ENDED_POLL_NOTIFICATION, this.endedPollNotificationQueue);
		this.setupQueueEvents(QUEUE.POST_SCHEDULED_NOTE, this.postScheduledNoteQueue);
		this.setupQueueEvents(QUEUE.DELIVER, this.deliverQueue);
		this.setupQueueEvents(QUEUE.INBOX, this.inboxQueue);
		this.setupQueueEvents(QUEUE.DB, this.dbQueue);
		this.setupQueueEvents(QUEUE.RELATIONSHIP, this.relationshipQueue);
		this.setupQueueEvents(QUEUE.OBJECT_STORAGE, this.objectStorageQueue);
		this.setupQueueEvents(QUEUE.USER_WEBHOOK_DELIVER, this.userWebhookDeliverQueue);
		this.setupQueueEvents(QUEUE.SYSTEM_WEBHOOK_DELIVER, this.systemWebhookDeliverQueue);
	}

	public dispose(): Promise<void> {
		return this.closing ??= this.closeQueues();
	}

	private async closeQueues(): Promise<void> {
		// Wait for all potential queue jobs
		await allSettled();
		this.jobCache.clear();
		await Promise.all(this.queueEventListeners.map(qe => qe.close()));
		this.queueEventListeners = [];
		// And then close all queues
		const results = await Promise.allSettled([
			this.systemQueue.close(),
			this.endedPollNotificationQueue.close(),
			this.postScheduledNoteQueue.close(),
			this.deliverQueue.close(),
			this.inboxQueue.close(),
			this.dbQueue.close(),
			this.relationshipQueue.close(),
			this.objectStorageQueue.close(),
			this.userWebhookDeliverQueue.close(),
			this.systemWebhookDeliverQueue.close(),
		]);

		// BullMQ は外部から渡された接続を閉じない。再接続中は QUIT を待たずに切断
		if (this.sharedConnection.status === 'ready') {
			await this.sharedConnection.quit();
		} else {
			this.sharedConnection.disconnect();
		}

		const failure = results.find(result => result.status === 'rejected');
		if (failure) throw failure.reason;
	}

	async onApplicationShutdown(_signal: string): Promise<void> {
		await this.dispose();
	}
}

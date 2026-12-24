/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { setImmediate } from 'node:timers/promises';
import crypto from 'node:crypto';
import * as mfm from 'mfm-js';
import { In, DataSource, EntityManager, IsNull, LessThan, LessThanOrEqual, Not, Or, QueryFailedError } from 'typeorm';
import * as Redis from 'ioredis';
import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { extractMentions } from '@/misc/extract-mentions.js';
import { extractCustomEmojisFromMfm } from '@/misc/extract-custom-emojis-from-mfm.js';
import { extractHashtags } from '@/misc/extract-hashtags.js';
import type { IMentionedRemoteUsers } from '@/models/Note.js';
import { MiNote } from '@/models/Note.js';
import { MiNoteRelation } from '@/models/NoteRelation.js';
import { MiNoteUri } from '@/models/NoteUri.js';
import { MiNotePendingParent } from '@/models/NotePendingParent.js';
import { MiNoteUnlinkedRelation } from '@/models/NoteUnlinkedRelation.js';
import type { BlockingsRepository, ChannelAnonymousSaltsRepository, ChannelFollowingsRepository, ChannelsRepository, DriveFilesRepository, FollowingsRepository, InstancesRepository, MiFollowing, MiMeta, MutingsRepository, NotesRepository, NoteThreadMutingsRepository, UserListMembershipsRepository, UserProfilesRepository, UsersRepository } from '@/models/_.js';
import type { MiDriveFile } from '@/models/DriveFile.js';
import type { MiApp } from '@/models/App.js';
import { concat, unique } from '@/misc/prelude/array.js';
import { findSiblingIds, joinChildrenToParent } from '@/misc/join-pending-children.js';
import type { PendingChild } from '@/misc/join-pending-children.js';
import { isDeletedNote, lockNoteRowsInIdOrder } from '@/misc/note-dependents.js';
import type { LockedNote } from '@/misc/note-dependents.js';
import { CirculationService } from './CirculationService.js';
import { IdService } from '@/core/IdService.js';
import type { MiUser, MiLocalUser, MiRemoteUser } from '@/models/User.js';
import type { IPoll } from '@/models/Poll.js';
import { MiPoll } from '@/models/Poll.js';
import { isDuplicateKeyValueError } from '@/misc/is-duplicate-key-value-error.js';
import type { MiChannel } from '@/models/Channel.js';
import { normalizeTag } from '@/misc/normalize-tag.js';
import { RelayService } from '@/core/RelayService.js';
import { FederatedInstanceService } from '@/core/FederatedInstanceService.js';
import { DI } from '@/di-symbols.js';
import type { Config } from '@/config.js';
import NotesChart from '@/core/chart/charts/notes.js';
import PerUserNotesChart from '@/core/chart/charts/per-user-notes.js';
import InstanceChart from '@/core/chart/charts/instance.js';
import ActiveUsersChart from '@/core/chart/charts/active-users.js';
import { GlobalEventService } from '@/core/GlobalEventService.js';
import { NotificationService } from '@/core/NotificationService.js';
import { UserWebhookService } from '@/core/UserWebhookService.js';
import { HashtagService } from '@/core/HashtagService.js';
import { AntennaService } from '@/core/AntennaService.js';
import { QueueService } from '@/core/QueueService.js';
import { NoteEntityService } from '@/core/entities/NoteEntityService.js';
import { UserEntityService } from '@/core/entities/UserEntityService.js';
import { ApRendererService } from '@/core/activitypub/ApRendererService.js';
import { ApDeliverManagerService } from '@/core/activitypub/ApDeliverManagerService.js';
import { normalizeSynonymousUri, synonymousUris } from '@/core/activitypub/misc/check-against-url.js';
import { RemoteUserResolveService } from '@/core/RemoteUserResolveService.js';
import { bindThis } from '@/decorators.js';
import { DB_MAX_NOTE_TEXT_LENGTH, UNREFERENCEABLE_NOTE_ID } from '@/const.js';
import { RoleService } from '@/core/RoleService.js';
import { SearchService } from '@/core/SearchService.js';
import { QueryService } from '@/core/QueryService.js';
import { FeaturedService } from '@/core/FeaturedService.js';
import { FanoutTimelineService } from '@/core/FanoutTimelineService.js';
import { UtilityService } from '@/core/UtilityService.js';
import { CustomEmojiService } from '@/core/CustomEmojiService.js';
import type { MiEmoji } from '@/models/Emoji.js';
import { UserBlockingService } from '@/core/UserBlockingService.js';
import { isReply } from '@/misc/is-reply.js';
import { trackPromise } from '@/misc/promise-tracker.js';
import { IdentifiableError } from '@/misc/identifiable-error.js';
import { CollapsedQueue } from '@/misc/collapsed-queue.js';
import { CacheService } from '@/core/CacheService.js';
import { isQuote, isRenote } from '@/misc/is-renote.js';
import { extractUrlsForKeyWordCheck } from '@/misc/extract-urls-for-keyword-check.js';

type NotificationType = 'reply' | 'renote' | 'quote' | 'mention';

class DeletedNoteIdError extends Error {}

class NotificationManager {
	private notifier: { id: MiUser['id']; };
	private note: MiNote;
	private queue: Map<MiLocalUser['id'], {
		target: MiLocalUser['id'];
		reason: NotificationType;
	}>;

	constructor(
		private mutingsRepository: MutingsRepository,
		private notificationService: NotificationService,
		private followingsRepository: FollowingsRepository,
		notifier: { id: MiUser['id']; },
		note: MiNote,
	) {
		this.notifier = notifier;
		this.note = note;
		this.queue = new Map();
	}

	@bindThis
	public push(notifiee: MiLocalUser['id'], reason: NotificationType) {
		// 自分自身へは通知しない
		if (this.notifier.id === notifiee) return;

		const exist = this.queue.get(notifiee);

		if (exist) {
			// 「メンションされているかつ返信されている」場合は、メンションとしての通知ではなく返信としての通知にする
			if (reason !== 'mention') {
				exist.reason = reason;
			}
		} else {
			this.queue.set(notifiee, {
				reason: reason,
				target: notifiee,
			});
		}
	}

	@bindThis
	public async notify() {
		if (this.queue.size === 0) {
			return;
		}

		let visibleUserIds: Set<MiUser['id']> | null;

		switch (this.note.visibility) {
			case 'public':
			case 'home':
				visibleUserIds = null;
				break;

			case 'specified':
				visibleUserIds = new Set(this.note.visibleUserIds);
				break;

			case 'followers': {
			// TODO: フォロワー限定ノートにフォロワーではない人がメンションされた場合通知されるのが正しい挙動なのか確認（一部に挙動の不一致がありそう）。現状は通知されるためフィルタしない
			// 	const targetUserIds = this.queue.map(x => x.target);
			// 	const followers = await this.followingsRepository.find({
			// 		where: {
			// 			followeeId: this.note.userId,
			// 			followerId: In(targetUserIds),
			// 			isFollowerHibernated: false,
			// 		},
			// 		select: ['followerId'],
			// 	});
			// 	visibleUserIds = new Set(followers.map(f => f.followerId));
				visibleUserIds = null;
				break;
			}

			default:
				visibleUserIds = new Set();
				break;
		}

		for (const x of this.queue.values()) {
			const isVisibleToTarget = visibleUserIds === null || visibleUserIds.has(x.target);

			if (!isVisibleToTarget) {
				continue;
			}

			if (x.reason === 'renote') {
				this.notificationService.createNotification(x.target, 'renote', {
					noteId: this.note.id,
					targetNoteId: this.note.renoteId!,
				}, this.notifier.id, this.note);
			} else {
				this.notificationService.createNotification(x.target, x.reason, {
					noteId: this.note.id,
				}, this.notifier.id, this.note);
			}
		}
	}
}

type MinimumUser = {
	id: MiUser['id'];
	host: MiUser['host'];
	username: MiUser['username'];
	uri: MiUser['uri'];
};

type Option = {
	createdAt?: Date | null;
	name?: string | null;
	text?: string | null;
	reply?: MiNote | null;
	renote?: MiNote | null;
	files?: MiDriveFile[] | null;
	poll?: IPoll | null;
	localOnly?: boolean | null;
	anonymouslySendToUser?: MinimumUser | null;
	anonymousChannelUsername?: string | null;
	reactionAcceptance?: MiNote['reactionAcceptance'];
	cw?: string | null;
	visibility?: string;
	visibleUsers?: MinimumUser[] | null;
	channel?: MiChannel | null;
	apMentions?: MinimumUser[] | null;
	apMentionRawCount?: number | null;
	apHashtags?: string[] | null;
	apEmojis?: Record<string, MiEmoji['id']> | null;
	uri?: string | null;
	url?: string | null;
	replyFormerId?: MiNote['id'] | null;
	renoteFormerId?: MiNote['id'] | null;
	unresolvedReplyUri?: string | null;
	unresolvedRenoteUri?: string | null;
	unlinkableReply?: boolean;
	unlinkableRenote?: boolean;
	app?: MiApp | null;
};

@Injectable()
export class NoteCreateService implements OnApplicationShutdown {
	#shutdownController = new AbortController();
	private updateNotesCountQueue: CollapsedQueue<MiNote['id'], number>;

	constructor(
		@Inject(DI.config)
		private config: Config,

		@Inject(DI.meta)
		private meta: MiMeta,

		@Inject(DI.db)
		private db: DataSource,

		@Inject(DI.redisForTimelines)
		private redisForTimelines: Redis.Redis,

		@Inject(DI.usersRepository)
		private usersRepository: UsersRepository,

		@Inject(DI.notesRepository)
		private notesRepository: NotesRepository,

		@Inject(DI.mutingsRepository)
		private mutingsRepository: MutingsRepository,

		@Inject(DI.instancesRepository)
		private instancesRepository: InstancesRepository,

		@Inject(DI.userProfilesRepository)
		private userProfilesRepository: UserProfilesRepository,

		@Inject(DI.userListMembershipsRepository)
		private userListMembershipsRepository: UserListMembershipsRepository,

		@Inject(DI.channelsRepository)
		private channelsRepository: ChannelsRepository,

		@Inject(DI.channelAnonymousSaltsRepository)
		private channelAnonymousSaltsRepository: ChannelAnonymousSaltsRepository,

		@Inject(DI.noteThreadMutingsRepository)
		private noteThreadMutingsRepository: NoteThreadMutingsRepository,

		@Inject(DI.followingsRepository)
		private followingsRepository: FollowingsRepository,

		@Inject(DI.channelFollowingsRepository)
		private channelFollowingsRepository: ChannelFollowingsRepository,

		@Inject(DI.blockingsRepository)
		private blockingsRepository: BlockingsRepository,

		@Inject(DI.driveFilesRepository)
		private driveFilesRepository: DriveFilesRepository,

		private userEntityService: UserEntityService,
		private noteEntityService: NoteEntityService,
		private circulationService: CirculationService,
		private idService: IdService,
		private globalEventService: GlobalEventService,
		private queueService: QueueService,
		private fanoutTimelineService: FanoutTimelineService,
		private notificationService: NotificationService,
		private relayService: RelayService,
		private federatedInstanceService: FederatedInstanceService,
		private hashtagService: HashtagService,
		private antennaService: AntennaService,
		private webhookService: UserWebhookService,
		private featuredService: FeaturedService,
		private remoteUserResolveService: RemoteUserResolveService,
		private apDeliverManagerService: ApDeliverManagerService,
		private apRendererService: ApRendererService,
		private roleService: RoleService,
		private searchService: SearchService,
		private notesChart: NotesChart,
		private perUserNotesChart: PerUserNotesChart,
		private activeUsersChart: ActiveUsersChart,
		private instanceChart: InstanceChart,
		private utilityService: UtilityService,
		private customEmojiService: CustomEmojiService,
		private userBlockingService: UserBlockingService,
		private cacheService: CacheService,
		private queryService: QueryService,
	) {
		this.updateNotesCountQueue = new CollapsedQueue(process.env.NODE_ENV !== 'test' ? 60 * 1000 * 5 : 0, this.collapseNotesCount, this.performUpdateNotesCount);
	}

	@bindThis
	public async fetchAndCreate(user: {
		id: MiUser['id'];
		username: MiUser['username'];
		host: MiUser['host'];
		isBot: MiUser['isBot'];
		isCat: MiUser['isCat'];
	}, data: {
		createdAt: Date;
		replyId: MiNote['id'] | null;
		renoteId: MiNote['id'] | null;
		anonymouslySendToUserId: MiUser['id'] | null;
		fileIds: MiDriveFile['id'][];
		text: string | null;
		cw: string | null;
		visibility: string;
		visibleUserIds: MiUser['id'][];
		channelId: MiChannel['id'] | null;
		localOnly: boolean;
		reactionAcceptance: MiNote['reactionAcceptance'];
		poll: IPoll | null;
		apMentions?: MinimumUser[] | null;
		apHashtags?: string[] | null;
		apEmojis?: Record<string, MiEmoji['id']> | null;
	}): Promise<MiNote> {
		const visibleUsers = data.visibleUserIds.length > 0 ? await this.usersRepository.findBy({
			id: In(data.visibleUserIds),
		}) : [];

		let files: MiDriveFile[] = [];
		if (data.fileIds.length > 0) {
			files = await this.driveFilesRepository.createQueryBuilder('file')
				.where('file.userId = :userId AND file.id IN (:...fileIds)', {
					userId: user.id,
					fileIds: data.fileIds,
				})
				.orderBy('array_position(ARRAY[:...fileIds], "id"::text)')
				.setParameters({ fileIds: data.fileIds })
				.getMany();

			if (files.length !== data.fileIds.length) {
				throw new IdentifiableError('801c046c-5bf5-4234-ad2b-e78fc20a2ac7', 'No such file');
			}
		}

		let renote: MiNote | null = null;
		if (data.renoteId != null) {
			// Fetch renote to note
			renote = await this.notesRepository.findOne({
				where: { id: data.renoteId },
				relations: {
					user: true,
				},
			});
			if (renote != null) await this.queryService.attachReplyAndRenote([renote]);

			if (renote == null) {
				throw new IdentifiableError('53983c56-e163-45a6-942f-4ddc485d4290', 'No such renote target');
			} else if (isRenote(renote) && !isQuote(renote)) {
				throw new IdentifiableError('bde24c37-121f-4e7d-980d-cec52f599f02', 'Cannot renote pure renote');
			}

			// Check blocking
			if (renote.userId !== user.id && !renote.anonymouslySendToUserId && !renote.anonymousChannelUsername) {
				const blockExist = await this.blockingsRepository.exists({
					where: {
						blockerId: renote.userId,
						blockeeId: user.id,
					},
				});
				if (blockExist) {
					throw new IdentifiableError('2b4fe776-4414-4a2d-ae39-f3418b8fd4d3', 'You have been blocked by the user');
				}
			}

			if (renote.visibility === 'followers' && renote.userId !== user.id) {
				// 他人のfollowers noteはreject
				throw new IdentifiableError('90b9d6f0-893a-4fef-b0f1-e9a33989f71a', 'Renote target visibility');
			} else if (renote.visibility === 'specified') {
				// specified / direct noteはreject
				throw new IdentifiableError('48d7a997-da5c-4716-b3c3-92db3f37bf7d', 'Renote target visibility');
			}

			if (renote.channelId && renote.channelId !== data.channelId) {
				// チャンネルのノートに対しリノート要求がきたとき、チャンネル外へのリノート可否をチェック
				// リノートのユースケースのうち、チャンネル内→チャンネル外は少数だと考えられるため、JOINはせず必要な時に都度取得する
				const renoteChannel = await this.channelsRepository.findOneBy({ id: renote.channelId });
				if (renoteChannel == null) {
					// リノートしたいノートが書き込まれているチャンネルが無い
					throw new IdentifiableError('b060f9a6-8909-4080-9e0b-94d9fa6f6a77', 'No such channel');
				} else if (!renoteChannel.allowRenoteToExternal) {
					// リノート作成のリクエストだが、対象チャンネルがリノート禁止だった場合
					throw new IdentifiableError('7e435f4a-780d-4cfc-a15a-42519bd6fb67', 'Channel does not allow renote to external');
				}
			}
		}

		let reply: MiNote | null = null;
		if (data.replyId != null) {
			// Fetch reply
			reply = await this.notesRepository.findOne({
				where: { id: data.replyId },
				relations: { user: true },
			});

			if (reply == null) {
				throw new IdentifiableError('60142edb-1519-408e-926d-4f108d27bee0', 'No such reply target');
			} else if (isRenote(reply) && !isQuote(reply)) {
				throw new IdentifiableError('f089e4e2-c0e7-4f60-8a23-e5a6bf786b36', 'Cannot reply to pure renote');
			} else if (!(await this.noteEntityService.isVisibleForMe(reply, user.id))) {
				throw new IdentifiableError('11cd37b3-a411-4f77-8633-c580ce6a8dce', 'No such reply target');
			} else if (reply.visibility === 'specified' && data.visibility !== 'specified') {
				throw new IdentifiableError('ced780a1-2012-4caf-bc7e-a95a291294cb', 'Cannot reply to specified note with different visibility');
			}

			// Check blocking
			if (reply.userId !== user.id && !reply.anonymouslySendToUserId && !reply.anonymousChannelUsername) {
				const blockExist = await this.blockingsRepository.exists({
					where: {
						blockerId: reply.userId,
						blockeeId: user.id,
					},
				});
				if (blockExist) {
					throw new IdentifiableError('b0df6025-f2e8-44b4-a26a-17ad99104612', 'You have been blocked by the user');
				}
			}
		}

		let anonymouslySendToUser: MiUser | null = null;
		if (data.anonymouslySendToUserId != null) {
			anonymouslySendToUser = await this.usersRepository.findOneBy({ id: data.anonymouslySendToUserId });

			if (anonymouslySendToUser == null) {
				throw new IdentifiableError('60142edb-1519-408e-926d-4f108d27bee0', 'No such reply target');
			}

			if (anonymouslySendToUser.id !== user.id) {
				const blockExist = await this.blockingsRepository.exists({
					where: {
						blockerId: anonymouslySendToUser.id,
						blockeeId: user.id,
					},
				});
				if (blockExist) {
					throw new IdentifiableError('b0df6025-f2e8-44b4-a26a-17ad99104612', 'You have been blocked by the user');
				}
			}
		}

		if (data.poll) {
			if (data.poll.expiresAt != null) {
				if (data.poll.expiresAt.getTime() < Date.now()) {
					throw new IdentifiableError('0c11c11e-0c8d-48e7-822c-76ccef660068', 'Poll expiration must be future time');
				}
			}
		}

		const channelId = reply?.channelId ?? data.channelId;
		let channel: MiChannel | null = null;
		if (channelId != null) {
			channel = await this.channelsRepository.findOneBy({ id: channelId, isArchived: false });

			if (channel == null) {
				throw new IdentifiableError('bfa3905b-25f5-4894-b430-da331a490e4b', 'No such channel');
			}
		}

		return this.create(user, {
			createdAt: data.createdAt,
			files: files,
			poll: data.poll,
			text: data.text,
			reply,
			renote,
			cw: data.cw,
			localOnly: data.localOnly,
			reactionAcceptance: data.reactionAcceptance,
			visibility: data.visibility,
			visibleUsers,
			channel,
			anonymouslySendToUser,
			apMentions: data.apMentions,
			apHashtags: data.apHashtags,
			apEmojis: data.apEmojis,
		});
	}

	@bindThis
	public async create(user: {
		id: MiUser['id'];
		username: MiUser['username'];
		host: MiUser['host'];
		isBot: MiUser['isBot'];
		isCat: MiUser['isCat'];
	}, data: Option, silent = false): Promise<MiNote> {
		let localOnlyAllowed = false;
		if (data.anonymouslySendToUser) {
			localOnlyAllowed = true;
			data.files = null; // file オブジェクトを照会すると送信元を特定できるため
			data.localOnly = true;
			data.visibility = 'public';
			data.visibleUsers = null;
			data.channel = null;
			if (data.anonymouslySendToUser.host != null) {
				throw new Error('anonymouslySendToUser.host must be null');
			}
			if (user.host != null) {
				throw new Error('user.host must be null');
			}
			if (!data.text || !data.text.startsWith(`@${data.anonymouslySendToUser.username} `)) {
				throw new Error('text must start with `@username `');
			}
		}

		// チャンネル外にリプライしたら対象のスコープに合わせる
		// (クライアントサイドでやっても良い処理だと思うけどとりあえずサーバーサイドで)
		if (data.reply && data.channel && data.reply.channelId !== data.channel.id) {
			if (data.reply.channelId) {
				data.channel = await this.channelsRepository.findOneBy({ id: data.reply.channelId });
			} else {
				data.channel = null;
			}
		}

		// チャンネル内にリプライしたら対象のスコープに合わせる
		// (クライアントサイドでやっても良い処理だと思うけどとりあえずサーバーサイドで)
		if (data.reply && (data.channel == null) && data.reply.channelId) {
			data.channel = await this.channelsRepository.findOneBy({ id: data.reply.channelId });
		}

		if (data.createdAt == null) data.createdAt = new Date();
		if (data.visibility == null) data.visibility = 'public';
		if (data.localOnly == null) data.localOnly = false;
		if (data.channel != null) {
			localOnlyAllowed = true;
			data.visibility = 'public';
			data.visibleUsers = [];
			data.localOnly = true;
		}

		if (data.channel?.anonymousStrategy && data.anonymousChannelUsername == null) {
			data.anonymousChannelUsername = await this.genAnonymousChannelUsername(data.channel, user.id, data.createdAt);
		}

		if (data.visibility === 'public' && data.channel == null) {
			const sensitiveWords = this.meta.sensitiveWords;
			const sensitiveWordsTarget = data.cw ?? data.text ?? '';
			if (sensitiveWords.length > 0 && this.utilityService.isKeyWordIncluded([sensitiveWordsTarget, ...extractUrlsForKeyWordCheck(sensitiveWordsTarget)].join('\n'), sensitiveWords)) {
				data.visibility = 'home';
			} else if ((await this.roleService.getUserPolicies(user.id)).canPublicNote === false) {
				data.visibility = 'home';
			}
		}

		if (data.channel?.requirePublicWriteAccess && !(await this.roleService.getUserPolicies(user.id)).canPublicNote) {
			throw new Error('channel requires public write access');
		}

		if (data.anonymousChannelUsername) {
			data.files = null; // file オブジェクトを照会すると送信元を特定できるため
		}

		const hasProhibitedWords = this.checkProhibitedWordsContain({
			cw: data.cw,
			text: data.text,
			pollChoices: data.poll?.choices,
		}, this.meta.prohibitedWords);

		if (hasProhibitedWords) {
			throw new IdentifiableError('689ee33f-f97c-479a-ac49-1b9f8140af99', 'Note contains prohibited words');
		}

		const inSilencedInstance = this.utilityService.isSilencedHost(this.meta.silencedHosts, user.host);

		if (data.visibility === 'public' && inSilencedInstance && user.host !== null) {
			data.visibility = 'home';
		}

		if (data.renote) {
			switch (data.renote.visibility) {
				case 'public':
					// public noteは無条件にrenote可能
					break;
				case 'home':
					// home noteはhome以下にrenote可能
					if (data.visibility === 'public') {
						data.visibility = 'home';
					}
					break;
				case 'followers':
					// 他人のfollowers noteはreject
					if (data.renote.userId !== user.id) {
						throw new IdentifiableError('90b9d6f0-893a-4fef-b0f1-e9a33989f71a', 'Renote target is not public or home');
					}

					// followers noteはfollowers以下にrenote可能
					if (data.visibility === 'public' || data.visibility === 'home') {
						data.visibility = 'followers';
					}
					break;
				case 'specified':
					// specified / direct noteはreject
					throw new IdentifiableError('48d7a997-da5c-4716-b3c3-92db3f37bf7d', 'Renote target is not public or home');
			}
		}

		// Check blocking
		if (this.isRenote(data) && !this.isQuote(data)) {
			if (data.renote.userHost === null) {
				if (data.renote.userId !== user.id) {
					const blocked = await this.userBlockingService.checkBlocked(data.renote.userId, user.id);
					if (blocked) {
						throw new Error('blocked');
					}
				}
			}
		}

		if (data.reply) {
			switch (data.reply.visibility) {
				case 'public':
					// public noteは無条件にreply可能
					break;
				case 'home':
					// home noteはhome以下にreply可能
					if (data.visibility === 'public') {
						data.visibility = 'home';
					}
					break;
				case 'followers':
					// followers noteはfollowers以下にreply可能
					if (data.visibility === 'public' || data.visibility === 'home') {
						data.visibility = 'followers';
					}
					break;
				case 'specified':
					// specified / direct noteはspecifiedのみreply可能
					if (data.visibility !== 'specified') {
						data.visibility = 'specified';
					}
					break;
			}
		}

		if (data.localOnly && data.visibility === 'specified') {
			throw new Error('Cannot set visibility to specified when localOnly is true');
		}

		if (data.localOnly && !localOnlyAllowed) {
			throw new Error('Cannot set localOnly to true when it is not necessary');
		}

		if (data.text) {
			if (data.text.length > DB_MAX_NOTE_TEXT_LENGTH) {
				data.text = data.text.slice(0, DB_MAX_NOTE_TEXT_LENGTH);
			}
			data.text = data.text.trim();
			if (!data.text) {
				data.text = null;
			}
		} else {
			data.text = null;
		}

		if (data.text == null && data.files == null && data.poll == null && data.renote == null && data.renoteFormerId == null && data.unresolvedRenoteUri == null && !data.unlinkableRenote) {
			throw new Error('text or files or poll or renote is required');
		}

		let tags = data.apHashtags;
		let emojis = data.apEmojis;
		let mentionedUsers = data.apMentions;

		// Parse MFM if needed
		if (!tags || !emojis || !mentionedUsers) {
			const tokens = (data.text ? mfm.parse(data.text)! : []);
			const cwTokens = data.cw ? mfm.parse(data.cw)! : [];
			const choiceTokens = data.poll && data.poll.choices
				? concat(data.poll.choices.map(choice => mfm.parse(choice)!))
				: [];

			const combinedTokens = tokens.concat(cwTokens).concat(choiceTokens);

			tags = data.apHashtags ?? extractHashtags(combinedTokens);

			emojis = data.apEmojis ?? await this.customEmojiService.resolveEmojiCodes(user.id, extractCustomEmojisFromMfm(combinedTokens));

			mentionedUsers = data.apMentions ?? (await this.extractMentionedUsers(user, combinedTokens));
		}

		// if the host is media-silenced, custom emojis are not allowed
		if (this.utilityService.isMediaSilencedHost(this.meta.mediaSilencedHosts, user.host)) emojis = {};

		tags = tags.filter(tag => Array.from(tag).length <= 128).splice(0, 32);

		if (data.reply && (user.id !== data.reply.userId) && !mentionedUsers.some(u => u.id === data.reply!.userId)) {
			mentionedUsers.push(await this.usersRepository.findOneByOrFail({ id: data.reply!.userId }));
		}

		if (data.visibility === 'specified') {
			if (data.visibleUsers == null) throw new Error('invalid param');

			for (const u of data.visibleUsers) {
				if (!mentionedUsers.some(x => x.id === u.id)) {
					mentionedUsers.push(u);
				}
			}

			if (data.reply && !data.visibleUsers.some(x => x.id === data.reply!.userId)) {
				data.visibleUsers.push(await this.usersRepository.findOneByOrFail({ id: data.reply!.userId }));
			}
		}

		const effectiveMentionCount = Math.max(mentionedUsers.length, data.apMentionRawCount ?? 0);
		if (effectiveMentionCount > 0 && effectiveMentionCount > (await this.roleService.getUserPolicies(user.id)).mentionLimit) {
			throw new IdentifiableError('9f466dab-c856-48cd-9e65-ff90ff750580', 'Note contains too many mentions');
		}

		if (data.anonymouslySendToUser && data.visibility !== 'public') {
			throw new Error('cannot send anonymously to non-public note');
		}

		const { note, waitingParentUris } = await this.insertNote(user, data, tags, emojis, mentionedUsers);

		setImmediate('post created', { signal: this.#shutdownController.signal }).then(
			() => this.postNoteCreated(note, user, data, silent, tags!, mentionedUsers!, waitingParentUris),
			() => { /* aborted, ignore this */ },
		);

		return note;
	}

	@bindThis
	private async genNoteId(data: Option, generated: Set<MiNote['id']>): Promise<MiNote['id']> {
		const time = data.createdAt?.getTime();
		if (time != null && !this.idService.isSafeT(time)) {
			throw new IdentifiableError('d450b8a9-48e4-4dab-ae36-f4db763fda7c', 'invalid Note: published timestamp is malformed');
		}

		const parentIds = [data.reply?.id, data.renote?.id, data.replyFormerId, data.renoteFormerId]
			.filter((parentId): parentId is MiNote['id'] => parentId != null);
		const id = this.idService.gen(time);
		if (generated.has(id)) throw new Error('Failed to generate a note id that was not deleted');
		generated.add(id);

		const ties = parentIds.filter(parentId => parentId >= id && this.idService.isSameTime(parentId, id));
		if (ties.length > 0) {
			const after = ties.reduce((a, b) => (a > b ? a : b));
			const [{ maxId }]: { maxId: MiNote['id'] | null }[] = await this.db.query(
				'SELECT GREATEST((SELECT max("id") FROM "note" WHERE "id" > $1 AND "id" <= $2), (SELECT max("id") FROM "deleted_note" WHERE "id" > $1 AND "id" <= $2)) AS "maxId"',
				[after, this.idService.lastWithinTime(after)],
			);
			const successor = this.idService.successorWithinTime(maxId ?? after);
			if (successor != null) return successor;
		}

		return id;
	}

	@bindThis
	private parentIdOf(id: MiNote['id'], parent: MiNote | null | undefined, formerId: MiNote['id'] | null | undefined, unresolvedUri: string | null | undefined, unlinkable: boolean | undefined): MiNote['id'] | null {
		const parentId = parent?.id ?? formerId ?? null;
		if (parentId != null) return id > parentId ? parentId : UNREFERENCEABLE_NOTE_ID;
		return unresolvedUri != null || unlinkable ? UNREFERENCEABLE_NOTE_ID : null;
	}

	@bindThis
	private uriOf(note: MiNote): string | null {
		return note.userHost == null ? `${this.config.url}/notes/${note.id}` : note.uri;
	}

	@bindThis
	public pendingUriOf(uri: string): string | null {
		if (!/^https?:/.test(uri) || uri.includes('#')) return null;
		const normalized = normalizeSynonymousUri(uri);
		if (normalized == null || normalized.length > 512 || this.utilityService.isSynonymousUriLocal(uri)) return null;
		return normalized;
	}

	@bindThis
	private async isFormerParent(transactionalEntityManager: EntityManager, parent: MiNote): Promise<boolean> {
		if (parent.uri == null) return await isDeletedNote(transactionalEntityManager, parent.id);
		const rows: unknown[] = await transactionalEntityManager.query('SELECT 1 FROM "note_uri" WHERE "uri" = $1 AND "noteId" = $2', [parent.uri, parent.id]);
		return rows.length > 0;
	}

	@bindThis
	private async isPrimaryKeyViolation(e: unknown): Promise<boolean> {
		if (!(e instanceof QueryFailedError) || !isDuplicateKeyValueError(e)) return false;
		const constraints: unknown[] = await this.db.query(
			'SELECT 1 FROM "pg_constraint" c JOIN "pg_namespace" n ON n."oid" = c."connamespace" WHERE n."nspname" = $1 AND c."conname" = $2 AND c."contype" = \'p\'',
			[e.driverError.schema, e.driverError.constraint],
		);
		return constraints.length > 0;
	}

	@bindThis
	private async insertNote(user: { id: MiUser['id']; host: MiUser['host']; }, data: Option, tags: string[], emojis: Record<string, MiEmoji['id']>, mentionedUsers: MinimumUser[]): Promise<{ note: MiNote; waitingParentUris: string[] }> {
		const generated = new Set<MiNote['id']>();
		for (;;) {
			const inserted = await this.tryInsertNote(await this.genNoteId(data, generated), user, data, tags, emojis, mentionedUsers);
			if (inserted != null) return inserted;
		}
	}

	@bindThis
	private async tryInsertNote(id: MiNote['id'], user: { id: MiUser['id']; host: MiUser['host']; }, data: Option, tags: string[], emojis: Record<string, MiEmoji['id']>, mentionedUsers: MinimumUser[]): Promise<{ note: MiNote; waitingParentUris: string[] } | null> {
		const replyId = this.parentIdOf(id, data.reply, data.replyFormerId, data.unresolvedReplyUri, data.unlinkableReply);
		const renoteId = this.parentIdOf(id, data.renote, data.renoteFormerId, data.unresolvedRenoteUri, data.unlinkableRenote);

		const insert = new MiNote({
			id,
			fileIds: data.files ? data.files.map(file => file.id) : [],
			replyId,
			renoteId,
			channelId: data.channel ? data.channel.id : null,
			threadId: null,
			anonymouslySendToUserId: data.anonymouslySendToUser ? data.anonymouslySendToUser.id : null,
			anonymousChannelUsername: data.anonymousChannelUsername ?? null,
			name: data.name,
			text: data.text,
			hasPoll: data.poll != null,
			cw: data.cw ?? null,
			tags: tags.map(tag => normalizeTag(tag)),
			emojis: Object.keys(emojis),
			emojiIds: emojis,
			userId: user.id,
			localOnly: data.localOnly!,
			reactionAcceptance: data.reactionAcceptance ?? null,
			visibility: data.visibility as any,
			visibleUserIds: data.visibility === 'specified'
				? data.visibleUsers
					? data.visibleUsers.map(u => u.id)
					: []
				: [],

			attachedFileTypes: data.files ? data.files.map(file => file.type) : [],

			// 以下非正規化データ
			replyUserId: data.reply ? data.reply.userId : null,
			replyUserHost: data.reply ? data.reply.userHost : null,
			renoteUserId: data.renote ? data.renote.userId : null,
			renoteUserHost: data.renote ? data.renote.userHost : null,
			renoteChannelId: data.renote ? data.renote.channelId : null,
			userHost: user.host,
		});

		if (data.uri != null) insert.uri = data.uri;
		if (data.url != null) insert.url = data.url;

		// Append mentions data
		if (mentionedUsers.length > 0) {
			insert.mentions = mentionedUsers.map(u => u.id);
			const profiles = await this.userProfilesRepository.findBy({ userId: In(insert.mentions) });
			insert.mentionedRemoteUsers = JSON.stringify(mentionedUsers.filter(u => this.userEntityService.isRemoteUser(u)).map(u => {
				const profile = profiles.find(p => p.userId === u.id);
				const url = profile != null ? profile.url : null;
				return {
					uri: u.uri,
					url: url ?? undefined,
					username: u.username,
					host: u.host,
				} as IMentionedRemoteUsers[0];
			}));
		}

		const linkedParents = new Map<MiNote['id'], MiNote>();
		for (const parent of [data.reply, data.renote]) {
			if (parent != null && (parent.id === replyId || parent.id === renoteId)) linkedParents.set(parent.id, parent);
		}
		let unresolvedReplyUri = data.unresolvedReplyUri ?? null;
		let unresolvedRenoteUri = data.unresolvedRenoteUri ?? null;
		const waitingParentUris: string[] = [];

		const lowersNoteIdFloor = user.host != null && insert.id < user.id;
		const userIds = unique([user.id, insert.anonymouslySendToUserId].filter(id => id != null)).sort();
		let failedInsertion: unknown = null;

		// 投稿を作成
		try {
			// Start transaction
			await this.db.transaction('READ COMMITTED', async transactionalEntityManager => {
				for (const userId of userIds) {
					const users: unknown[] = await transactionalEntityManager.query('SELECT 1 FROM "user" WHERE "id" = $1 FOR KEY SHARE', [userId]);
					if (users.length === 0 && userId === user.id) throw new IdentifiableError('e3e4eb00-3a45-49d7-bf8d-959a02f5d2eb', 'No such user');
					if (users.length === 0) throw new IdentifiableError('60142edb-1519-408e-926d-4f108d27bee0', 'No such reply target');
				}

				const lockedParents = new Map<MiNote['id'], LockedNote>();
				let formerReplyId = data.replyFormerId != null && insert.replyId === data.replyFormerId ? data.replyFormerId : null;
				let siblingIds = formerReplyId != null ? await findSiblingIds(transactionalEntityManager, formerReplyId, formerReplyId, []) : [];
				let sibling: LockedNote | undefined;
				const lockSiblingsBefore = async (bound: MiNote['id'] | null) => {
					while (formerReplyId != null && sibling == null && siblingIds.length > 0 && (bound == null || siblingIds[0] < bound)) {
						const siblingId = siblingIds[0];
						siblingIds.shift();
						sibling = (await lockNoteRowsInIdOrder(transactionalEntityManager, [siblingId], 'KEY SHARE')).at(0);
						if (sibling == null && siblingIds.length === 0) siblingIds = await findSiblingIds(transactionalEntityManager, formerReplyId, siblingId, []);
					}
				};
				for (const parent of [...linkedParents.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
					await lockSiblingsBefore(parent.id);
					const locked = (await lockNoteRowsInIdOrder(transactionalEntityManager, [parent.id], 'KEY SHARE')).at(0);
					if (locked != null) {
						lockedParents.set(parent.id, locked);
					} else if (await this.isFormerParent(transactionalEntityManager, parent)) {
						if (insert.replyId === parent.id) {
							formerReplyId = parent.id;
							siblingIds = await findSiblingIds(transactionalEntityManager, parent.id, parent.id, []);
						}
					} else {
						if (insert.replyId === parent.id) {
							insert.replyId = UNREFERENCEABLE_NOTE_ID;
							unresolvedReplyUri = parent.uri;
						}
						if (insert.renoteId === parent.id) {
							insert.renoteId = UNREFERENCEABLE_NOTE_ID;
							unresolvedRenoteUri = parent.uri;
						}
					}
				}
				await lockSiblingsBefore(null);

				const replyParent = insert.replyId != null ? lockedParents.get(insert.replyId) : undefined;
				if (replyParent != null) {
					insert.threadId = replyParent.threadId ?? replyParent.id;
				} else if (formerReplyId != null) {
					insert.threadId = sibling?.threadId ?? formerReplyId;
				}

				const relations: Partial<MiNoteRelation>[] = [];
				if (insert.replyId != null && insert.replyId !== UNREFERENCEABLE_NOTE_ID) {
					relations.push({ childId: insert.id, parentId: insert.replyId, kind: 0 });
				}
				if (insert.renoteId != null && insert.renoteId !== UNREFERENCEABLE_NOTE_ID && isRenote(insert)) {
					const renoteParent = lockedParents.get(insert.renoteId);
					relations.push({
						childId: insert.id,
						parentId: insert.renoteId,
						kind: isQuote(insert) ? 1 : 2,
						parentReplyUserId: renoteParent?.replyUserId ?? null,
						parentReplyUserHost: renoteParent?.replyUserHost ?? null,
						parentRenoteUserId: renoteParent?.renoteUserId ?? null,
						parentRenoteUserHost: renoteParent?.renoteUserHost ?? null,
					});
				}

				const pendings: MiNotePendingParent[] = [];
				const replyPendingUri = unresolvedReplyUri != null ? this.pendingUriOf(unresolvedReplyUri) : null;
				if (replyPendingUri != null) {
					pendings.push({ parentUri: replyPendingUri, childId: insert.id, kind: 0 });
				}
				const renotePendingUri = unresolvedRenoteUri != null ? this.pendingUriOf(unresolvedRenoteUri) : null;
				if (renotePendingUri != null && isRenote(insert)) {
					pendings.push({ parentUri: renotePendingUri, childId: insert.id, kind: isQuote(insert) ? 1 : 2 });
				}

				const unlinkedReplyId = insert.replyId === UNREFERENCEABLE_NOTE_ID ? data.reply?.id ?? data.replyFormerId ?? null : null;
				const unlinkedRenoteId = insert.renoteId === UNREFERENCEABLE_NOTE_ID ? data.renote?.id ?? data.renoteFormerId ?? null : null;
				const unlinkedReplyUri = insert.replyId === UNREFERENCEABLE_NOTE_ID && data.reply != null ? this.uriOf(data.reply) : null;
				const unlinkedRenoteUri = insert.renoteId === UNREFERENCEABLE_NOTE_ID && data.renote != null ? this.uriOf(data.renote) : null;

				try {
					await transactionalEntityManager.insert(MiNote, insert);
				} catch (err) {
					failedInsertion = err;
					throw err;
				}

				if (await isDeletedNote(transactionalEntityManager, insert.id)) throw new DeletedNoteIdError();

				if (lowersNoteIdFloor) {
					await transactionalEntityManager.query(
						'UPDATE "user" SET "noteIdFloor" = $2 WHERE "id" = $1 AND COALESCE("noteIdFloor", "id") > $2',
						[user.id, insert.id],
					);
				}

				if (insert.hasPoll) {
					const poll = new MiPoll({
						noteId: insert.id,
						choices: data.poll!.choices,
						expiresAt: data.poll!.expiresAt,
						multiple: data.poll!.multiple,
						votes: new Array(data.poll!.choices.length).fill(0),
						noteVisibility: insert.visibility,
						userId: user.id,
						userHost: user.host,
						channelId: insert.channelId,
					});

					await transactionalEntityManager.insert(MiPoll, poll);
				}

				if (relations.length > 0) {
					await transactionalEntityManager.insert(MiNoteRelation, relations);
				}

				if (insert.uri != null) {
					await transactionalEntityManager.insert(MiNoteUri, { uri: insert.uri, noteId: insert.id });
				}

				if (pendings.length > 0) {
					await transactionalEntityManager.insert(MiNotePendingParent, pendings);
					waitingParentUris.push(...pendings.map(pending => pending.parentUri));
				}

				if (user.host == null && (unlinkedReplyId != null || unlinkedRenoteId != null)) {
					await transactionalEntityManager.insert(MiNoteUnlinkedRelation, { noteId: insert.id, replyId: unlinkedReplyId, renoteId: unlinkedRenoteId, replyUri: unlinkedReplyUri, renoteUri: unlinkedRenoteUri });
				}
			});

			return {
				note: {
					...insert,
					reply: data.reply != null && insert.replyId === data.reply.id ? data.reply : null,
					renote: data.renote != null && insert.renoteId === data.renote.id ? data.renote : null,
				},
				waitingParentUris,
			};
		} catch (e) {
			if (e instanceof DeletedNoteIdError || (e === failedInsertion && await this.isPrimaryKeyViolation(e))) return null;

			// duplicate key error
			if (isDuplicateKeyValueError(e)) {
				const err = new Error('Duplicated note');
				err.name = 'duplicated';
				throw err;
			}

			console.error(e);

			throw e;
		}
	}

	@bindThis
	private async joinPendingChildren(parent: MiNote) {
		const parentUri = parent.uri != null ? this.pendingUriOf(parent.uri) : null;
		if (parentUri == null) return;

		const waiting: PendingChild[] = await this.db.query(
			'SELECT "childId", "kind" FROM "note_pending_parent" WHERE "parentUri" = $1',
			[parentUri],
		);
		if (waiting.length === 0) return;

		await joinChildrenToParent(this.db, this.idService, parent, parentUri, waiting);
	}

	@bindThis
	private async joinWaitingParent(parentUri: string) {
		if (this.pendingUriOf(parentUri) == null) return;

		const uriRows: { noteId: MiNote['id'] }[] = await this.db.query('SELECT "noteId" FROM "note_uri" WHERE "uri" = ANY($1)', [synonymousUris(parentUri)]);

		for (const uriRow of uriRows) {
			const parent = await this.notesRepository.findOneBy({ id: uriRow.noteId });
			if (parent != null) await this.joinPendingChildren(parent);
		}
	}

	@bindThis
	private async postNoteCreated(note: MiNote, user: {
		id: MiUser['id'];
		username: MiUser['username'];
		host: MiUser['host'];
		isBot: MiUser['isBot'];
	}, data: Option, silent: boolean, tags: string[], mentionedUsers: MinimumUser[], waitingParentUris: string[]) {
		try {
			await this.joinPendingChildren(note);
			for (const parentUri of unique(waitingParentUris)) {
				await this.joinWaitingParent(parentUri);
			}
		} catch (e) {
			console.error(e);
		}

		const reply = data.reply != null && note.replyId === data.reply.id ? data.reply : null;
		const renote = data.renote != null && note.renoteId === data.renote.id ? data.renote : null;

		this.notesChart.update(note, true);
		if (note.visibility !== 'specified' && (this.meta.enableChartsForRemoteUser || (user.host == null)) && !note.anonymouslySendToUserId && !note.anonymousChannelUsername) {
			this.perUserNotesChart.update(user, note, true);
		}

		// Register host
		if (this.meta.enableStatsForFederatedInstances) {
			if (this.userEntityService.isRemoteUser(user)) {
				this.federatedInstanceService.fetchOrRegister(user.host).then(async i => {
					this.updateNotesCountQueue.enqueue(i.id, 1);
					if (this.meta.enableChartsForFederatedInstances) {
						this.instanceChart.updateNote(i.host, note, true);
					}
				});
			}
		}

		// ハッシュタグ更新
		if (data.visibility === 'public' || data.visibility === 'home') {
			this.hashtagService.updateHashtags(user, tags);
		}

		// Increment notes count (user)
		if (!note.anonymouslySendToUserId && !note.anonymousChannelUsername) {
			this.incNotesCountOfUser(user);
		}

		this.pushToTl(note, user);

		const matchedAntennas = this.antennaService.addNoteToAntennas({
			...note,
			channel: data.channel ?? null,
		}, user);

		if (reply) {
			this.saveReply(reply, note);
		}

		if (note.replyId == null && note.anonymouslySendToUserId == null && note.anonymousChannelUsername == null) {
			// TODO: キャッシュ
			this.followingsRepository.findBy({
				followeeId: user.id,
				notify: 'normal',
			}).then(async followings => {
				if (note.visibility !== 'specified') {
					const isPureRenote = isRenote(note) && !isQuote(note);
					for (const following of followings) {
						let isRenoteMuted = false;
						if (isPureRenote) {
							const userIdsWhoMeMutingRenotes = await this.cacheService.renoteMutingsCache.fetch(following.followerId);
							isRenoteMuted = userIdsWhoMeMutingRenotes.has(user.id);
						}
						if (!isRenoteMuted) {
							this.notificationService.createNotification(following.followerId, 'note', {
								noteId: note.id,
							}, user.id, note);
						}
					}
				}
			});
		}

		if (renote && (data.anonymouslySendToUser || data.channel?.anonymousStrategy || renote.userId !== user.id && !user.isBot)) {
			this.incRenoteCount(renote);
		}

		if (data.poll && data.poll.expiresAt) {
			const delay = data.poll.expiresAt.getTime() - Date.now();
			this.queueService.endedPollNotificationQueue.add(note.id, {
				noteId: note.id,
			}, {
				delay,
				removeOnComplete: {
					age: 3600 * 24 * 7, // keep up to 7 days
					count: 30,
				},
				removeOnFail: {
					age: 3600 * 24 * 7, // keep up to 7 days
					count: 100,
				},
			});
		}

		if (!silent) {
			if (this.userEntityService.isLocalUser(user)) this.activeUsersChart.write(user);

			// Pack the note
			const noteObj = await this.noteEntityService.pack(note, null, { skipHide: true, withReactionAndUserPairCache: true });

			this.globalEventService.publishNotesStream(noteObj);

			if (!note.anonymouslySendToUserId) {
				this.roleService.addNoteToRoleTimeline(noteObj);
				this.webhookService.getActiveWebhooks().then(webhooks => {
					webhooks = webhooks.filter(x => x.userId === user.id && x.on.includes('note'));
					for (const webhook of webhooks) {
						this.queueService.userWebhookDeliver(webhook, 'note', {
							note: noteObj,
						});
					}
				});
			}

			matchedAntennas.then(antennas => {
				for (const antenna of antennas) {
					this.globalEventService.publishAntennaStream(antenna.id, 'note', noteObj);
				}
			});

			this.webhookService.enqueueUserWebhook(user.id, 'note', { note: noteObj });
			const nm = new NotificationManager(this.mutingsRepository, this.notificationService, this.followingsRepository, noteObj.user, note);

			await this.createMentionedEvents(mentionedUsers, note, data.reply ?? null, nm);

		// If has in reply to note
		if (reply) {
				// 通知
				if (reply.userHost === null) {
					const isThreadMuted = await this.noteThreadMutingsRepository.exists({
						where: {
							userId: reply.userId,
							threadId: note.threadId ?? note.id,
						},
					});

					if (!isThreadMuted) {
						nm.push(reply.userId, 'reply');

						// noteObj は skipHide で pack されているため、受信者向けに pack し直す
						const packedForReplyUser = await this.noteEntityService.pack(note, { id: reply.userId }, { detail: true });
						if (!packedForReplyUser.isHidden) {
							this.globalEventService.publishMainStream(reply.userId, 'reply', packedForReplyUser);
							this.webhookService.enqueueUserWebhook(reply.userId, 'reply', { note: packedForReplyUser });
						}
					}
				}
			}

			// If it is renote
			if (renote && this.isRenote(data)) {
				const type = this.isQuote(data) ? 'quote' : 'renote';

				// Notify
				if (data.renote.userHost === null) {
					nm.push(data.renote.userId, type);
				}

				// Publish event
				if ((user.id !== data.renote.userId) && data.renote.userHost === null) {
					// noteObj は skipHide で pack されているため、受信者向けに pack し直す
					const packedForRenoteUser = await this.noteEntityService.pack(note, { id: data.renote.userId }, { detail: true });
					if (!packedForRenoteUser.isHidden) {
						this.globalEventService.publishMainStream(data.renote.userId, 'renote', packedForRenoteUser);
						this.webhookService.enqueueUserWebhook(data.renote.userId, 'renote', { note: packedForRenoteUser });
					}
				}
			}

			nm.notify();

			//#region AP deliver
			if (!data.localOnly && this.userEntityService.isLocalUser(user)) {
				(async () => {
					const noteActivity = await this.renderNoteOrRenoteActivity(data, note);
					const dm = this.apDeliverManagerService.createDeliverManager(user, noteActivity);

					// メンションされたリモートユーザーに配送
					for (const u of mentionedUsers.filter(u => this.userEntityService.isRemoteUser(u))) {
						dm.addDirectRecipe(u as MiRemoteUser);
					}

					// 投稿がリプライかつ投稿者がローカルユーザーかつリプライ先の投稿の投稿者がリモートユーザーなら配送
					if (data.reply && data.reply.userHost !== null) {
						const u = await this.usersRepository.findOneBy({ id: data.reply.userId });
						if (u && this.userEntityService.isRemoteUser(u)) dm.addDirectRecipe(u);
					}

					// 投稿がRenoteかつ投稿者がローカルユーザーかつRenote元の投稿の投稿者がリモートユーザーなら配送
					if (data.renote && data.renote.userHost !== null) {
						const u = await this.usersRepository.findOneBy({ id: data.renote.userId });
						if (u && this.userEntityService.isRemoteUser(u)) dm.addDirectRecipe(u);
					}

					// フォロワーに配送
					if (['public', 'home', 'followers'].includes(note.visibility)) {
						dm.addFollowersRecipe();
					}

					if (['public'].includes(note.visibility)) {
						this.relayService.deliverToRelays(user, noteActivity);
					}

					trackPromise(dm.execute());
				})();
			}
			//#endregion
		}

		if (data.channel) {
			this.channelsRepository.increment({ id: data.channel.id }, 'notesCount', 1);
			this.channelsRepository.update(data.channel.id, {
				lastNotedAt: new Date(),
			});

			const otherChannelNotesQuery = this.notesRepository.createQueryBuilder('note')
				.where('note.userId = :userId', { userId: user.id })
				.andWhere('note.channelId = :channelId', { channelId: data.channel.id })
				.andWhere('note.id != :noteId', { noteId: note.id })
				.orderBy('note.id', 'DESC');

			this.queryService.fetchPaginationQueryAcrossPartitions(otherChannelNotesQuery, {}, 1, { floorKey: data.channel.id }).then(otherChannelNotes => {
				// この処理が行われるのはノート作成後なので、ノートが一つしかなかったら最初の投稿だと判断できる
				// TODO: とはいえノートを削除して何回も投稿すればその分だけインクリメントされる雑さもあるのでどうにかしたい
				if (otherChannelNotes.length === 0) {
					this.channelsRepository.increment({ id: data.channel!.id }, 'usersCount', 1);
				}
			});
		}

		// Register to search database
		this.index(note);

		const actualUser = await this.usersRepository.findOneBy({ id: note.userId });
		if (actualUser) {
			this.circulationService.onNote(note, actualUser);
		}
	}

	@bindThis
	private isRenote(note: Option): note is Option & { renote: MiNote } {
		return note.renote != null;
	}

	@bindThis
	private isQuote(note: Option & { renote: MiNote }): note is Option & { renote: MiNote } & (
		{ text: string } | { cw: string } | { reply: MiNote } | { poll: IPoll } | { files: MiDriveFile[] }
	) {
		// NOTE: SYNC WITH misc/is-quote.ts
		return note.text != null ||
			note.reply != null ||
			note.cw != null ||
			note.poll != null ||
			(note.files != null && note.files.length > 0);
	}

	@bindThis
	private incRenoteCount(renote: MiNote) {
		this.notesRepository.createQueryBuilder().update()
			.set({
				renoteCount: () => '"renoteCount" + 1',
			})
			.where('id = :id', { id: renote.id })
			.execute();

		// 3日以内に投稿されたノートの場合ハイライト用ランキング更新
		if ((Date.now() - this.idService.parse(renote.id).date.getTime()) < 1000 * 60 * 60 * 24 * 3) {
			if (renote.channelId != null) {
				if (renote.replyId == null) {
					this.featuredService.updateInChannelNotesRanking(renote.channelId, renote.id, 5);
				}
			} else {
				if (renote.visibility === 'public' && renote.userHost == null && renote.replyId == null) {
					this.featuredService.updateGlobalNotesRanking(renote.id, 5);
					if (!renote.anonymouslySendToUserId) {
						this.featuredService.updatePerUserNotesRanking(renote.userId, renote.id, 5);
					}
				}
			}
		}
	}

	@bindThis
	private async createMentionedEvents(mentionedUsers: MinimumUser[], note: MiNote, reply: MiNote | null, nm: NotificationManager) {
		const threadIds = [note.threadId ?? note.id];
		if (note.replyId === UNREFERENCEABLE_NOTE_ID && reply != null) threadIds.push(reply.threadId ?? reply.id);

		for (const u of mentionedUsers.filter(u => this.userEntityService.isLocalUser(u))) {
			const isThreadMuted = await this.noteThreadMutingsRepository.exists({
				where: {
					userId: u.id,
					threadId: In(threadIds),
				},
			});

			if (isThreadMuted) {
				continue;
			}

			const detailPackedNote = await this.noteEntityService.pack(note, u, {
				detail: true,
			});

			this.globalEventService.publishMainStream(u.id, 'mention', detailPackedNote);
			this.webhookService.enqueueUserWebhook(u.id, 'mention', { note: detailPackedNote });

			// Create notification
			nm.push(u.id, 'mention');
		}
	}

	@bindThis
	private saveReply(reply: MiNote, note: MiNote) {
		this.notesRepository.increment({ id: reply.id }, 'repliesCount', 1);
	}

	@bindThis
	private async renderNoteOrRenoteActivity(data: Option, note: MiNote) {
		if (data.localOnly) return null;

		const content = this.isRenote(data) && !this.isQuote(data)
			? this.apRendererService.renderAnnounce(data.renote.uri ? data.renote.uri : `${this.config.url}/notes/${data.renote.id}`, note)
			: this.apRendererService.renderCreate(await this.apRendererService.renderNote(note, false), note);

		return this.apRendererService.addContext(content);
	}

	@bindThis
	private index(note: MiNote) {
		if (note.text == null && note.cw == null) return;

		this.searchService.indexNote(note);
	}

	@bindThis
	private incNotesCountOfUser(user: { id: MiUser['id']; }) {
		this.usersRepository.createQueryBuilder().update()
			.set({
				updatedAt: new Date(),
				notesCount: () => '"notesCount" + 1',
			})
			.where('id = :id', { id: user.id })
			.execute();
	}

	@bindThis
	private async extractMentionedUsers(user: { host: MiUser['host']; }, tokens: mfm.MfmNode[]): Promise<MiUser[]> {
		if (tokens == null) return [];

		const mentions = extractMentions(tokens);
		let mentionedUsers = (await Promise.all(mentions.map(m =>
			this.remoteUserResolveService.resolveUser(m.username, m.host ?? user.host).catch(() => null),
		))).filter(x => x != null);

		// Drop duplicate users
		mentionedUsers = mentionedUsers.filter((u, i, self) =>
			i === self.findIndex(u2 => u.id === u2.id),
		);

		return mentionedUsers;
	}

	@bindThis
	private async pushToTl(note: MiNote, user: { id: MiUser['id']; host: MiUser['host']; }) {
		if (!this.meta.enableFanoutTimeline) return;

		const r = this.redisForTimelines.pipeline();

		if (note.channelId) {
			this.fanoutTimelineService.push(`channelTimeline:${note.channelId}`, note.id, this.config.perChannelMaxNoteCacheCount, r);

			if (!note.anonymousChannelUsername) {
				// 匿名化戦略が有効なチャンネルのノートは、その外のタイムラインに流すと、どのチャンネル由来かが分かりづらいため、流さない
				this.fanoutTimelineService.push(`userTimelineWithChannel:${user.id}`, note.id, note.userHost == null ? this.meta.perLocalUserUserTimelineCacheMax : this.meta.perRemoteUserUserTimelineCacheMax, r);
			}

			const channelFollowings = await this.channelFollowingsRepository.find({
				where: {
					followeeId: note.channelId,
				},
				select: { followerId: true },
			});

			for (const channelFollowing of channelFollowings) {
				this.fanoutTimelineService.push(`homeTimeline:${channelFollowing.followerId}`, note.id, this.meta.perUserHomeTimelineCacheMax, r);
				if (note.fileIds.length > 0) {
					this.fanoutTimelineService.push(`homeTimelineWithFiles:${channelFollowing.followerId}`, note.id, this.meta.perUserHomeTimelineCacheMax / 2, r);
				}
			}
		} else if (!note.anonymouslySendToUserId) {
			// TODO: キャッシュ？
			// eslint-disable-next-line prefer-const
			let [followings, userListMemberships] = await Promise.all([
				this.followingsRepository.find({
					where: {
						followeeId: user.id,
						followerHost: IsNull(),
						isFollowerHibernated: false,
					},
					select: {
						followerId: true,
						withReplies: true,
					},
				}),
				this.userListMembershipsRepository.find({
					where: {
						userId: user.id,
					},
					select: {
						userListId: true,
						userListUserId: true,
						withReplies: true,
					},
				}),
			]);

			if (note.visibility === 'followers') {
				// TODO: 重そうだから何とかしたい Set 使う？
				userListMemberships = userListMemberships.filter(x => x.userListUserId === user.id || followings.some(f => f.followerId === x.userListUserId));
			}

			// TODO: あまりにも数が多いと redisPipeline.exec に失敗する(理由は不明)ため、3万件程度を目安に分割して実行するようにする
			for (const following of followings) {
				// 基本的にvisibleUserIdsには自身のidが含まれている前提であること
				if (note.visibility === 'specified' && !note.visibleUserIds.some(v => v === following.followerId)) continue;
				if (note.anonymousChannelUsername) continue;

				// 「自分自身への返信 or そのフォロワーへの返信」のどちらでもない場合
				if (isReply(note, following.followerId)) {
					if (!following.withReplies) continue;
				}

				this.fanoutTimelineService.push(`homeTimeline:${following.followerId}`, note.id, this.meta.perUserHomeTimelineCacheMax, r);
				if (note.fileIds.length > 0) {
					this.fanoutTimelineService.push(`homeTimelineWithFiles:${following.followerId}`, note.id, this.meta.perUserHomeTimelineCacheMax / 2, r);
				}
			}

			for (const userListMembership of userListMemberships) {
				// ダイレクトのとき、そのリストが対象外のユーザーの場合
				if (
					note.visibility === 'specified' &&
					note.userId !== userListMembership.userListUserId &&
					!note.visibleUserIds.some(v => v === userListMembership.userListUserId)
				) continue;
				if (note.anonymousChannelUsername) continue;

				// 「自分自身への返信 or そのリストの作成者への返信」のどちらでもない場合
				if (isReply(note, userListMembership.userListUserId)) {
					if (!userListMembership.withReplies) continue;
				}

				this.fanoutTimelineService.push(`userListTimeline:${userListMembership.userListId}`, note.id, this.meta.perUserListTimelineCacheMax, r);
				if (note.fileIds.length > 0) {
					this.fanoutTimelineService.push(`userListTimelineWithFiles:${userListMembership.userListId}`, note.id, this.meta.perUserListTimelineCacheMax / 2, r);
				}
			}

			// 自分自身のHTL
			if (note.userHost == null) {
				if (note.visibility !== 'specified' || !note.visibleUserIds.some(v => v === user.id)) {
					this.fanoutTimelineService.push(`homeTimeline:${user.id}`, note.id, this.meta.perUserHomeTimelineCacheMax, r);
					if (note.fileIds.length > 0) {
						this.fanoutTimelineService.push(`homeTimelineWithFiles:${user.id}`, note.id, this.meta.perUserHomeTimelineCacheMax / 2, r);
					}
				}
			}

			// 自分自身以外への返信
			if (isReply(note)) {
				this.fanoutTimelineService.push(`userTimelineWithReplies:${user.id}`, note.id, note.userHost == null ? this.meta.perLocalUserUserTimelineCacheMax : this.meta.perRemoteUserUserTimelineCacheMax, r);

				if (note.visibility === 'public' && note.userHost == null) {
					this.fanoutTimelineService.push('localTimelineWithReplies', note.id, 300, r);
					if (note.replyUserHost == null) {
						this.fanoutTimelineService.push(`localTimelineWithReplyTo:${note.replyUserId}`, note.id, 300 / 10, r);
					}
				}
			} else {
				if (!note.anonymousChannelUsername) {
					this.fanoutTimelineService.push(`userTimeline:${user.id}`, note.id, note.userHost == null ? this.meta.perLocalUserUserTimelineCacheMax : this.meta.perRemoteUserUserTimelineCacheMax, r);
					if (note.fileIds.length > 0) {
						this.fanoutTimelineService.push(`userTimelineWithFiles:${user.id}`, note.id, note.userHost == null ? this.meta.perLocalUserUserTimelineCacheMax / 2 : this.meta.perRemoteUserUserTimelineCacheMax / 2, r);
					}
				}

				if (note.visibility === 'public' && note.userHost == null) {
					this.fanoutTimelineService.push('localTimeline', note.id, 1000, r);
					if (note.fileIds.length > 0) {
						this.fanoutTimelineService.push('localTimelineWithFiles', note.id, 500, r);
					}
				}
			}

			if (Math.random() < 0.1) {
				process.nextTick(() => {
					this.checkHibernation(followings);
				});
			}
		}

		r.exec();
	}

	@bindThis
	public async checkHibernation(followings: MiFollowing[]) {
		if (followings.length === 0) return;

		const shuffle = (array: MiFollowing[]) => {
			for (let i = array.length - 1; i > 0; i--) {
				const j = Math.floor(Math.random() * (i + 1));
				[array[i], array[j]] = [array[j], array[i]];
			}
			return array;
		};

		// ランダムに最大1000件サンプリング
		const samples = shuffle(followings).slice(0, Math.min(followings.length, 1000));

		const hibernatedUsers = await this.usersRepository.find({
			where: {
				id: In(samples.map(x => x.followerId)),
				lastActiveDate: LessThan(new Date(Date.now() - (1000 * 60 * 60 * 24 * 50))),
			},
			select: { id: true },
		});

		if (hibernatedUsers.length > 0) {
			this.usersRepository.update({
				id: In(hibernatedUsers.map(x => x.id)),
			}, {
				isHibernated: true,
			});

			this.followingsRepository.update({
				followerId: In(hibernatedUsers.map(x => x.id)),
			}, {
				isFollowerHibernated: true,
			});
		}
	}

	@bindThis
	private async genAnonymousChannelUsername(channel: MiChannel, userId: MiUser['id'], createdAt: Date): Promise<string> {
		if (!channel.anonymousStrategy) {
			throw new Error('channel.anonymousStrategy is not enabled');
		}

		let since: Date | null = new Date(Math.floor(createdAt.valueOf() / 864e5) * 864e5);
		switch (channel.anonymousStrategy) {
			case 'weekly':
				since = new Date(since.valueOf() - since.getDay() * 864e5);
				break;
			case 'monthly':
				since = new Date(since.valueOf() - (since.getDate() - 1) * 864e5);
				break;
			case 'yearly':
				since = new Date(since.valueOf() - (since.getDate() - 1) * 864e5);
				since.setMonth(0);
				break;
			case 'manual':
				since = null;
				break;
		}

		let until: Date | null = since && new Date(since.valueOf());
		/* eslint-disable @typescript-eslint/no-non-null-assertion */
		switch (channel.anonymousStrategy) {
			case 'daily':
				until = new Date(until!.valueOf() + 864e5);
				break;
			case 'weekly':
				until = new Date(until!.valueOf() + 7 * 864e5);
				break;
			case 'monthly':
				until!.setMonth(until!.getMonth() + 1);
				break;
			case 'yearly':
				until!.setFullYear(until!.getFullYear() + 1);
				break;
		}
		/* eslint-enable @typescript-eslint/no-non-null-assertion */

		const nowId = this.idService.gen(createdAt.valueOf(), true);
		const currentSaltModel = await this.channelAnonymousSaltsRepository.findOne({
			where: {
				channelId: channel.id,
				since: LessThanOrEqual(nowId),
				until: Or(Not(LessThanOrEqual(nowId)), IsNull()),
			},
			order: {
				since: 'DESC',
				until: {
					direction: 'ASC',
					nulls: 'LAST',
				},
			},
		});

		const saltModel = currentSaltModel ?? await this.channelAnonymousSaltsRepository.insert({
			id: this.idService.gen(createdAt.valueOf()),
			channelId: channel.id,
			since: this.idService.gen(since ? since.valueOf() : 0, true),
			until: until && this.idService.gen(until.valueOf(), true),
			salt: crypto.getRandomValues(new BigInt64Array(1))[0].toString(),
		}).then(x => this.channelAnonymousSaltsRepository.findOneByOrFail(x.identifiers[0]));

		const salt = BigInt(saltModel!.salt);
		return `${channel.anonymousStrategy === 'manual' ? 'x' : channel.anonymousStrategy[0]}.${crypto.createHash('shake256').update(userId + salt.toString(16).padStart(16, '0'), 'utf-8').copy({ outputLength: 6 }).digest('base64url')}`;
	}

	public checkProhibitedWordsContain(content: Parameters<UtilityService['concatNoteContentsForKeyWordCheck']>[0], prohibitedWords?: string[]) {
		if (prohibitedWords == null) {
			prohibitedWords = this.meta.prohibitedWords;
		}

		if (prohibitedWords.length === 0) {
			return false;
		}

		if (
			this.utilityService.isKeyWordIncluded(
				this.utilityService.concatNoteContentsForKeyWordCheck({
					...content,
					others: [
						...(content.others ?? []),
						...extractUrlsForKeyWordCheck(content.cw ?? ''),
						...extractUrlsForKeyWordCheck(content.text ?? ''),
					],
				}),
				prohibitedWords,
			)
		) {
			return true;
		}

		return false;
	}

	@bindThis
	private collapseNotesCount(oldValue: number, newValue: number) {
		return oldValue + newValue;
	}

	@bindThis
	private async performUpdateNotesCount(id: MiNote['id'], incrBy: number) {
		await this.instancesRepository.increment({ id: id }, 'notesCount', incrBy);
	}

	@bindThis
	public async dispose(): Promise<void> {
		this.#shutdownController.abort();
		await this.updateNotesCountQueue.performAllNow();
	}

	@bindThis
	public async onApplicationShutdown(signal?: string | undefined): Promise<void> {
		await this.dispose();
	}
}

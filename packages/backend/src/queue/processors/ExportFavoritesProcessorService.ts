/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import * as fs from 'node:fs';
import { Inject, Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import { DI } from '@/di-symbols.js';
import type { MiNoteFavorite, NoteFavoritesRepository, NotesRepository, PollsRepository, MiUser, UsersRepository } from '@/models/_.js';
import type Logger from '@/logger.js';
import { DriveService } from '@/core/DriveService.js';
import { createTemp } from '@/misc/create-temp.js';
import { formatDateTimeForFilename } from '@/misc/format-date.js';
import type { MiPoll } from '@/models/Poll.js';
import type { MiNote } from '@/models/Note.js';
import { bindThis } from '@/decorators.js';
import { IdService } from '@/core/IdService.js';
import { NotificationService } from '@/core/NotificationService.js';
import { QueryService } from '@/core/QueryService.js';
import { SystemAccountService } from '@/core/SystemAccountService.js';
import { shouldHideNoteByTime } from '@/misc/should-hide-note-by-time.js';
import { QueueLoggerService } from '../QueueLoggerService.js';
import type * as Bull from 'bullmq';
import type { DbJobDataWithUser } from '../types.js';

@Injectable()
export class ExportFavoritesProcessorService {
	private logger: Logger;

	constructor(
		@Inject(DI.usersRepository)
		private usersRepository: UsersRepository,

		@Inject(DI.pollsRepository)
		private pollsRepository: PollsRepository,

		@Inject(DI.noteFavoritesRepository)
		private noteFavoritesRepository: NoteFavoritesRepository,

		@Inject(DI.notesRepository)
		private notesRepository: NotesRepository,

		private driveService: DriveService,
		private queueLoggerService: QueueLoggerService,
		private idService: IdService,
		private notificationService: NotificationService,
		private queryService: QueryService,
		private systemAccountService: SystemAccountService,
	) {
		this.logger = this.queueLoggerService.logger.createSubLogger('export-favorites');
	}

	@bindThis
	public async process(job: Bull.Job<DbJobDataWithUser>): Promise<void> {
		this.logger.info(`Exporting favorites of ${job.data.user.id} ...`);

		const user = await this.usersRepository.findOneBy({ id: job.data.user.id });
		if (user == null) {
			return;
		}

		// Create temp file
		const [path, cleanup] = await createTemp();

		this.logger.info(`Temp file is ${path}`);

		try {
			const stream = fs.createWriteStream(path, { flags: 'a' });

			const write = (text: string): Promise<void> => {
				return new Promise<void>((res, rej) => {
					stream.write(text, err => {
						if (err) {
							this.logger.error(err);
							rej(err);
						} else {
							res();
						}
					});
				});
			};

			await write('[');

			let exportedFavoritesCount = 0;
			let cursor: MiNoteFavorite['id'] | null = null;

			const total = await this.noteFavoritesRepository.countBy({
				userId: user.id,
			});

			while (true) {
				const query = this.noteFavoritesRepository.createQueryBuilder('favorite')
					.where('favorite.userId = :userId', { userId: user.id })
					.orderBy('favorite.id', 'ASC')
					.take(100);

				if (cursor) {
					query.andWhere('favorite.id > :cursor', { cursor });
				}

				const page = await query.getMany();

				if (page.length === 0) {
					job.updateProgress(100);
					break;
				}

				cursor = page.at(-1)?.id ?? null;

				const notesQuery = this.notesRepository.createQueryBuilder('note')
					.where({ id: In(page.map(favorite => favorite.noteId)) })
					.innerJoinAndSelect('note.user', 'user');

				this.queryService.generateVisibilityQuery(notesQuery, { id: user.id });

				const notes = new Map((await notesQuery.getMany()).map(note => [note.id, note]));

				for (const favorite of page) {
					favorite.note = notes.get(favorite.noteId) ?? null;
				}

				const favorites = page.filter(favorite => favorite.note != null) as (MiNoteFavorite & { note: MiNote & { user: MiUser } })[];

				for (const favorite of favorites) {
					const noteCreatedAt = this.idService.parse(favorite.note.id).date;
					if (shouldHideNoteByTime(favorite.note.user.makeNotesHiddenBefore, noteCreatedAt)) {
						continue;
					}

					let poll: MiPoll | undefined;
					if (favorite.note.hasPoll) {
						poll = await this.pollsRepository.findOneByOrFail({ noteId: favorite.note.id });
					}
					const content = JSON.stringify(await this.serialize(favorite, poll));
					const isFirst = exportedFavoritesCount === 0;
					await write(isFirst ? content : ',\n' + content);
					exportedFavoritesCount++;
				}

				job.updateProgress(100 * exportedFavoritesCount / total);
			}

			await write(']');

			stream.end();
			this.logger.succ(`Exported to: ${path}`);

			const fileName = 'favorites-' + formatDateTimeForFilename(new Date()) + '.json';
			const driveFile = await this.driveService.addFile({ user, path, name: fileName, force: true, ext: 'json' });

			this.logger.succ(`Exported to: ${driveFile.id}`);

			this.notificationService.createNotification(user.id, 'exportCompleted', {
				exportedEntity: 'favorite',
				fileId: driveFile.id,
			});
		} finally {
			cleanup();
		}
	}

	private async serialize(favorite: MiNoteFavorite & { note: MiNote & { user: MiUser } }, poll: MiPoll | null = null): Promise<Record<string, unknown>> {
		const user = favorite.note.anonymouslySendToUserId || favorite.note.anonymousChannelUsername ? await this.systemAccountService.fetch('actor') : favorite.note.user;
		return {
			id: favorite.id,
			createdAt: this.idService.parse(favorite.id).date.toISOString(),
			note: {
				id: favorite.note.id,
				text: favorite.note.text,
				createdAt: this.idService.parse(favorite.note.id).date.toISOString(),
				fileIds: favorite.note.fileIds,
				replyId: favorite.note.replyId,
				renoteId: favorite.note.renoteId,
				poll: poll,
				cw: favorite.note.cw,
				visibility: favorite.note.visibility,
				visibleUserIds: favorite.note.visibleUserIds,
				localOnly: favorite.note.localOnly,
				reactionAcceptance: favorite.note.reactionAcceptance,
				uri: favorite.note.uri,
				url: favorite.note.url,
				user: {
					id: user.id,
					name: user.name,
					username: user.username,
					host: user.host,
					uri: user.uri,
				},
			},
		};
	}
}

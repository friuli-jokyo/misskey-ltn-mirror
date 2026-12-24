/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import * as Redis from 'ioredis';
import { Brackets, In, NotBrackets } from 'typeorm';
import { ModuleRef } from '@nestjs/core';
import type {
	MiMeta,
	MiRole,
	MiRoleAssignment,
	MiUserProfile,
	RoleAssignmentsRepository,
	RolesRepository,
	UsersRepository,
	ExpressionReviewerRecordsRepository,
} from '@/models/_.js';
import { MemoryKVCache, MemorySingleCache } from '@/misc/cache.js';
import type { MiUser } from '@/models/User.js';
import type { Config } from '@/config.js';
import { DI } from '@/di-symbols.js';
import { bindThis } from '@/decorators.js';
import { CacheService } from '@/core/CacheService.js';
import type { RoleCondFormulaValue } from '@/models/Role.js';
import type { MiExpressionReviewerRecord } from '@/models/ExpressionReview.js';
import { reviewKappa } from '@/misc/review-kappa.js';
import { UserEntityService } from '@/core/entities/UserEntityService.js';
import type { GlobalEvents } from '@/core/GlobalEventService.js';
import { GlobalEventService } from '@/core/GlobalEventService.js';
import { IdService } from '@/core/IdService.js';
import { ModerationLogService } from '@/core/ModerationLogService.js';
import { QueryService } from '@/core/QueryService.js';
import type { Packed } from '@/misc/json-schema.js';
import { FanoutTimelineService } from '@/core/FanoutTimelineService.js';
import { NotificationService } from '@/core/NotificationService.js';
import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import type { WhereExpressionBuilder } from 'typeorm';

// misskey-js の rolePolicies と同期すべし
export type RolePolicies = {
	gtlAvailable: boolean;
	ltlAvailable: boolean;
	canPublicNote: boolean;
	mentionLimit: number;
	canInvite: boolean;
	inviteLimit: number;
	inviteLimitCycle: number;
	inviteExpirationTime: number;
	canManageCustomEmojis: boolean;
	canManageAvatarDecorations: boolean;
	canManageAds: boolean;
	canSearchNotes: boolean;
	canSearchUsers: boolean;
	canUseTranslator: boolean;
	canHideAds: boolean;
	canCreateChannel: boolean;
	canCreateGameRoom: boolean;
	canPlayGames: boolean;
	canAppearInFeed: boolean;
	driveCapacityMb: number;
	driveUploadBandwidthDurationHrCapacityMbPairs: [durationHr: number, capacityMb: number][];
	selfAssignability: [roleTag: string, isUnassignable: boolean, maximumAssigns: number][];
	maxFileSizeMb: number;
	alwaysMarkNsfw: boolean;
	canUpdateBioMedia: boolean;
	pinLimit: number;
	antennaLimit: number;
	wordMuteLimit: number;
	webhookLimit: number;
	clipLimit: number;
	noteEachClipsLimit: number;
	userListLimit: number;
	userEachUserListsLimit: number;
	rateLimitFactor: number;
	avatarDecorationLimit: number;
	canImportAntennas: boolean;
	canImportBlocking: boolean;
	canImportFollowing: boolean;
	canImportMuting: boolean;
	canImportUserLists: boolean;
	chatAvailability: 'available' | 'readonly' | 'unavailable';
	uploadableFileTypes: string[];
	noteDraftLimit: number;
	scheduledNoteLimit: number;
	watermarkAvailable: boolean;
	canCreateExpressionPack: boolean;
	expressionPackDraftLimit: number;
	emojiEachExpressionPackVersionsLimit: number;
	canReviewExpressionPack: boolean;
	canNominateExpressionPack: boolean;
	canRequestExpressionPack: boolean;
	expressionPackRequestLimit: number;
	canCreateExpressionPackRequestRegulation: boolean;
};

export const DEFAULT_POLICIES: RolePolicies = {
	gtlAvailable: true,
	ltlAvailable: true,
	canPublicNote: true,
	mentionLimit: 20,
	canInvite: false,
	inviteLimit: 0,
	inviteLimitCycle: 60 * 24 * 7,
	inviteExpirationTime: 0,
	canManageCustomEmojis: false,
	canManageAvatarDecorations: false,
	canManageAds: false,
	canSearchNotes: false,
	canSearchUsers: true,
	canUseTranslator: true,
	canHideAds: false,
	canCreateChannel: true,
	canCreateGameRoom: true,
	canPlayGames: true,
	canAppearInFeed: true,
	driveCapacityMb: 100,
	driveUploadBandwidthDurationHrCapacityMbPairs: [],
	selfAssignability: [],
	maxFileSizeMb: 30,
	alwaysMarkNsfw: false,
	canUpdateBioMedia: true,
	pinLimit: 5,
	antennaLimit: 5,
	wordMuteLimit: 200,
	webhookLimit: 3,
	clipLimit: 10,
	noteEachClipsLimit: 200,
	userListLimit: 10,
	userEachUserListsLimit: 50,
	rateLimitFactor: 1,
	avatarDecorationLimit: 1,
	canImportAntennas: false,
	canImportBlocking: false,
	canImportFollowing: false,
	canImportMuting: false,
	canImportUserLists: false,
	chatAvailability: 'available',
	uploadableFileTypes: [
		'text/*',
		'application/json',
		'image/*',
		'video/*',
		'audio/*',
	],
	noteDraftLimit: 10,
	scheduledNoteLimit: 1,
	watermarkAvailable: true,
	canCreateExpressionPack: false,
	expressionPackDraftLimit: 0,
	emojiEachExpressionPackVersionsLimit: 0,
	canReviewExpressionPack: false,
	canNominateExpressionPack: false,
	canRequestExpressionPack: false,
	expressionPackRequestLimit: 0,
	canCreateExpressionPackRequestRegulation: false,
};

@Injectable()
export class RoleService implements OnApplicationShutdown, OnModuleInit {
	private rolesCache: MemorySingleCache<MiRole[]>;
	private roleAssignmentByUserIdCache: MemoryKVCache<MiRoleAssignment[]>;
	private notificationService: NotificationService;

	public static AlreadyAssignedError = class extends Error {};
	public static NotAssignedError = class extends Error {};

	constructor(
		private moduleRef: ModuleRef,

		@Inject(DI.config)
		private config: Config,

		@Inject(DI.meta)
		private meta: MiMeta,

		@Inject(DI.redisForTimelines)
		private redisForTimelines: Redis.Redis,

		@Inject(DI.redisForSub)
		private redisForSub: Redis.Redis,

		@Inject(DI.usersRepository)
		private usersRepository: UsersRepository,

		@Inject(DI.expressionReviewerRecordsRepository)
		private expressionReviewerRecordsRepository: ExpressionReviewerRecordsRepository,

		@Inject(DI.rolesRepository)
		private rolesRepository: RolesRepository,

		@Inject(DI.roleAssignmentsRepository)
		private roleAssignmentsRepository: RoleAssignmentsRepository,

		private cacheService: CacheService,
		private queryService: QueryService,
		private userEntityService: UserEntityService,
		private globalEventService: GlobalEventService,
		private idService: IdService,
		private moderationLogService: ModerationLogService,
		private fanoutTimelineService: FanoutTimelineService,
	) {
		this.rolesCache = new MemorySingleCache<MiRole[]>(1000 * 60 * 60); // 1h
		this.roleAssignmentByUserIdCache = new MemoryKVCache<MiRoleAssignment[]>(1000 * 60 * 5); // 5m

		this.redisForSub.on('message', this.onMessage);
	}

	async onModuleInit() {
		this.notificationService = this.moduleRef.get(NotificationService.name);
	}

	@bindThis
	private async onMessage(_: string, data: string): Promise<void> {
		const obj = JSON.parse(data);

		if (obj.channel === 'internal') {
			const { type, body } = obj.message as GlobalEvents['internal']['payload'];
			switch (type) {
				case 'roleCreated': {
					const cached = this.rolesCache.get();
					if (cached) {
						cached.push({
							...body,
							updatedAt: new Date(body.updatedAt),
							lastUsedAt: new Date(body.lastUsedAt),
						});
					}
					break;
				}
				case 'roleUpdated': {
					const cached = this.rolesCache.get();
					if (cached) {
						const i = cached.findIndex(x => x.id === body.id);
						if (i > -1) {
							cached[i] = {
								...body,
								updatedAt: new Date(body.updatedAt),
								lastUsedAt: new Date(body.lastUsedAt),
							};
						}
					}
					break;
				}
				case 'roleDeleted': {
					const cached = this.rolesCache.get();
					if (cached) {
						this.rolesCache.set(cached.filter(x => x.id !== body.id));
					}
					break;
				}
				case 'userRoleAssigned': {
					const cached = this.roleAssignmentByUserIdCache.get(body.userId);
					if (cached) {
						cached.push({ // TODO: このあたりのデシリアライズ処理は各modelファイル内に関数としてexportしたい
							...body,
							expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
							user: null, // joinなカラムは通常取ってこないので
							role: null, // joinなカラムは通常取ってこないので
						});
					}
					break;
				}
				case 'userRoleUnassigned': {
					const cached = this.roleAssignmentByUserIdCache.get(body.userId);
					if (cached) {
						this.roleAssignmentByUserIdCache.set(body.userId, cached.filter(x => x.id !== body.id));
					}
					break;
				}
				default:
					break;
			}
		}
	}

	@bindThis
	private evalCond(user: MiUser, userProfile: MiUserProfile, roles: MiRole[], value: RoleCondFormulaValue, reviewerRecord: MiExpressionReviewerRecord | null = null): boolean {
		try {
			switch (value.type) {
				// ～かつ～
				case 'and': {
					return value.values.every(v => this.evalCond(user, userProfile, roles, v, reviewerRecord));
				}
				// ～または～
				case 'or': {
					return value.values.some(v => this.evalCond(user, userProfile, roles, v, reviewerRecord));
				}
				// ～ではない
				case 'not': {
					return !this.evalCond(user, userProfile, roles, value.value, reviewerRecord);
				}
				// マニュアルロールがアサインされている
				case 'roleAssignedTo': {
					return roles.some(r => r.id === value.roleId);
				}
				// ローカルユーザのみ
				case 'isLocal': {
					return this.userEntityService.isLocalUser(user);
				}
				// リモートユーザのみ
				case 'isRemote': {
					return this.userEntityService.isRemoteUser(user);
				}
				// サスペンド済みユーザである
				case 'isSuspended': {
					return user.isSuspended;
				}
				// 鍵アカウントユーザである
				case 'isLocked': {
					return user.isLocked;
				}
				// botユーザである
				case 'isBot': {
					return user.isBot;
				}
				// 猫である
				case 'isCat': {
					return user.isCat;
				}
				// 「ユーザを見つけやすくする」が有効なアカウント
				case 'isExplorable': {
					return user.isExplorable;
				}
				case 'isEmailVerified': {
					return userProfile.emailVerified;
				}
				case 'isTwoFactorEnabled': {
					return userProfile.twoFactorEnabled;
				}
				case 'isPasswordLessLoginEnabled': {
					return userProfile.usePasswordLessLogin;
				}
				// ユーザが作成されてから指定期間経過した
				case 'createdLessThan': {
					return this.idService.parse(user.id).date.getTime() > (Date.now() - (value.sec * 1000));
				}
				// ユーザが作成されてから指定期間経っていない
				case 'createdMoreThan': {
					return this.idService.parse(user.id).date.getTime() < (Date.now() - (value.sec * 1000));
				}
				// フォロワー数が指定値以下
				case 'followersLessThanOrEq': {
					return user.followersCount <= value.value;
				}
				// フォロワー数が指定値以上
				case 'followersMoreThanOrEq': {
					return user.followersCount >= value.value;
				}
				case 'expressionReviewKappaMoreThanOrEq': {
					return reviewKappa(reviewerRecord?.history ?? '', value.alpha) >= value.value;
				}
				case 'expressionReviewCountMoreThanOrEq': {
					return (reviewerRecord?.count ?? 0) >= value.value;
				}
				// フォロー数が指定値以下
				case 'followingLessThanOrEq': {
					return user.followingCount <= value.value;
				}
				// フォロー数が指定値以上
				case 'followingMoreThanOrEq': {
					return user.followingCount >= value.value;
				}
				// ノート数が指定値以下
				case 'notesLessThanOrEq': {
					return user.notesCount <= value.value;
				}
				// ノート数が指定値以上
				case 'notesMoreThanOrEq': {
					return user.notesCount >= value.value;
				}
				default:
					return false;
			}
		} catch (_) {
			// TODO: log error
			return false;
		}
	}

	@bindThis
	private buildConditionalPredicate<T extends WhereExpressionBuilder>(query: T, formula: RoleCondFormulaValue, date: Date): T {
		const id = 'formula' + formula.id.replace(/[^\da-f]/g, '');
		switch (formula.type) {
			case 'and':
				return query.andWhere(new Brackets(qb => {
					for (const value of formula.values) {
						this.buildConditionalPredicate(qb, value, date);
					}
				}));
			case 'or':
				return query.andWhere(new Brackets(qb => {
					for (const value of formula.values) {
						qb.orWhere(new Brackets(qb => this.buildConditionalPredicate(qb, value, date)));
					}
				}));
			case 'not':
				return query.andWhere(new NotBrackets(qb => this.buildConditionalPredicate(qb, formula.value, date)));
			case 'isLocal':
				return query.andWhere('user.host IS NULL');
			case 'isRemote':
				return query.andWhere('user.host IS NOT NULL');
			case 'roleAssignedTo':
				return query.andWhere(`EXISTS (SELECT 0 FROM role_assignment WHERE role_assignment."userId" = user.id AND role_assignment."roleId" = :${id})`, { [id]: formula.roleId });
			case 'isSuspended':
				return query.andWhere('user.isSuspended');
			case 'isLocked':
				return query.andWhere('user.isLocked');
			case 'isBot':
				return query.andWhere('user.isBot');
			case 'isCat':
				return query.andWhere('user.isCat');
			case 'isExplorable':
				return query.andWhere('user.isExplorable');
			case 'isEmailVerified':
				return query.andWhere('user_profile.emailVerified');
			case 'isTwoFactorEnabled':
				return query.andWhere('user_profile.twoFactorEnabled');
			case 'isPasswordLessLoginEnabled':
				return query.andWhere('user_profile.usePasswordLessLogin');
			case 'createdLessThan':
				return query.andWhere(`user.id > :${id}`, { [id]: this.idService.gen(date.valueOf() - formula.sec * 1000, true) });
			case 'createdMoreThan':
				return query.andWhere(`user.id < :${id}`, { [id]: this.idService.gen(date.valueOf() - formula.sec * 1000, true) });
			case 'followersLessThanOrEq':
				return query.andWhere(`user.followersCount <= :${id}`, { [id]: formula.value });
			case 'followersMoreThanOrEq':
				return query.andWhere(`user.followersCount >= :${id}`, { [id]: formula.value });
			case 'followingLessThanOrEq':
				return query.andWhere(`user.followingCount <= :${id}`, { [id]: formula.value });
			case 'followingMoreThanOrEq':
				return query.andWhere(`user.followingCount >= :${id}`, { [id]: formula.value });
			case 'notesLessThanOrEq':
				return query.andWhere(`user.notesCount <= :${id}`, { [id]: formula.value });
			case 'notesMoreThanOrEq':
				return query.andWhere(`user.notesCount >= :${id}`, { [id]: formula.value });
			case 'expressionReviewKappaMoreThanOrEq':
				return query.andWhere(`EXISTS (
					SELECT 1 FROM "expression_reviewer_record" "r",
					LATERAL (
						SELECT
							coalesce(sum("w") FILTER (WHERE "c" = 'a'), 0) AS "a",
							coalesce(sum("w") FILTER (WHERE "c" = 'b'), 0) AS "b",
							coalesce(sum("w") FILTER (WHERE "c" = 'c'), 0) AS "c",
							coalesce(sum("w") FILTER (WHERE "c" = 'd'), 0) AS "d"
						FROM (
							SELECT substr("r"."history", "i", 1) AS "c", CAST(:${id}Alpha AS double precision) * power(1 - CAST(:${id}Alpha AS double precision), "i" - 1) AS "w"
							FROM generate_series(1, length("r"."history")) AS "i"
						) AS "s"
					) AS "cells",
					LATERAL (SELECT "a" + "b" + "c" + "d" AS "t") AS "total",
					LATERAL (
						SELECT
							CASE WHEN "t" = 0 THEN 0 ELSE ("a" + "d") / "t" END AS "po",
							CASE WHEN "t" = 0 THEN 1 ELSE (("c" + "d") / "t") * (("b" + "d") / "t") + (1 - ("c" + "d") / "t") * (1 - ("b" + "d") / "t") END AS "pe"
					) AS "p"
					WHERE "r"."userId" = user.id AND (CASE WHEN "pe" >= 1 THEN 0 ELSE ("po" - "pe") / (1 - "pe") END) >= CAST(:${id}Value AS double precision)
				)`, { [`${id}Alpha`]: formula.alpha, [`${id}Value`]: formula.value });
			case 'expressionReviewCountMoreThanOrEq':
				return query.andWhere(`EXISTS (SELECT 1 FROM "expression_reviewer_record" "r" WHERE "r"."userId" = user.id AND "r"."count" >= :${id})`, { [id]: formula.value });
		}
	}

	@bindThis
	public async getRoles() {
		const roles = await this.rolesCache.fetch(() => this.rolesRepository.findBy({}));
		return roles;
	}

	@bindThis
	public async getRole(id: MiRole['id']) {
		const roles = await this.getRoles();
		return roles.find(r => r.id === id) ?? null;
	}

	@bindThis
	public async getUserAssigns(userId: MiUser['id']) {
		const now = Date.now();
		let assigns = await this.roleAssignmentByUserIdCache.fetch(userId, () => this.roleAssignmentsRepository.findBy({ userId }));
		// 期限切れのロールを除外
		assigns = assigns.filter(a => a.expiresAt == null || (a.expiresAt.getTime() > now));
		return assigns;
	}

	@bindThis
	private getManualRoleAssignQuery(role: MiRole) {
		return this.roleAssignmentsRepository.createQueryBuilder('assign')
			.andWhere('assign.roleId = :roleId', { roleId: role.id })
			.andWhere(new Brackets(qb => {
				qb
					.where('assign.expiresAt IS NULL')
					.orWhere('assign.expiresAt > :now', { now: new Date() });
			}))
			.innerJoinAndSelect('assign.user', 'user');
	}

	@bindThis
	private getConditionalRoleAssignQuery(role: MiRole) {
		return this.buildConditionalPredicate(this.usersRepository.createQueryBuilder('user'), role.condFormula, new Date())
			.innerJoinAndSelect('user_profile', 'user_profile', 'user.id = user_profile.userId');
	}

	@bindThis
	public async getRoleAssigns(roleId: MiRole['id'], sinceId?: MiUser['id'], untilId?: MiUser['id'], limit?: number): Promise<MiRoleAssignment[] | null> {
		const role = await this.getRole(roleId);
		if (role == null) return null;
		switch (role.target) {
			case 'manual': {
				return await this.queryService.makePaginationQuery(this.getManualRoleAssignQuery(role), sinceId, untilId)
					.limit(limit)
					.getMany();
			}
			case 'conditional': {
				const assignments = await this.queryService.makePaginationQuery(this.getConditionalRoleAssignQuery(role), sinceId, untilId)
					.limit(limit)
					.getMany();
				return assignments.map(user => ({
					id: user.id,
					userId: user.id,
					user,
					roleId: role.id,
					role,
					expiresAt: null,
				}));
			}
		}
	}

	@bindThis
	public async getRoleAssignCount(roleId: MiRole['id']): Promise<number> {
		const role = await this.getRole(roleId);
		if (role == null) return 0;
		switch (role.target) {
			case 'manual': {
				return await this.getManualRoleAssignQuery(role).getCount();
			}
			case 'conditional': {
				return await this.getConditionalRoleAssignQuery(role).getCount();
			}
		}
	}

	@bindThis
	public async canSelfAssign(userId: MiUser['id'], roleId: MiRole['id']) {
		const role = await this.getRole(roleId);
		if (role?.target !== 'manual' || role.isAdministrator || role.isModerator) return false;
		const roles = await this.getUserRoles(userId);
		const policies = await this.getUserPolicies(userId);
		for (const [roleTag, , maximumAssigns] of policies.selfAssignability) {
			if (role.tags.includes(roleTag) && roles.filter(r => r.tags.includes(roleTag)).length < maximumAssigns) return true;
		}
		return false;
	}

	@bindThis
	public async canSelfUnassign(userId: MiUser['id'], roleId: MiRole['id']) {
		const role = await this.getRole(roleId);
		if (role?.target !== 'manual') return false;
		const policies = await this.getUserPolicies(userId);
		for (const [roleTag, isUnassignable] of policies.selfAssignability) {
			if (role.tags.includes(roleTag) && isUnassignable) return true;
		}
		return false;
	}

	@bindThis
	private hasSpecificCondFormula(condFormula: RoleCondFormulaValue, ...types: readonly Omit<RoleCondFormulaValue['type'], 'and' | 'or' | 'not'>[]): boolean {
		if (condFormula.type === 'and' || condFormula.type === 'or') {
			return condFormula.values.some((value) => this.hasSpecificCondFormula(value, ...types));
		}
		if (condFormula.type === 'not') {
			return this.hasSpecificCondFormula(condFormula.value, ...types);
		}
		return types.some((type) => condFormula.type === type);
	}

	@bindThis
	public async getUserRoles(userId: MiUser['id']) {
		const roles = await this.rolesCache.fetch(() => this.rolesRepository.findBy({}));
		const assigns = await this.getUserAssigns(userId);
		const assignedRoles = roles.filter(r => assigns.map(x => x.roleId).includes(r.id));
		const user = roles.some(r => r.target === 'conditional') ? await this.cacheService.findUserById(userId) : null;
		const userProfile = roles.some(r => r.target === 'conditional' && this.hasSpecificCondFormula(r.condFormula, 'isEmailVerified', 'isTwoFactorEnabled', 'isPasswordLessLoginEnabled')) && await this.cacheService.userProfileCache.get(userId) || null;
		const reviewerRecord = roles.some(r => r.target === 'conditional' && this.hasSpecificCondFormula(r.condFormula, 'expressionReviewKappaMoreThanOrEq', 'expressionReviewCountMoreThanOrEq')) ? await this.expressionReviewerRecordsRepository.findOneBy({ userId }) : null;
		const matchedCondRoles = roles.filter(r => r.target === 'conditional' && this.evalCond(user!, userProfile!, assignedRoles, r.condFormula, reviewerRecord));
		return [...assignedRoles, ...matchedCondRoles];
	}

	/**
	 * 指定ユーザーのバッジロール一覧取得
	 */
	@bindThis
	public async getUserBadgeRoles(userId: MiUser['id']) {
		const now = Date.now();
		let assigns = await this.roleAssignmentByUserIdCache.fetch(userId, () => this.roleAssignmentsRepository.findBy({ userId }));
		// 期限切れのロールを除外
		assigns = assigns.filter(a => a.expiresAt == null || (a.expiresAt.getTime() > now));
		const roles = await this.rolesCache.fetch(() => this.rolesRepository.findBy({}));
		const assignedRoles = roles.filter(r => assigns.map(x => x.roleId).includes(r.id));
		const assignedBadgeRoles = assignedRoles.filter(r => r.asBadge);
		const badgeCondRoles = roles.filter(r => r.asBadge && (r.target === 'conditional'));
		if (badgeCondRoles.length > 0) {
			const user = roles.some(r => r.target === 'conditional') ? await this.cacheService.findUserById(userId) : null;
			const userProfile = roles.some(r => r.target === 'conditional' && this.hasSpecificCondFormula(r.condFormula, 'isEmailVerified', 'isTwoFactorEnabled', 'isPasswordLessLoginEnabled')) && await this.cacheService.userProfileCache.get(userId) || null;
			const reviewerRecord = badgeCondRoles.some(r => this.hasSpecificCondFormula(r.condFormula, 'expressionReviewKappaMoreThanOrEq', 'expressionReviewCountMoreThanOrEq')) ? await this.expressionReviewerRecordsRepository.findOneBy({ userId }) : null;
			const matchedBadgeCondRoles = badgeCondRoles.filter(r => this.evalCond(user!, userProfile!, assignedRoles, r.condFormula, reviewerRecord));
			return [...assignedBadgeRoles, ...matchedBadgeCondRoles];
		} else {
			return assignedBadgeRoles;
		}
	}

	@bindThis
	public async getUserPolicies(userId: MiUser['id'] | null): Promise<RolePolicies> {
		const basePolicies = { ...DEFAULT_POLICIES, ...this.meta.policies };

		if (userId == null) return basePolicies;

		const roles = await this.getUserRoles(userId);

		function calc<T extends keyof RolePolicies>(name: T, aggregate: (values: RolePolicies[T][]) => RolePolicies[T]) {
			if (roles.length === 0) return aggregate([basePolicies[name]]);

			const policies = roles.map(role => role.policies[name] ?? { priority: 0, useDefault: true });

			const p2 = policies.filter(policy => policy.priority === 2);
			if (p2.length > 0) return aggregate(p2.map(policy => policy.useDefault ? basePolicies[name] : policy.value));

			const p1 = policies.filter(policy => policy.priority === 1);
			if (p1.length > 0) return aggregate(p1.map(policy => policy.useDefault ? basePolicies[name] : policy.value));

			return aggregate(policies.map(policy => policy.useDefault ? basePolicies[name] : policy.value));
		}

		function aggregateChatAvailability(vs: RolePolicies['chatAvailability'][]) {
			if (vs.some(v => v === 'available')) return 'available';
			if (vs.some(v => v === 'readonly')) return 'readonly';
			return 'unavailable';
		}

		const serverMaxFileSizeMb = Math.floor(this.config.maxFileSize / (1024 * 1024));

		return {
			gtlAvailable: calc('gtlAvailable', vs => vs.some(v => v === true)),
			ltlAvailable: calc('ltlAvailable', vs => vs.some(v => v === true)),
			canPublicNote: calc('canPublicNote', vs => vs.some(v => v === true)),
			mentionLimit: calc('mentionLimit', vs => Math.max(...vs)),
			canInvite: calc('canInvite', vs => vs.some(v => v === true)),
			inviteLimit: calc('inviteLimit', vs => Math.max(...vs)),
			inviteLimitCycle: calc('inviteLimitCycle', vs => Math.max(...vs)),
			inviteExpirationTime: calc('inviteExpirationTime', vs => Math.max(...vs)),
			canManageCustomEmojis: calc('canManageCustomEmojis', vs => vs.some(v => v === true)),
			canManageAvatarDecorations: calc('canManageAvatarDecorations', vs => vs.some(v => v === true)),
			canManageAds: calc('canManageAds', vs => vs.some(v => v === true)),
			canSearchNotes: calc('canSearchNotes', vs => vs.some(v => v === true)),
			canSearchUsers: calc('canSearchUsers', vs => vs.some(v => v === true)),
			canUseTranslator: calc('canUseTranslator', vs => vs.some(v => v === true)),
			canHideAds: calc('canHideAds', vs => vs.some(v => v === true)),
			canCreateChannel: calc('canCreateChannel', vs => vs.some(v => v === true)),
			canCreateGameRoom: calc('canCreateGameRoom', vs => vs.some(v => v === true)),
			canPlayGames: calc('canPlayGames', vs => vs.some(v => v === true)),
			canAppearInFeed: calc('canAppearInFeed', vs => vs.some(v => v === true)),
			driveCapacityMb: calc('driveCapacityMb', vs => Math.max(...vs)),
			driveUploadBandwidthDurationHrCapacityMbPairs: calc('driveUploadBandwidthDurationHrCapacityMbPairs', vs => vs.flat()),
			selfAssignability: calc('selfAssignability', vs => vs.flat()),
			maxFileSizeMb: calc('maxFileSizeMb', vs => Math.min(serverMaxFileSizeMb, Math.max(...vs))),
			alwaysMarkNsfw: calc('alwaysMarkNsfw', vs => vs.some(v => v === true)),
			canUpdateBioMedia: calc('canUpdateBioMedia', vs => vs.some(v => v === true)),
			pinLimit: calc('pinLimit', vs => Math.max(...vs)),
			antennaLimit: calc('antennaLimit', vs => Math.max(...vs)),
			wordMuteLimit: calc('wordMuteLimit', vs => Math.max(...vs)),
			webhookLimit: calc('webhookLimit', vs => Math.max(...vs)),
			clipLimit: calc('clipLimit', vs => Math.max(...vs)),
			noteEachClipsLimit: calc('noteEachClipsLimit', vs => Math.max(...vs)),
			userListLimit: calc('userListLimit', vs => Math.max(...vs)),
			userEachUserListsLimit: calc('userEachUserListsLimit', vs => Math.max(...vs)),
			rateLimitFactor: calc('rateLimitFactor', vs => Math.max(...vs)),
			avatarDecorationLimit: calc('avatarDecorationLimit', vs => Math.max(...vs)),
			canImportAntennas: calc('canImportAntennas', vs => vs.some(v => v === true)),
			canImportBlocking: calc('canImportBlocking', vs => vs.some(v => v === true)),
			canImportFollowing: calc('canImportFollowing', vs => vs.some(v => v === true)),
			canImportMuting: calc('canImportMuting', vs => vs.some(v => v === true)),
			canImportUserLists: calc('canImportUserLists', vs => vs.some(v => v === true)),
			chatAvailability: calc('chatAvailability', aggregateChatAvailability),
			uploadableFileTypes: calc('uploadableFileTypes', vs => {
				const set = new Set<string>();
				for (const v of vs) {
					for (const type of v) {
						if (type.trim() === '') continue;
						set.add(type.trim());
					}
				}
				return [...set];
			}),
			noteDraftLimit: calc('noteDraftLimit', vs => Math.max(...vs)),
			scheduledNoteLimit: calc('scheduledNoteLimit', vs => Math.max(...vs)),
			watermarkAvailable: calc('watermarkAvailable', vs => vs.some(v => v === true)),
			canCreateExpressionPack: calc('canCreateExpressionPack', vs => vs.some(v => v === true)),
			expressionPackDraftLimit: calc('expressionPackDraftLimit', vs => Math.max(...vs)),
			emojiEachExpressionPackVersionsLimit: calc('emojiEachExpressionPackVersionsLimit', vs => Math.max(...vs)),
			canReviewExpressionPack: calc('canReviewExpressionPack', vs => vs.some(v => v === true)),
			canNominateExpressionPack: calc('canNominateExpressionPack', vs => vs.some(v => v === true)),
			canRequestExpressionPack: calc('canRequestExpressionPack', vs => vs.some(v => v === true)),
			expressionPackRequestLimit: calc('expressionPackRequestLimit', vs => Math.max(...vs)),
			canCreateExpressionPackRequestRegulation: calc('canCreateExpressionPackRequestRegulation', vs => vs.some(v => v === true)),
		};
	}

	@bindThis
	public async isModerator(user: { id: MiUser['id'] } | null): Promise<boolean> {
		if (user == null) return false;
		return (this.meta.rootUserId === user.id) || (await this.getUserRoles(user.id)).some(r => r.isModerator || r.isAdministrator);
	}

	@bindThis
	public async isAdministrator(user: { id: MiUser['id'] } | null): Promise<boolean> {
		if (user == null) return false;
		return (this.meta.rootUserId === user.id) || (await this.getUserRoles(user.id)).some(r => r.isAdministrator);
	}

	@bindThis
	public async isExplorable(role: { id: MiRole['id'] } | null): Promise<boolean> {
		if (role == null) return false;
		const check = await this.rolesRepository.findOneBy({ id: role.id });
		if (check == null) return false;
		return check.isExplorable;
	}

	/**
	 * モデレーター権限のロールが割り当てられているユーザID一覧を取得する.
	 *
	 * @param opts.includeAdmins 管理者権限も含めるか(デフォルト: true)
	 * @param opts.includeRoot rootユーザも含めるか(デフォルト: false)
	 * @param opts.excludeExpire 期限切れのロールを除外するか(デフォルト: false)
	 */
	@bindThis
	public async getModeratorIds(opts?: {
		includeAdmins?: boolean,
		includeRoot?: boolean,
		excludeExpire?: boolean,
	}): Promise<MiUser['id'][]> {
		const includeAdmins = opts?.includeAdmins ?? true;
		const includeRoot = opts?.includeRoot ?? false;
		const excludeExpire = opts?.excludeExpire ?? false;

		const roles = await this.rolesCache.fetch(() => this.rolesRepository.findBy({}));
		const moderatorRoles = includeAdmins
			? roles.filter(r => r.isModerator || r.isAdministrator)
			: roles.filter(r => r.isModerator);

		const assigns = moderatorRoles.length > 0
			? await this.roleAssignmentsRepository.findBy({ roleId: In(moderatorRoles.map(r => r.id)) })
			: [];

		// Setを経由して重複を除去（ユーザIDは重複する可能性があるので）
		const now = Date.now();
		const resultSet = new Set(
			assigns
				.filter(it =>
					(excludeExpire)
						? (it.expiresAt == null || it.expiresAt.getTime() > now)
						: true,
				)
				.map(a => a.userId),
		);

		if (includeRoot && this.meta.rootUserId) {
			resultSet.add(this.meta.rootUserId);
		}

		return [...resultSet].sort((x, y) => x.localeCompare(y));
	}

	@bindThis
	public async getModerators(opts?: {
		includeAdmins?: boolean,
		includeRoot?: boolean,
		excludeExpire?: boolean,
	}): Promise<MiUser[]> {
		const ids = await this.getModeratorIds(opts);
		return ids.length > 0
			? await this.usersRepository.findBy({
				id: In(ids),
			})
			: [];
	}

	@bindThis
	public async getAdministratorIds(): Promise<MiUser['id'][]> {
		const roles = await this.rolesCache.fetch(() => this.rolesRepository.findBy({}));
		const administratorRoles = roles.filter(r => r.isAdministrator);
		const assigns = administratorRoles.length > 0 ? await this.roleAssignmentsRepository.findBy({
			roleId: In(administratorRoles.map(r => r.id)),
		}) : [];
		// TODO: isRootなアカウントも含める
		// Setを経由して重複を除去（ユーザIDは重複する可能性があるので）
		return [...new Set(assigns.map(a => a.userId))].sort((x, y) => x.localeCompare(y));
	}

	@bindThis
	public async getAdministrators(): Promise<MiUser[]> {
		const ids = await this.getAdministratorIds();
		const users = ids.length > 0 ? await this.usersRepository.findBy({
			id: In(ids),
		}) : [];
		return users;
	}

	@bindThis
	public async assign(userId: MiUser['id'], roleId: MiRole['id'], expiresAt: Date | null = null, moderator?: MiUser): Promise<void> {
		const now = Date.now();

		const role = await this.rolesRepository.findOneByOrFail({ id: roleId });

		const existing = await this.roleAssignmentsRepository.findOneBy({
			roleId: roleId,
			userId: userId,
		});

		if (existing) {
			if (existing.expiresAt && (existing.expiresAt.getTime() < now)) {
				await this.roleAssignmentsRepository.delete({
					roleId: roleId,
					userId: userId,
				});
			} else {
				throw new RoleService.AlreadyAssignedError();
			}
		}

		const created = await this.roleAssignmentsRepository.insertOne({
			id: this.idService.gen(now),
			expiresAt: expiresAt,
			roleId: roleId,
			userId: userId,
		});

		this.rolesRepository.update(roleId, {
			lastUsedAt: new Date(),
		});

		this.globalEventService.publishInternalEvent('userRoleAssigned', created);

		const user = await this.usersRepository.findOneByOrFail({ id: userId });

		if (role.isPublic && user.host === null) {
			this.notificationService.createNotification(userId, 'roleAssigned', {
				roleId: roleId,
			});
		}

		if (moderator) {
			this.moderationLogService.log(moderator, 'assignRole', {
				roleId: roleId,
				roleName: role.name,
				userId: userId,
				userUsername: user.username,
				userHost: user.host,
				expiresAt: expiresAt ? expiresAt.toISOString() : null,
			});
		}
	}

	@bindThis
	public async unassign(userId: MiUser['id'], roleId: MiRole['id'], moderator?: MiUser): Promise<void> {
		const now = new Date();

		const existing = await this.roleAssignmentsRepository.findOneBy({ roleId, userId });
		if (existing == null) {
			throw new RoleService.NotAssignedError();
		} else if (existing.expiresAt && (existing.expiresAt.getTime() < now.getTime())) {
			await this.roleAssignmentsRepository.delete({
				roleId: roleId,
				userId: userId,
			});
			throw new RoleService.NotAssignedError();
		}

		await this.roleAssignmentsRepository.delete(existing.id);

		this.rolesRepository.update(roleId, {
			lastUsedAt: now,
		});

		this.globalEventService.publishInternalEvent('userRoleUnassigned', existing);

		if (moderator) {
			const [user, role] = await Promise.all([
				this.usersRepository.findOneByOrFail({ id: userId }),
				this.rolesRepository.findOneByOrFail({ id: roleId }),
			]);
			this.moderationLogService.log(moderator, 'unassignRole', {
				roleId: roleId,
				roleName: role.name,
				userId: userId,
				userUsername: user.username,
				userHost: user.host,
			});
		}
	}

	@bindThis
	public async addNoteToRoleTimeline(note: Packed<'Note'>): Promise<void> {
		const roles = await this.getUserRoles(note.userId);

		const redisPipeline = this.redisForTimelines.pipeline();

		for (const role of roles) {
			this.fanoutTimelineService.push(`roleTimeline:${role.id}`, note.id, 1000, redisPipeline);
			this.globalEventService.publishRoleTimelineStream(role.id, 'note', note);
		}

		redisPipeline.exec();
	}

	@bindThis
	private normalizeRoleTags(tags: string[] | undefined): string[] | undefined {
		if (tags == null) return undefined;
		return tags
			.map(tag => tag.trim())
			.filter(tag => tag !== '')
			.map(tag => tag.slice(0, 256));
	}

	@bindThis
	public async create(values: Partial<MiRole>, moderator?: MiUser): Promise<MiRole> {
		const date = new Date();
		const created = await this.rolesRepository.insertOne({
			id: this.idService.gen(date.getTime()),
			updatedAt: date,
			lastUsedAt: date,
			name: values.name,
			description: values.description,
			color: values.color,
			iconUrl: values.iconUrl,
			target: values.target,
			condFormula: values.condFormula,
			isPublic: values.isPublic,
			isAdministrator: values.isAdministrator,
			isModerator: values.isModerator,
			isExplorable: values.isExplorable,
			asBadge: values.asBadge,
			preserveAssignmentOnMoveAccount: values.preserveAssignmentOnMoveAccount,
			canEditMembersByModerator: values.canEditMembersByModerator,
			displayOrder: values.displayOrder,
			tags: this.normalizeRoleTags(values.tags),
			policies: values.policies,
		});

		this.globalEventService.publishInternalEvent('roleCreated', created);

		if (moderator) {
			this.moderationLogService.log(moderator, 'createRole', {
				roleId: created.id,
				role: created,
			});
		}

		return created;
	}

	@bindThis
	public async update(role: MiRole, params: Partial<MiRole>, moderator?: MiUser): Promise<void> {
		const date = new Date();
		const normalizedParams: Partial<MiRole> = {
			...params,
			tags: this.normalizeRoleTags(params.tags),
		};
		await this.rolesRepository.update(role.id, {
			updatedAt: date,
			...normalizedParams,
		});

		const updated = await this.rolesRepository.findOneByOrFail({ id: role.id });
		this.globalEventService.publishInternalEvent('roleUpdated', updated);

		if (moderator) {
			this.moderationLogService.log(moderator, 'updateRole', {
				roleId: role.id,
				before: role,
				after: updated,
			});
		}
	}

	@bindThis
	public async delete(role: MiRole, moderator?: MiUser): Promise<void> {
		await this.rolesRepository.delete({ id: role.id });
		this.globalEventService.publishInternalEvent('roleDeleted', role);

		if (moderator) {
			this.moderationLogService.log(moderator, 'deleteRole', {
				roleId: role.id,
				role: role,
			});
		}
	}

	@bindThis
	public dispose(): void {
		this.redisForSub.off('message', this.onMessage);
		this.roleAssignmentByUserIdCache.dispose();
	}

	@bindThis
	public onApplicationShutdown(signal?: string | undefined): void {
		this.dispose();
	}
}

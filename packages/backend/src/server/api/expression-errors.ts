/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { ExpressionReviewService } from '@/core/ExpressionReviewService.js';
import { ExpressionRequestService } from '@/core/ExpressionRequestService.js';
import { ExpressionDiscussionService } from '@/core/ExpressionDiscussionService.js';
import { ApiError } from './error.js';

export const expressionErrors = {
	invalidParam: {
		message: 'Invalid param.',
		code: 'INVALID_PARAM',
		id: '3d81ceae-475f-4600-b2a8-2bc116157532',
	},
	rolePermissionDenied: {
		message: 'You are not assigned to a required role.',
		code: 'ROLE_PERMISSION_DENIED',
		kind: 'permission',
		id: '7f86f06f-7e15-4057-8561-f4b6d4ac755a',
	},
	accessDenied: {
		message: 'Access denied.',
		code: 'ACCESS_DENIED',
		id: '08dfc44d-b41a-4bf9-8355-d677f76efca4',
	},
	noSuchPack: {
		message: 'No such expression pack.',
		code: 'NO_SUCH_PACK',
		id: 'd2dc1ff7-ebf9-4c42-8a05-a7edf6029ef2',
	},
	noSuchFile: {
		message: 'No such file.',
		code: 'NO_SUCH_FILE',
		id: '938fe451-a59a-49b8-8d7d-e1c9e514da14',
	},
	notAnImage: {
		message: 'The file specified as an emoji is not an image.',
		code: 'NOT_AN_IMAGE',
		id: '6c5e3751-e553-4354-affc-27666aca6529',
	},
	tooManyDrafts: {
		message: 'You cannot create drafts any more.',
		code: 'TOO_MANY_DRAFTS',
		id: '499a87db-fbaa-44d8-9b1c-eb09d818a6e1',
	},
	tooManyRequests: {
		message: 'You cannot create requests any more.',
		code: 'TOO_MANY_REQUESTS',
		id: 'cb9eced4-090b-4266-892a-8f31e59eb835',
	},
	tooManyEmojis: {
		message: 'Too many emojis.',
		code: 'TOO_MANY_EMOJIS',
		id: 'cc413ac2-1640-4d6d-a332-d17ae5af86a4',
	},
} as const;

export function toExpressionApiError(e: unknown): ApiError | null {
	if (e instanceof ExpressionReviewService.NoSuchPackError || e instanceof ExpressionRequestService.NoSuchPackError || e instanceof ExpressionDiscussionService.NoSuchPackError) return new ApiError(expressionErrors.noSuchPack);
	if (e instanceof ExpressionDiscussionService.InvalidParentError || e instanceof ExpressionDiscussionService.NoSuchPostError) return new ApiError(expressionErrors.invalidParam);
	if (e instanceof ExpressionRequestService.NotOwnerError) return new ApiError(expressionErrors.accessDenied);
	if (e instanceof ExpressionRequestService.NotPermittedError) return new ApiError(expressionErrors.rolePermissionDenied);
	if (e instanceof ExpressionRequestService.TooManyRequestsError) return new ApiError(expressionErrors.tooManyRequests);
	if (e instanceof ExpressionRequestService.InvalidRequestError) return new ApiError(expressionErrors.invalidParam);
	if (e instanceof ExpressionReviewService.NotOwnerError) return new ApiError(expressionErrors.accessDenied);
	if (e instanceof ExpressionReviewService.NotPermittedError) return new ApiError(expressionErrors.rolePermissionDenied);
	if (e instanceof ExpressionReviewService.NoSuchFileError) return new ApiError(expressionErrors.noSuchFile);
	if (e instanceof ExpressionReviewService.NotAnImageError) return new ApiError(expressionErrors.notAnImage);
	if (e instanceof ExpressionReviewService.TooManyDraftsError) return new ApiError(expressionErrors.tooManyDrafts);
	if (e instanceof ExpressionReviewService.TooManyEmojisError) return new ApiError(expressionErrors.tooManyEmojis);
	if (
		e instanceof ExpressionReviewService.NoSuchVersionError ||
		e instanceof ExpressionReviewService.InvalidItemError ||
		e instanceof ExpressionReviewService.InvalidStatusError ||
		e instanceof ExpressionReviewService.NoChecklistError ||
		e instanceof ExpressionReviewService.NotEnoughHeartsError
	) return new ApiError(expressionErrors.invalidParam);
	return null;
}

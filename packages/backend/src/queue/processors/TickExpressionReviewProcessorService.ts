/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { bindThis } from '@/decorators.js';
import { ExpressionReviewService } from '@/core/ExpressionReviewService.js';
import { ExpressionRequestService } from '@/core/ExpressionRequestService.js';

@Injectable()
export class TickExpressionReviewProcessorService {
	constructor(
		private expressionReviewService: ExpressionReviewService,
		private expressionRequestService: ExpressionRequestService,
	) {
	}

	@bindThis
	public async process(): Promise<void> {
		await this.expressionReviewService.tick();
		await this.expressionRequestService.tick();
	}
}

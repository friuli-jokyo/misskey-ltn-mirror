/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { create } from 'content-disposition';
import { extRegExp } from '@/misc/correct-filename.js';

const maxFilenameBytes = 255;
const encoder = new TextEncoder();

function truncateFilename(filename: string): string {
	if (Buffer.byteLength(filename) <= maxFilenameBytes) return filename;
	const ext = extRegExp.exec(filename)?.[0] ?? '';
	const suffix = ext.length < maxFilenameBytes ? ext : '';
	const { read } = encoder.encodeInto(filename, new Uint8Array(maxFilenameBytes - suffix.length));
	return filename.slice(0, read) + suffix;
}

export function contentDisposition(type: 'inline' | 'attachment', filename: string): string {
	const truncated = truncateFilename(filename);
	const fallback = truncated.replace(/[^\w.-]/g, '_');
	return create(truncated, { type, fallback });
}

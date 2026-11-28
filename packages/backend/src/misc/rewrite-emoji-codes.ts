/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import * as mfm from 'mfm-js';

export function rewriteEmojiCodes<T extends string | null | undefined>(text: T, codes: ReadonlyMap<string, string>): T {
	if (text == null || text === '' || codes.size === 0) return text;

	const nodes = mfm.parse(text);
	let changed = false;
	mfm.inspect(nodes, node => {
		if (node.type !== 'emojiCode') return;
		const to = codes.get(node.props.name);
		if (to == null || to === node.props.name) return;
		node.props.name = to;
		changed = true;
	});

	return (changed ? mfm.toString(nodes) : text) as T;
}

export function isEmojiCode(code: string): boolean {
	const nodes = mfm.parseSimple(`:${code}:`);
	return nodes.length === 1 && nodes[0].type === 'emojiCode' && nodes[0].props.name === code;
}

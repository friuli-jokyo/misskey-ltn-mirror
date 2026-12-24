/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/vue';
import { defineComponent } from 'vue';
import { DESIGNS } from 'misskey-games/daifugo/index.js';
import XIndex from '@/pages/daifugo/index.vue';
import XDesign from '@/pages/daifugo/room.design.vue';
import { components } from '@/components/index.js';
import { directives } from '@/directives/index.js';
import { i18n } from '@/i18n.js';

vi.mock('@/page.js', () => ({ definePage: () => {} }));
vi.mock('@/router.js', async load => ({ ...await load<object>(), useRouter: () => ({ pushByPath: () => {} }) }));
vi.mock('@/stream.js', () => ({ useStream: () => ({ useChannel: () => ({ on: () => {}, dispose: () => {} }) }) }));
vi.mock('@/i.js', async load => ({ ...await load<object>(), $i: { id: 'u0', policies: { canCreateGameRoom: true, canPlayGames: true } } }));
vi.mock('@/utility/misskey-api.js', () => ({ misskeyApi: async () => [] }));

afterEach(cleanup);

test('the list of rooms offers to create a room and to practise', () => {
	const { container } = render(XIndex, { global: { components: { ...components, PageWithHeader: defineComponent((_, { slots }) => () => slots.default?.()) }, directives } });
	expect([...container.querySelectorAll('button')].map(({ textContent }) => textContent.trim())).toEqual([i18n.ts.create, i18n.ts._bubbleGame.howToPlay]);
});

test('a player chooses one of the free colours', () => {
	const { container, emitted } = render(XDesign, { props: { design: { color: 0, pattern: 0 }, taken: new Set([2]) } });
	const buttons = [...container.querySelectorAll('button')];
	expect(buttons).toHaveLength(DESIGNS.colors);
	expect(buttons.filter(({ disabled }) => disabled)).toEqual([buttons[2]]);
	expect(new Set(buttons.map(button => button.querySelector('span')!.style.background)).size).toBe(DESIGNS.colors);
	buttons[7].click();
	expect(emitted('choose')).toEqual([[{ color: 7, pattern: 0 }]]);
});

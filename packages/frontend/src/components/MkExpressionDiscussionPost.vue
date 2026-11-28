<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div :class="$style.root">
	<div :class="$style.head">
		<i :class="[iconOf(post), $style.kindIcon]"></i>
		<MkAvatar v-if="post.user && post.kind !== 'event' && post.kind !== 'review'" :user="post.user" :class="$style.avatar" link preview/>
		<I18n v-if="eventText != null" :src="eventText" tag="span" :class="$style.eventText">
			<template #user><MkMention v-if="post.user" :username="post.user.username" :host="post.user.host ?? localHost"/></template>
			<template #status><MkExpressionStatus v-if="eventStatus != null" :status="eventStatus" :systemPack="pack.userId == null"/></template>
			<template #emoji><span class="_monospace">:{{ post.data?.code ?? '' }}:</span></template>
		</I18n>
		<MkA v-else-if="post.user" v-user-preview="post.user.id" :to="userPage(post.user)" :class="$style.name"><MkUserName :user="post.user"/></MkA>
		<span v-if="post.kind === 'request'" :class="$style.hearts"><i class="ti ti-heart"></i> {{ post.heartCount }}</span>
		<div :class="$style.info">
			<button v-if="post.kind === 'event'" class="_button" :class="$style.time" @mousedown.prevent="showMenu"><i class="ti ti-dots" :class="$style.timeMenu"></i><MkTime :time="post.createdAt"/></button>
			<MkTime v-else :time="post.createdAt" :class="$style.time"/>
		</div>
	</div>

	<div v-if="post.isDeleted" :class="$style.deleted"><i class="ti ti-trash"></i> {{ i18n.ts.deletedNote }}</div>

	<div v-if="post.kind === 'review' && post.judgements" :class="$style.judgements">
		<div v-for="judgement in unmetJudgements" :key="judgement.itemId" :class="$style.judgement">
			<i :class="['ti ti-x', $style.judgementIcon, $style.unmet]"></i>
			<MkExpressionChecklistItem :number="numberOf(judgement.itemId)" :text="itemTextOf(judgement.itemId)" :class="$style.judgementItem">
				<template v-for="expressionId in judgement.expressionIds" :key="expressionId">
					<img v-if="emojiUrlOf(expressionId)" :src="emojiUrlOf(expressionId)!" :class="$style.emojiImg" decoding="async"/>
				</template>
			</MkExpressionChecklistItem>
		</div>
		<details v-if="metJudgements.length > 0">
			<summary><i :class="['ti ti-check', $style.met]"></i> {{ metJudgements.length }}</summary>
			<div :class="$style.judgements">
				<div v-for="judgement in metJudgements" :key="judgement.itemId" :class="$style.judgement">
					<i :class="['ti ti-check', $style.judgementIcon, $style.met]"></i>
					<MkExpressionChecklistItem :number="numberOf(judgement.itemId)" :text="itemTextOf(judgement.itemId)" :class="$style.judgementItem"/>
				</div>
			</div>
		</details>
	</div>

	<div v-if="post.text" :class="$style.text"><Mfm :text="post.text" :author="post.user ?? undefined"/></div>

	<footer v-if="post.kind !== 'event'" :class="$style.footer">
		<button v-tooltip="i18n.ts.reply" :class="$style.footerButton" class="_button" @click="replying = !replying"><i class="ti ti-arrow-back-up"></i></button>
		<button v-if="menuItems.length > 0" :class="$style.footerButton" class="_button" @mousedown.prevent="showMenu"><i class="ti ti-dots"></i></button>
		<div v-if="isOpenRequest && (isPackOwner || isRequester)" :class="$style.commands">
			<template v-if="isPackOwner">
				<MkButton rounded primary @click="requestAction('expressions/requests/complete')"><i class="ti ti-arrow-right"></i> {{ i18n.ts._expressionPack._status.approved }}</MkButton>
				<MkButton rounded danger @click="requestAction('expressions/requests/reject')"><i class="ti ti-arrow-right"></i> {{ i18n.ts._expressionPack._status.graveyard }}</MkButton>
			</template>
			<MkButton v-else rounded danger @click="requestAction('expressions/requests/withdraw')"><i class="ti ti-arrow-right"></i> {{ i18n.ts._expressionPack._status.graveyard }}</MkButton>
		</div>
	</footer>

	<MkExpressionDiscussionForm
		v-if="replying"
		:packId="post.packId"
		:parentId="post.id"
		:kinds="replyKinds"
		:review="post.kind === 'request' ? { requestId: post.id, items: post.listItems ?? [], sendsPlatinumHeart: isPackOwner } : null"
		@posted="onPosted"
	/>

	<div v-if="children.length > 0" :class="$style.children">
		<MkExpressionDiscussionPost
			v-for="child in children"
			:key="child.id"
			:post="child"
			:posts="posts"
			:pack="pack"
			:emojis="emojis"
			@refresh="emit('refresh')"
		/>
	</div>
</div>
</template>

<script lang="ts">
import type * as MisskeyTypes from 'misskey-js';

const reviewOutcomeEvents = ['disqualified', 'heartsReset', 'platinumHearted'];

export function isHiddenExpressionEvent(post: MisskeyTypes.entities.ExpressionDiscussionPost, posts: MisskeyTypes.entities.ExpressionDiscussionPost[]): boolean {
	if (post.kind !== 'event' || post.event == null || !reviewOutcomeEvents.includes(post.event)) return false;
	const reviewId = post.data?.reviewId;
	if (reviewId == null) return false;
	return posts.some(x => x.kind === 'review' && x.id === reviewId) || (post.event === 'heartsReset' && posts.some(x => x.kind === 'event' && x.event === 'disqualified' && x.data?.reviewId === reviewId));
}
</script>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import * as Misskey from 'misskey-js';
import { userPage } from '@@/js/user.js';
import { host as localHost } from '@@/js/config.js';
import type { DiscussionFormKind } from '@/components/MkExpressionDiscussionForm.vue';
import type { ParameterizedString } from 'i18n';
import type { MenuItem } from '@/types/menu.js';
import MkButton from '@/components/MkButton.vue';
import MkMention from '@/components/MkMention.vue';
import MkExpressionStatus from '@/components/MkExpressionStatus.vue';
import MkExpressionDiscussionForm from '@/components/MkExpressionDiscussionForm.vue';
import MkExpressionChecklistItem from '@/components/MkExpressionChecklistItem.vue';
import { $i } from '@/i.js';
import { i18n } from '@/i18n.js';
import * as os from '@/os.js';
import { canActAs } from '@/utility/expression-policies.js';

type Post = Misskey.entities.ExpressionDiscussionPost;
type Status = keyof typeof i18n.ts._expressionPack._status;
type EventText = ParameterizedString<'user' | 'status' | 'emoji'>;

const props = defineProps<{
	post: Post;
	posts: Post[];
	pack: Misskey.entities.ExpressionPack;
	emojis: { id: string; url: string }[];
}>();

const emit = defineEmits<{
	(ev: 'refresh'): void;
}>();

const replying = ref(false);

const unmetJudgements = computed(() => props.post.judgements?.filter(x => !x.met) ?? []);
const metJudgements = computed(() => props.post.judgements?.filter(x => x.met) ?? []);

function itemTextOf(itemId: string): string {
	return props.post.listItems?.find(item => item.id === itemId)?.text ?? itemId;
}

function numberOf(itemId: string): number {
	return (props.post.listItems?.findIndex(item => item.id === itemId) ?? -1) + 1;
}

const children = computed(() => props.posts.filter(x => x.parentId === props.post.id && !isHiddenExpressionEvent(x, props.posts)));
const isPackOwner = computed(() => canActAs(props.pack.userId));
const isRequester = computed(() => canActAs(props.post.userId));

const replyKinds = computed<DiscussionFormKind[]>(() => props.post.kind === 'request' && props.post.requestStatus === 'pending' ? ['comment', 'review'] : ['comment']);

const eventIcons: Record<string, string> = {
	heartsReset: 'ti ti-heart-off',
	updated: 'ti ti-pencil',
	platinumHearted: 'ti ti-heart-filled',
	disqualified: 'ti ti-heart-broken',
	revertedByChecklist: 'ti ti-list-check',
	revoked: 'ti ti-ban',
	withdrawn: 'ti ti-arrow-back-up',
	statusChanged: 'ti ti-arrow-right',
};

const eventStatuses: Partial<Record<string, Status>> = {
	created: 'wip',
	replaced: 'graveyard',
	submitted: 'pending',
	unsubmitted: 'wip',
	platinumHearted: 'qualified',
	disqualified: 'pending',
	revertedByChecklist: 'pending',
	approved: 'approved',
	graveyarded: 'graveyard',
	revoked: 'graveyard',
	withdrawn: 'graveyard',
	rejected: 'graveyard',
	abandoned: 'graveyard',
};

function eventTextOf(post: Post): EventText | null {
	const data = post.data ?? {};
	const isVersion = post.versionId != null;
	switch (post.event) {
		case 'created': return i18n.ts._expressionPack._events.created;
		case 'replaced': return i18n.ts._expressionPack._events.replaced;
		case 'submitted': return i18n.ts._expressionPack._events.submitted;
		case 'unsubmitted': return i18n.ts._expressionPack._events.unsubmitted;
		case 'platinumHearted': return i18n.ts._expressionPack._events.platinumHearted;
		case 'disqualified': return i18n.ts._expressionPack._events.disqualified;
		case 'updated': return i18n.ts._expressionPack._events.updated;
		case 'rejected': return i18n.ts._expressionPack._events.rejected;
		case 'statusChanged': return i18n.ts._expressionPack._events.statusChanged;
		case 'heartsReset': return data.regulationId != null ? i18n.ts._expressionPack._events.heartsResetByRegulation : i18n.ts._expressionPack._events.heartsResetByReview;
		case 'revertedByChecklist': return data.fromQualified === true ? i18n.ts._expressionPack._events.revertedByChecklistToStatus : i18n.ts._expressionPack._events.revertedByChecklist;
		case 'approved': return isVersion ? i18n.ts._expressionPack._events.approvedByPeriod : i18n.ts._expressionPack._events.approvedByOwner;
		case 'graveyarded': return data.cause === 'revoke' ? i18n.ts._expressionPack._events.graveyardedByRevoke : data.cause === 'accountDeletion' ? i18n.ts._expressionPack._events.graveyardedByAccountDeletion : i18n.ts._expressionPack._events.graveyardedByPeriod;
		case 'revoked': return i18n.ts._expressionPack._events.graveyardedByRevoke;
		case 'withdrawn': return isVersion ? i18n.ts._expressionPack._events.withdrawnByModerator : i18n.ts._expressionPack._events.withdrawnByRequester;
		case 'abandoned': return i18n.ts._expressionPack._events.graveyardedByPeriod;
		default: return null;
	}
}

const reviewEvent = computed(() => {
	if (props.post.kind !== 'review') return null;
	const events = props.posts.filter(x => x.kind === 'event' && x.data?.reviewId === props.post.id);
	for (const type of reviewOutcomeEvents) {
		const found = events.find(x => x.event === type);
		if (found != null) return found;
	}
	return null;
});

const eventText = computed<EventText | null>(() => {
	if (props.post.kind !== 'review') return eventTextOf(props.post);
	if (reviewEvent.value != null) return eventTextOf(reviewEvent.value);
	return props.post.judgements?.every(x => x.met) ? i18n.ts._expressionPack._events.hearted : i18n.ts._expressionPack._events.issued;
});

const eventStatus = computed(() => {
	const event = reviewEvent.value?.event ?? props.post.event;
	if (event === 'statusChanged') return ((reviewEvent.value ?? props.post).data?.to as Status | undefined) ?? null;
	return event != null ? eventStatuses[event] ?? null : null;
});

function iconOf(post: Post): string {
	switch (post.kind) {
		case 'comment': return 'ti ti-message';
		case 'review': return (reviewEvent.value?.event != null ? eventIcons[reviewEvent.value.event] : null) ?? (post.judgements?.every(x => x.met) ? 'ti ti-heart' : 'ti ti-alert-triangle');
		case 'request': return 'ti ti-message-plus';
		case 'event': return (post.event != null ? eventIcons[post.event] : null) ?? 'ti ti-settings';
	}
}

function emojiUrlOf(id: string): string | null {
	return props.emojis.find(x => x.id === id)?.url ?? null;
}

async function requestAction(endpoint: 'expressions/requests/complete' | 'expressions/requests/reject' | 'expressions/requests/withdraw') {
	await os.apiWithDialog(endpoint, { requestId: props.post.id });
	emit('refresh');
}

async function editRequest() {
	const { canceled, result } = await os.inputText({ default: props.post.text ?? '' });
	if (canceled || result == null || result.trim().length === 0) return;
	await os.apiWithDialog('expressions/requests/update', { requestId: props.post.id, text: result });
	emit('refresh');
}

const isOpenRequest = computed(() => props.post.kind === 'request' && !props.post.isDeleted && (props.post.requestStatus === 'pending' || props.post.requestStatus === 'qualified'));

const menuItems = computed<MenuItem[]>(() => {
	const items: MenuItem[] = [];
	if (props.post.kind === 'event') {
		items.push({ text: i18n.ts.reply, icon: 'ti ti-arrow-back-up', action: () => { replying.value = !replying.value; } });
	}
	if (isOpenRequest.value && isRequester.value && props.post.requestStatus === 'pending') {
		items.push({ text: i18n.ts.edit, icon: 'ti ti-pencil', action: editRequest });
	}
	if ($i?.isModerator && props.post.kind !== 'event' && !props.post.isDeleted) {
		if (items.length > 0) items.push({ type: 'divider' });
		items.push({ text: i18n.ts.delete, icon: 'ti ti-trash', danger: true, action: deletePost });
	}
	return items;
});

function showMenu(ev: MouseEvent) {
	os.popupMenu(menuItems.value, ev.currentTarget ?? ev.target);
}

async function deletePost() {
	const { canceled } = await os.confirm({ type: 'warning', text: i18n.ts.deleteConfirm });
	if (canceled) return;
	await os.apiWithDialog('admin/expressions/discussions/delete', { postId: props.post.id });
	emit('refresh');
}

function onPosted() {
	replying.value = false;
	emit('refresh');
}
</script>

<style lang="scss" module>
.root {
	display: flex;
	flex-direction: column;
	gap: 6px;
}

.head {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	font-size: 0.9em;
}

.kindIcon {
	opacity: 0.7;
}

.avatar {
	width: 1.5em;
	height: 1.5em;
}

.name {
	font-weight: bold;
}

.eventText {
	min-width: 0;
}

.hearts {
	opacity: 0.8;
}

.info {
	margin-left: auto;
	opacity: 0.6;
}

.time {
	color: inherit;
}

.timeMenu {
	margin-right: 4px;
}

.judgements {
	display: flex;
	flex-direction: column;
	gap: 6px;
}

.judgement {
	display: flex;
	align-items: flex-start;
	gap: 6px;
}

.judgementIcon {
	line-height: 24px;
}

.judgementItem {
	flex: 1;
	min-width: 0;
}

.met {
	color: var(--MI_THEME-success);
}

.unmet {
	color: var(--MI_THEME-error);
}

.emojiImg {
	height: 1.5em;
}

.text {
	white-space: pre-wrap;
}

.deleted {
	opacity: 0.6;
}

.footer {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	margin-bottom: -8px;
}

.commands {
	display: flex;
	gap: 8px;
	margin-left: auto;
}

.footerButton {
	margin: 0;
	padding: 8px;
	color: color-mix(in srgb, var(--MI_THEME-panel), var(--MI_THEME-fg) 70%);

	& + & {
		margin-left: 20px;
	}

	&:hover {
		color: var(--MI_THEME-fgHighlighted);
	}
}

.children {
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding-left: 12px;
	border-left: 2px solid var(--MI_THEME-divider);
}
</style>

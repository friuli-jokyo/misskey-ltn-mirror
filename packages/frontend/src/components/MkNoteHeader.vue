<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<header :class="$style.root">
	<div v-user-preview="mock ? null : note.user.id" :class="[$style.name, { [$style.nameDisabled]: !mock && !note.anonymouslySendToUser && !note.anonymousChannelUsername }]">
		<I18n v-if="!mock && note.anonymouslySendToUser" :src="i18n.ts.anonymouslySendToUser" tag="span">
			<template #user>
				<MkA v-user-preview="note.anonymouslySendToUser.id" :to="userPage(note.anonymouslySendToUser)">
					<MkUserName :user="note.anonymouslySendToUser"/>
				</MkA>
			</template>
		</I18n>
		<MkUserName v-else :user="mock ? note.user : userOf(note)"/>
	</div>
	<MkA v-user-preview="note.user.id" :class="[$style.name, { [$style.nameLinkDisabled]: mock || note.anonymouslySendToUser || note.anonymousChannelUsername }]" :to="userPage(userOf(note))">
		<MkUserName :user="userOf(note)"/>
	</MkA>
	<div :class="[$style.isBot, { [$style.isBotDisabled]: !note.user.isBot }]">{{ note.user.isBot ? (note.user.username.includes('.') && note.user.host === null ? 'system' : 'bot') : '' }}</div>
	<div :class="[$style.username, { [$style.usernameDisabled]: note.anonymouslySendToUser || note.anonymousChannelUsername }]"><MkAcct :user="userOf(note)"/></div>
	<div :class="[$style.badgeRoles, { [$style.badgeRolesDisabled]: !note.user.badgeRoles }]">
		<img v-for="(role, i) in note.user.badgeRoles ?? []" :key="i" v-tooltip="role.name" :class="$style.badgeRole" :src="role.iconUrl!" :alt="role.name"/>
	</div>
	<div :class="$style.info">
		<div v-if="mock">
			<MkTime :time="note.createdAt" colored/>
		</div>
		<MkA v-else :to="notePage(note)">
			<MkTime :time="note.createdAt" colored/>
		</MkA>
		<span v-tooltip="i18n.ts._visibility[note.visibility]" :class="{ [$style.visibilityDisabled]: note.visibility === 'public' }" style="margin-left: 0.5em;">
			<i class="ti" :class="{ public: $style.iconPublic, home: $style.iconHome, followers: $style.iconFollowers, specified: $style.iconSpecified }[note.visibility]"></i>
		</span>
		<span :class="{ [$style.localOnlyDisabled]: !note.localOnly }" style="margin-left: 0.5em;" :title="i18n.ts._visibility['disableFederation']"><i class="ti ti-rocket-off"></i></span>
		<span v-tooltip="note.channel?.name" :class="{ [$style.channelDisabled]: !note.channel }" style="margin-left: 0.5em;"><i class="ti ti-device-tv"></i></span>
	</div>
</header>
</template>

<script lang="ts" setup>
import { inject } from 'vue';
import * as Misskey from 'misskey-js';
import { hostname } from '@@/js/config.js';
import { i18n } from '@/i18n.js';
import { notePage } from '@@/js/note.js';
import { userPage } from '@@/js/user.js';
import { DI } from '@/di.js';

defineProps<{
	note: Misskey.entities.Note;
}>();

function userOf(note: Misskey.entities.Note): Misskey.entities.User {
	if (note.anonymouslySendToUser) return note.anonymouslySendToUser;
	return note.anonymousChannelUsername ? { ...note.user, username: note.anonymousChannelUsername, avatarUrl: `${location.origin}/identicon/@${note.anonymousChannelUsername}@${hostname}` } : note.user;
}

const mock = inject(DI.mock, false);
</script>

<style lang="scss" module>
.root {
	display: flex;
	align-items: baseline;
	white-space: nowrap;
}

.name {
	flex-shrink: 1;
	display: block;
	margin: 0 .5em 0 0;
	padding: 0;
	overflow: hidden;
	font-size: 1em;
	font-weight: bold;
	text-decoration: none;
	text-overflow: ellipsis;

	&:hover {
		text-decoration: underline;
	}
}

.isBot {
	flex-shrink: 0;
	align-self: center;
	margin: 0 .5em 0 0;
	padding: 1px 6px;
	font-size: 80%;
	border: solid 0.5px var(--MI_THEME-divider);
	border-radius: 3px;
}

.username {
	flex-shrink: 9999999;
	margin: 0 .5em 0 0;
	overflow: hidden;
	text-overflow: ellipsis;
}

.info {
	flex-shrink: 0;
	margin-left: auto;
	font-size: 0.9em;
}

.badgeRoles {
	margin: 0 .5em 0 0;
}

.badgeRole {
	height: 1.3em;
	vertical-align: -20%;

	& + .badgeRole {
		margin-left: 0.2em;
	}
}

%ti-world { content: "\eb54"; }
%ti-home { content: "\eac1"; }
%ti-lock { content: "\eae2"; }
%ti-mail { content: "\eae5"; }

.iconPublic::before {
	@extend %ti-world;
}

.iconHome::before {
	@extend %ti-home;
}

.iconFollowers::before {
	@extend %ti-lock;
}

.iconSpecified::before {
	@extend %ti-mail;
}

.visibilityDisabled,
.localOnlyDisabled,
.channelDisabled,
.nameDisabled,
.nameLinkDisabled,
.usernameDisabled {
	color: transparent;
	user-select: none;
	position: absolute;
	pointer-events: none;
}

.isBotDisabled {
	margin: 0;
	padding: 0;
	border: none;
}

.badgeRolesDisabled {
	margin: 0;
}
</style>

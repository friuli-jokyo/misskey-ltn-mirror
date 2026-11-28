<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker path="/settings/preferences" :label="i18n.ts.preferences" :keywords="['general', 'preferences']" icon="ti ti-adjustments">
	<div class="_gaps_m">
		<MkFeatureBanner icon="/fluent-emoji/2699.png" color="#00ff9d">
			<SearchText>{{ i18n.ts._settings.preferencesBanner }}</SearchText>
		</MkFeatureBanner>

		<div class="_gaps_s">
			<SearchMarker v-slot="slotProps" :keywords="['general']">
				<MkFolder :defaultOpen="slotProps.isParentOfTarget">
					<template #label><SearchLabel>{{ i18n.ts.general }}</SearchLabel></template>
					<template #icon><SearchIcon><i class="ti ti-settings"></i></SearchIcon></template>

					<div class="_gaps_m">
						<SearchMarker :keywords="['language']">
							<MkSelect v-model="lang" :items="langs.map(x => ({ label: x[1], value: x[0] }))">
								<template #label><SearchLabel>{{ i18n.ts.uiLanguage }}</SearchLabel></template>
								<template #caption>
									<I18n :src="i18n.ts.i18nInfo" tag="span">
										<template #link>
											<MkLink url="https://crowdin.com/project/misskey">Crowdin</MkLink>
										</template>
									</I18n>
								</template>
							</MkSelect>
						</SearchMarker>

						<SearchMarker :keywords="['device', 'type', 'kind', 'smartphone', 'tablet', 'desktop']">
							<XOverridedDeviceKind/>
						</SearchMarker>

						<SearchMarker :keywords="['realtimemode']">
							<MkSwitch v-model="realtimeMode">
								<template #label><i class="ti ti-bolt"></i> <SearchLabel>{{ i18n.ts.realtimeMode }}</SearchLabel></template>
								<template #caption><SearchText>{{ i18n.ts._settings.realtimeMode_description }}</SearchText></template>
							</MkSwitch>
						</SearchMarker>

						<MkDisableSection :disabled="realtimeMode">
							<SearchMarker :keywords="['polling', 'interval']">
								<XPollingInterval/>
							</SearchMarker>
						</MkDisableSection>

						<div class="_gaps_s">
							<SearchMarker :keywords="['titlebar', 'show']">
								<XShowTitlebar/>
							</SearchMarker>

							<SearchMarker :keywords="['avatar', 'icon', 'decoration', 'show']">
								<XShowAvatarDecorations/>
							</SearchMarker>

							<SearchMarker :keywords="['follow', 'confirm', 'always']">
								<XAlwaysConfirmFollow/>
							</SearchMarker>

							<SearchMarker :keywords="['highlight', 'sensitive', 'nsfw', 'image', 'photo', 'picture', 'media', 'thumbnail']">
								<XHighlightSensitiveMedia/>
							</SearchMarker>

							<SearchMarker :keywords="['sensitive', 'nsfw', 'media', 'image', 'photo', 'picture', 'attachment', 'confirm']">
								<XConfirmWhenRevealingSensitiveMedia/>
							</SearchMarker>

							<SearchMarker :keywords="['mfm', 'enable', 'show', 'advanced']">
								<XAdvancedMfm/>
							</SearchMarker>

							<SearchMarker :keywords="['auto', 'load', 'auto', 'more', 'scroll']">
								<XEnableInfiniteScroll/>
							</SearchMarker>
						</div>

						<SearchMarker :keywords="['emoji', 'style', 'native', 'system', 'fluent', 'twemoji']">
							<XEmojiStyle/>
						</SearchMarker>
					</div>
				</MkFolder>
			</SearchMarker>

			<SearchMarker v-slot="slotProps" :keywords="['timeline', 'note']">
				<MkFolder :defaultOpen="slotProps.isParentOfTarget">
					<template #label><SearchLabel>{{ i18n.ts._settings.timelineAndNote }}</SearchLabel></template>
					<template #icon><SearchIcon><i class="ti ti-notes"></i></SearchIcon></template>

					<div class="_gaps_m">
						<div class="_gaps_s">
							<SearchMarker :keywords="['post', 'form', 'timeline']">
								<XShowFixedPostForm/>
							</SearchMarker>

							<SearchMarker :keywords="['post', 'form', 'timeline', 'channel']">
								<XShowFixedPostFormInChannel/>
							</SearchMarker>

							<SearchMarker :keywords="['renote']">
								<XCollapseRenotes/>
							</SearchMarker>

							<SearchMarker :keywords="['pinned', 'list']">
								<XPinnedUserLists/>
							</SearchMarker>
						</div>

						<hr>

						<div class="_gaps_m">
							<div class="_gaps_s">
								<SearchMarker :keywords="['hover', 'show', 'footer', 'action']">
									<XShowNoteActionsOnlyHover/>
								</SearchMarker>

								<SearchMarker :keywords="['footer', 'action', 'clip', 'show']">
									<XShowClipButtonInNoteFooter/>
								</SearchMarker>

				<SearchMarker :keywords="['footer', 'action', 'translate', 'show']">
					<XShowTranslateButtonInNoteFooter/>
				</SearchMarker>

				<SearchMarker :keywords="['renote', 'collapse']">
					<MkPreferenceContainer k="collapseRenotes">
						<MkSwitch v-model="collapseRenotes">
							<template #label><SearchLabel>{{ i18n.ts.collapseRenotes }}</SearchLabel></template>
						</MkSwitch>
					</MkPreferenceContainer>
				</SearchMarker>

								<SearchMarker :keywords="['reaction', 'confirm']">
									<XConfirmOnReact/>
								</SearchMarker>

								<SearchMarker :keywords="['image', 'photo', 'picture', 'media', 'thumbnail', 'quality', 'raw', 'attachment']">
									<XLoadRawImages/>
								</SearchMarker>

								<SearchMarker :keywords="['reaction', 'picker', 'contextmenu', 'open']">
									<XUseReactionPickerForContextMenu/>
								</SearchMarker>

								<SearchMarker :keywords="['reaction', 'order']">
									<XShowAvailableReactionsFirstInNote/>
								</SearchMarker>

								<SearchMarker :keywords="['timeline', 'reply', 'show']">
									<XShowTimelineReplies/>
								</SearchMarker>

								<SearchMarker :keywords="['neighbor', 'local', 'timeline']">
									<XLocalNeighborNotes/>
								</SearchMarker>

								<SearchMarker :keywords="['neighbor', 'global', 'timeline']">
									<XGlobalNeighborNotes/>
								</SearchMarker>
							</div>

							<SearchMarker :keywords="['reaction', 'size', 'scale', 'display']">
								<XReactionsDisplaySize/>
							</SearchMarker>

							<SearchMarker :keywords="['reaction', 'size', 'adaptive']">
								<XAdaptiveReactionsDisplaySize/>
							</SearchMarker>

							<SearchMarker :keywords="['reaction', 'avatar', 'user']">
								<XShowReactedUserAvatars/>
							</SearchMarker>

							<SearchMarker :keywords="['reaction', 'size', 'scale', 'display', 'width', 'limit']">
								<XLimitWidthOfReaction/>
							</SearchMarker>

							<SearchMarker :keywords="['attachment', 'image', 'photo', 'picture', 'media', 'thumbnail', 'list', 'size', 'height']">
								<XMediaListWithOneImageAppearance/>
							</SearchMarker>

							<SearchMarker :keywords="['attachment', 'image', 'photo', 'picture', 'media', 'thumbnail', 'grid', 'wide', 'area']">
								<XShowMediaListByGridInWideArea/>
							</SearchMarker>

							<template v-if="instance.federation !== 'none'">
								<SearchMarker :keywords="['ticker', 'information', 'label', 'instance', 'server', 'host', 'federation']">
									<XInstanceTicker/>
								</SearchMarker>
							</template>

							<SearchMarker :keywords="['attachment', 'image', 'photo', 'picture', 'media', 'thumbnail', 'nsfw', 'sensitive', 'display', 'show', 'hide', 'visibility']">
								<XNsfw/>
							</SearchMarker>

							<SearchMarker :keywords="['cw', 'auto', 'open']">
								<XAutoOpenCws/>
							</SearchMarker>
						</div>
					</div>
				</MkFolder>
			</SearchMarker>

			<SearchMarker v-slot="slotProps" :keywords="['post', 'form']">
				<MkFolder :defaultOpen="slotProps.isParentOfTarget">
					<template #label><SearchLabel>{{ i18n.ts.postForm }}</SearchLabel></template>
					<template #icon><SearchIcon><i class="ti ti-edit"></i></SearchIcon></template>

					<div class="_gaps_m">
						<div class="_gaps_s">
							<SearchMarker :keywords="['remember', 'keep', 'note', 'cw']">
								<XKeepCw/>
							</SearchMarker>

							<SearchMarker :keywords="['remember', 'keep', 'note', 'visibility']">
								<XRememberNoteVisibility/>
							</SearchMarker>

							<SearchMarker :keywords="['visibility', 'dial', 'show']">
								<XShowNoteVisibilityDial/>
							</SearchMarker>

							<SearchMarker :keywords="['channel', 'post', 'form']">
								<XPostFormOnChannelShouldPostToChannel/>
							</SearchMarker>

							<SearchMarker :keywords="['mfm', 'enable', 'show', 'advanced', 'picker', 'form', 'function', 'fn']">
								<XEnableQuickAddMfmFunction/>
							</SearchMarker>
						</div>

						<SearchMarker :keywords="['default', 'note', 'visibility']">
							<MkDisableSection :disabled="rememberNoteVisibility">
								<MkFolder>
									<template #label><SearchLabel>{{ i18n.ts.defaultNoteVisibility }}</SearchLabel></template>
									<template v-if="defaultNoteVisibility === 'public'" #suffix>{{ i18n.ts._visibility.public }}</template>
									<template v-else-if="defaultNoteVisibility === 'home'" #suffix>{{ i18n.ts._visibility.home }}</template>
									<template v-else-if="defaultNoteVisibility === 'followers'" #suffix>{{ i18n.ts._visibility.followers }}</template>
									<template v-else-if="defaultNoteVisibility === 'specified'" #suffix>{{ i18n.ts._visibility.specified }}</template>

									<div class="_gaps_m">
										<XDefaultNoteVisibility/>

										<XDefaultNoteLocalOnly/>
									</div>
								</MkFolder>
							</MkDisableSection>
						</SearchMarker>
					</div>
				</MkFolder>
			</SearchMarker>

			<SearchMarker v-slot="slotProps" :keywords="['notification']">
				<MkFolder :defaultOpen="slotProps.isParentOfTarget">
					<template #label><SearchLabel>{{ i18n.ts.notifications }}</SearchLabel></template>
					<template #icon><SearchIcon><i class="ti ti-bell"></i></SearchIcon></template>

					<div class="_gaps_m">
						<SearchMarker :keywords="['group']">
							<XUseGroupedNotifications/>
						</SearchMarker>

						<SearchMarker :keywords="['position']">
							<XNotificationPosition/>
						</SearchMarker>

						<SearchMarker :keywords="['stack', 'axis', 'direction']">
							<XNotificationStackAxis/>
						</SearchMarker>

						<MkButton @click="testNotification">{{ i18n.ts._notification.checkNotificationBehavior }}</MkButton>
					</div>
				</MkFolder>
			</SearchMarker>

			<template v-if="$i.policies.chatAvailability !== 'unavailable'">
				<SearchMarker v-slot="slotProps" :keywords="['chat', 'messaging']">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts.directMessage }}</SearchLabel></template>
						<template #icon><SearchIcon><i class="ti ti-messages"></i></SearchIcon></template>

						<div class="_gaps_s">
							<SearchMarker :keywords="['show', 'sender', 'name']">
								<XChatShowSenderName/>
							</SearchMarker>

							<SearchMarker :keywords="['send', 'enter', 'newline']">
								<XChatSendOnEnter/>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>
			</template>

			<SearchMarker v-slot="slotProps" :keywords="['accessibility']">
				<MkFolder :defaultOpen="slotProps.isParentOfTarget">
					<template #label><SearchLabel>{{ i18n.ts.accessibility }}</SearchLabel></template>
					<template #icon><SearchIcon><i class="ti ti-accessible"></i></SearchIcon></template>

					<div class="_gaps_m">
						<MkFeatureBanner icon="/fluent-emoji/1f6b9.png" color="#0011ff">
							<SearchText>{{ i18n.ts._settings.accessibilityBanner }}</SearchText>
						</MkFeatureBanner>

						<div class="_gaps_s">
							<SearchMarker :keywords="['animation', 'motion', 'reduce']">
								<XAnimation/>
							</SearchMarker>

							<SearchMarker :keywords="['disable', 'animation', 'image', 'photo', 'picture', 'media', 'thumbnail', 'gif']">
								<XDisableShowingAnimatedImages/>
							</SearchMarker>

							<SearchMarker :keywords="['mfm', 'enable', 'show', 'animated']">
								<XAnimatedMfm/>
							</SearchMarker>

							<SearchMarker :keywords="['tabs', 'tabbar', 'bottom', 'under']">
								<XShowPageTabBarBottom/>
							</SearchMarker>

							<SearchMarker :keywords="['swipe', 'horizontal', 'tab']">
								<XEnableHorizontalSwipe/>
							</SearchMarker>

							<SearchMarker :keywords="['swipe', 'pull', 'refresh']">
								<XEnablePullToRefresh/>
							</SearchMarker>

							<SearchMarker :keywords="['keep', 'screen', 'display', 'on']">
								<XKeepScreenOn/>
							</SearchMarker>

							<SearchMarker :keywords="['native', 'system', 'video', 'audio', 'player', 'media']">
								<XUseNativeUiForVideoAudioPlayer/>
							</SearchMarker>

							<SearchMarker :keywords="['text', 'selectable']">
								<XMakeEveryTextElementsSelectable/>
							</SearchMarker>
						</div>

						<SearchMarker :keywords="['menu', 'style', 'popup', 'drawer']">
							<XMenuStyle/>
						</SearchMarker>

						<SearchMarker :keywords="['contextmenu', 'system', 'native']">
							<XContextMenu/>
						</SearchMarker>

						<SearchMarker :keywords="['font', 'size']">
							<MkRadios
								v-model="fontSize"
								:options="[
									{ value: null, label: 'Aa', labelStyle: 'font-size: 14px;' },
									{ value: '1', label: 'Aa', labelStyle: 'font-size: 15px;' },
									{ value: '2', label: 'Aa', labelStyle: 'font-size: 16px;' },
									{ value: '3', label: 'Aa', labelStyle: 'font-size: 17px;' },
								]"
							>
								<template #label><SearchLabel>{{ i18n.ts.fontSize }}</SearchLabel></template>
							</MkRadios>
						</SearchMarker>

						<SearchMarker :keywords="['font', 'system', 'native']">
							<MkSwitch v-model="useSystemFont">
								<template #label><SearchLabel>{{ i18n.ts.useSystemFont }}</SearchLabel></template>
							</MkSwitch>
						</SearchMarker>
					</div>
				</MkFolder>
			</SearchMarker>

			<SearchMarker v-slot="slotProps" :keywords="['performance']">
				<MkFolder :defaultOpen="slotProps.isParentOfTarget">
					<template #label><SearchLabel>{{ i18n.ts.performance }}</SearchLabel></template>
					<template #icon><SearchIcon><i class="ti ti-battery-vertical-eco"></i></SearchIcon></template>

					<div class="_gaps_s">
						<SearchMarker :keywords="['animation', 'motion', 'reduce']">
							<MkPreferenceContainer k="animation">
								<MkSwitch :modelValue="!reduceAnimation" @update:modelValue="v => reduceAnimation = !v">
									<template #label><SearchLabel>{{ i18n.ts._settings.uiAnimations }}</SearchLabel></template>
									<template #caption><SearchText>{{ i18n.ts.turnOffToImprovePerformance }}</SearchText></template>
								</MkSwitch>
							</MkPreferenceContainer>
						</SearchMarker>

						<SearchMarker :keywords="['animation', 'image', 'photo', 'picture', 'media', 'thumbnail', 'gif']">
							<MkPreferenceContainer k="disableShowingAnimatedImages">
								<MkSwitch :modelValue="!disableShowingAnimatedImages" @update:modelValue="v => disableShowingAnimatedImages = !v">
									<template #label><SearchLabel>{{ i18n.ts._settings.enableAnimatedImages }}</SearchLabel></template>
									<template #caption>
										<SearchText>{{ i18n.ts.turnOffToImprovePerformance }}</SearchText>
										<div>{{ i18n.ts.disableShowingAnimatedImages_caption }}</div>
									</template>
								</MkSwitch>
							</MkPreferenceContainer>
						</SearchMarker>

						<SearchMarker :keywords="['blur']">
							<XUseBlurEffect/>
						</SearchMarker>

						<SearchMarker :keywords="['blur', 'modal']">
							<XUseBlurEffectForModal/>
						</SearchMarker>

						<SearchMarker :keywords="['blurhash', 'image', 'photo', 'picture', 'thumbnail', 'placeholder']">
							<XEnableHighQualityImagePlaceholders/>
						</SearchMarker>

						<SearchMarker :keywords="['sticky']">
							<XUseStickyIcons/>
						</SearchMarker>

						<MkInfo>
							<div class="_gaps_s">
								<div>{{ i18n.ts._clientPerformanceIssueTip.title }}:</div>
								<div>
									<div><b>{{ i18n.ts._clientPerformanceIssueTip.makeSureDisabledAdBlocker }}</b></div>
									<div>{{ i18n.ts._clientPerformanceIssueTip.makeSureDisabledAdBlocker_description }}</div>
								</div>
								<div>
									<div><b>{{ i18n.ts._clientPerformanceIssueTip.makeSureDisabledCustomCss }}</b></div>
									<div>{{ i18n.ts._clientPerformanceIssueTip.makeSureDisabledCustomCss_description }}</div>
								</div>
								<div>
									<div><b>{{ i18n.ts._clientPerformanceIssueTip.makeSureDisabledAddons }}</b></div>
									<div>{{ i18n.ts._clientPerformanceIssueTip.makeSureDisabledAddons_description }}</div>
								</div>
							</div>
						</MkInfo>
					</div>
				</MkFolder>
			</SearchMarker>

			<SearchMarker v-slot="slotProps" :keywords="['datasaver']">
				<MkFolder :defaultOpen="slotProps.isParentOfTarget">
					<template #label><SearchLabel>{{ i18n.ts.dataSaver }}</SearchLabel></template>
					<template #icon><SearchIcon><i class="ti ti-antenna-bars-3"></i></SearchIcon></template>

					<XDataSaver/>
				</MkFolder>
			</SearchMarker>

			<SearchMarker v-slot="slotProps" :keywords="['other']">
				<MkFolder :defaultOpen="slotProps.isParentOfTarget">
					<template #label><SearchLabel>{{ i18n.ts.other }}</SearchLabel></template>
					<template #icon><SearchIcon><i class="ti ti-settings-cog"></i></SearchIcon></template>

					<div class="_gaps_m">
						<div class="_gaps_s">
							<SearchMarker :keywords="['avatar', 'icon', 'square']">
								<XSquareAvatars/>
							</SearchMarker>

							<SearchMarker :keywords="['url', 'preview', 'autoplay', 'player', 'embed']">
								<XAutoplayEmbededPlayerOfUrlPreview/>
							</SearchMarker>

							<SearchMarker :keywords="['url', 'preview', 'expand', 'player', 'embed']">
								<XExpandUrlPreviewAutomatically/>
							</SearchMarker>

							<SearchMarker :keywords="['effect', 'show']">
								<XEnableSeasonalScreenEffect/>
							</SearchMarker>

							<SearchMarker :keywords="['image', 'photo', 'picture', 'media', 'thumbnail', 'new', 'tab']">
								<XImageNewTab/>
							</SearchMarker>

							<SearchMarker :keywords="['follow', 'replies']">
								<XDefaultFollowWithReplies/>
							</SearchMarker>
						</div>

						<SearchMarker :keywords="['server', 'disconnect', 'reconnect', 'reload', 'streaming']">
							<XServerDisconnectedBehavior/>
						</SearchMarker>

						<SearchMarker :keywords="['cache', 'page']">
							<XNumberOfPageCache/>
						</SearchMarker>

						<SearchMarker :keywords="['ad', 'show']">
							<XForceShowAds/>
						</SearchMarker>

						<SearchMarker>
							<XHemisphere/>
						</SearchMarker>

						<SearchMarker :keywords="['emoji', 'dictionary', 'additional', 'extra']">
							<MkFolder>
								<template #label><SearchLabel>{{ i18n.ts.additionalEmojiDictionary }}</SearchLabel></template>
								<div class="_buttons">
									<template v-for="lang in emojiIndexLangs" :key="lang">
										<MkButton v-if="store.r.additionalUnicodeEmojiIndexes.value[lang]" danger @click="removeEmojiIndex(lang)"><i class="ti ti-trash"></i> {{ i18n.ts.remove }} ({{ getEmojiIndexLangName(lang) }})</MkButton>
										<MkButton v-else @click="downloadEmojiIndex(lang)"><i class="ti ti-download"></i> {{ getEmojiIndexLangName(lang) }}{{ store.r.additionalUnicodeEmojiIndexes.value[lang] ? ` (${ i18n.ts.installed })` : '' }}</MkButton>
									</template>
								</div>
							</MkFolder>
						</SearchMarker>
					</div>
				</MkFolder>
			</SearchMarker>
		</div>

		<hr>

		<div class="_gaps_s">
			<FormLink to="/settings/navbar"><template #icon><i class="ti ti-list"></i></template>{{ i18n.ts.navbar }}</FormLink>
			<FormLink to="/settings/statusbar"><template #icon><i class="ti ti-list"></i></template>{{ i18n.ts.statusbar }}</FormLink>
			<FormLink to="/settings/deck"><template #icon><i class="ti ti-columns"></i></template>{{ i18n.ts.deck }}</FormLink>
			<FormLink to="/settings/custom-css"><template #icon><i class="ti ti-code"></i></template>{{ i18n.ts.customCss }}</FormLink>
		</div>
	</div>
</SearchMarker>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { langs } from '@@/js/config.js';
import * as Misskey from 'misskey-js';
import MkSwitch from '@/components/MkSwitch.vue';
import MkSelect from '@/components/MkSelect.vue';
import MkRadios from '@/components/MkRadios.vue';
import MkFolder from '@/components/MkFolder.vue';
import MkButton from '@/components/MkButton.vue';
import MkDisableSection from '@/components/MkDisableSection.vue';
import FormLink from '@/components/form/link.vue';
import MkLink from '@/components/MkLink.vue';
import MkInfo from '@/components/MkInfo.vue';
import { store } from '@/store.js';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { miLocalStorage } from '@/local-storage.js';
import { prefer } from '@/preferences.js';
import MkPreferenceContainer from '@/components/MkPreferenceContainer.vue';
import MkFeatureBanner from '@/components/MkFeatureBanner.vue';
import { globalEvents } from '@/events.js';
import { claimAchievement } from '@/utility/achievements.js';
import { instance } from '@/instance.js';
import { ensureSignin } from '@/i.js';
import { genId } from '@/utility/id.js';
import { suggestReload } from '@/utility/reload-suggest.js';
import XPollingInterval from '@/preferences/controls/pollingInterval.vue';
import XShowTitlebar from '@/preferences/controls/showTitlebar.vue';
import XOverridedDeviceKind from '@/preferences/controls/overridedDeviceKind.vue';
import XShowAvatarDecorations from '@/preferences/controls/showAvatarDecorations.vue';
import XAlwaysConfirmFollow from '@/preferences/controls/alwaysConfirmFollow.vue';
import XHighlightSensitiveMedia from '@/preferences/controls/highlightSensitiveMedia.vue';
import XConfirmWhenRevealingSensitiveMedia from '@/preferences/controls/confirmWhenRevealingSensitiveMedia.vue';
import XAdvancedMfm from '@/preferences/controls/advancedMfm.vue';
import XEnableInfiniteScroll from '@/preferences/controls/enableInfiniteScroll.vue';
import XEmojiStyle from '@/preferences/controls/emojiStyle.vue';
import XShowFixedPostForm from '@/preferences/controls/showFixedPostForm.vue';
import XShowFixedPostFormInChannel from '@/preferences/controls/showFixedPostFormInChannel.vue';
import XCollapseRenotes from '@/preferences/controls/collapseRenotes.vue';
import XPinnedUserLists from '@/preferences/controls/pinnedUserLists.vue';
import XShowNoteActionsOnlyHover from '@/preferences/controls/showNoteActionsOnlyHover.vue';
import XShowClipButtonInNoteFooter from '@/preferences/controls/showClipButtonInNoteFooter.vue';
import XShowTranslateButtonInNoteFooter from '@/preferences/controls/showTranslateButtonInNoteFooter.vue';
import XConfirmOnReact from '@/preferences/controls/confirmOnReact.vue';
import XLoadRawImages from '@/preferences/controls/loadRawImages.vue';
import XUseReactionPickerForContextMenu from '@/preferences/controls/useReactionPickerForContextMenu.vue';
import XShowAvailableReactionsFirstInNote from '@/preferences/controls/showAvailableReactionsFirstInNote.vue';
import XShowTimelineReplies from '@/preferences/controls/showTimelineReplies.vue';
import XLocalNeighborNotes from '@/preferences/controls/localNeighborNotes.vue';
import XGlobalNeighborNotes from '@/preferences/controls/globalNeighborNotes.vue';
import XReactionsDisplaySize from '@/preferences/controls/reactionsDisplaySize.vue';
import XAdaptiveReactionsDisplaySize from '@/preferences/controls/adaptiveReactionsDisplaySize.vue';
import XShowReactedUserAvatars from '@/preferences/controls/showReactedUserAvatars.vue';
import XLimitWidthOfReaction from '@/preferences/controls/limitWidthOfReaction.vue';
import XMediaListWithOneImageAppearance from '@/preferences/controls/mediaListWithOneImageAppearance.vue';
import XShowMediaListByGridInWideArea from '@/preferences/controls/showMediaListByGridInWideArea.vue';
import XInstanceTicker from '@/preferences/controls/instanceTicker.vue';
import XNsfw from '@/preferences/controls/nsfw.vue';
import XAutoOpenCws from '@/preferences/controls/autoOpenCws.vue';
import XKeepCw from '@/preferences/controls/keepCw.vue';
import XRememberNoteVisibility from '@/preferences/controls/rememberNoteVisibility.vue';
import XShowNoteVisibilityDial from '@/preferences/controls/showNoteVisibilityDial.vue';
import XPostFormOnChannelShouldPostToChannel from '@/preferences/controls/postFormOnChannelShouldPostToChannel.vue';
import XEnableQuickAddMfmFunction from '@/preferences/controls/enableQuickAddMfmFunction.vue';
import XDefaultNoteVisibility from '@/preferences/controls/defaultNoteVisibility.vue';
import XDefaultNoteLocalOnly from '@/preferences/controls/defaultNoteLocalOnly.vue';
import XUseGroupedNotifications from '@/preferences/controls/useGroupedNotifications.vue';
import XNotificationPosition from '@/preferences/controls/notificationPosition.vue';
import XNotificationStackAxis from '@/preferences/controls/notificationStackAxis.vue';
import XChatShowSenderName from '@/preferences/controls/chat.showSenderName.vue';
import XChatSendOnEnter from '@/preferences/controls/chat.sendOnEnter.vue';
import XAnimation from '@/preferences/controls/animation.vue';
import XDisableShowingAnimatedImages from '@/preferences/controls/disableShowingAnimatedImages.vue';
import XAnimatedMfm from '@/preferences/controls/animatedMfm.vue';
import XShowPageTabBarBottom from '@/preferences/controls/showPageTabBarBottom.vue';
import XEnableHorizontalSwipe from '@/preferences/controls/enableHorizontalSwipe.vue';
import XEnablePullToRefresh from '@/preferences/controls/enablePullToRefresh.vue';
import XKeepScreenOn from '@/preferences/controls/keepScreenOn.vue';
import XUseNativeUiForVideoAudioPlayer from '@/preferences/controls/useNativeUiForVideoAudioPlayer.vue';
import XMakeEveryTextElementsSelectable from '@/preferences/controls/makeEveryTextElementsSelectable.vue';
import XMenuStyle from '@/preferences/controls/menuStyle.vue';
import XContextMenu from '@/preferences/controls/contextMenu.vue';
import XUseBlurEffect from '@/preferences/controls/useBlurEffect.vue';
import XUseBlurEffectForModal from '@/preferences/controls/useBlurEffectForModal.vue';
import XEnableHighQualityImagePlaceholders from '@/preferences/controls/enableHighQualityImagePlaceholders.vue';
import XUseStickyIcons from '@/preferences/controls/useStickyIcons.vue';
import XDataSaver from '@/preferences/controls/dataSaver.vue';
import XSquareAvatars from '@/preferences/controls/squareAvatars.vue';
import XAutoplayEmbededPlayerOfUrlPreview from '@/preferences/controls/autoplayEmbededPlayerOfUrlPreview.vue';
import XExpandUrlPreviewAutomatically from '@/preferences/controls/expandUrlPreviewAutomatically.vue';
import XEnableSeasonalScreenEffect from '@/preferences/controls/enableSeasonalScreenEffect.vue';
import XImageNewTab from '@/preferences/controls/imageNewTab.vue';
import XDefaultFollowWithReplies from '@/preferences/controls/defaultFollowWithReplies.vue';
import XServerDisconnectedBehavior from '@/preferences/controls/serverDisconnectedBehavior.vue';
import XNumberOfPageCache from '@/preferences/controls/numberOfPageCache.vue';
import XForceShowAds from '@/preferences/controls/forceShowAds.vue';
import XHemisphere from '@/preferences/controls/hemisphere.vue';

const $i = ensureSignin();

const lang = ref(miLocalStorage.getItem('lang'));
const realtimeMode = store.model('realtimeMode');

const collapseRenotes = prefer.model('collapseRenotes');
const showReactionsCount = prefer.model('showReactionsCount');
const defaultNoteVisibility = prefer.model('defaultNoteVisibility');
const rememberNoteVisibility = prefer.model('rememberNoteVisibility');
const reduceAnimation = prefer.model('animation', v => !v, v => !v);
const disableShowingAnimatedImages = prefer.model('disableShowingAnimatedImages');

const fontSize = ref(miLocalStorage.getItem('fontSize') as '1' | '2' | '3' | null);
const useSystemFont = ref(miLocalStorage.getItem('useSystemFont') != null);

watch(lang, () => {
	miLocalStorage.setItem('lang', lang.value as string);
});

watch(fontSize, () => {
	if (fontSize.value == null) {
		miLocalStorage.removeItem('fontSize');
	} else {
		miLocalStorage.setItem('fontSize', fontSize.value);
	}
});

watch(useSystemFont, () => {
	if (useSystemFont.value) {
		miLocalStorage.setItem('useSystemFont', 't');
	} else {
		miLocalStorage.removeItem('useSystemFont');
	}
});

watch([
	lang,
	realtimeMode,
	disableShowingAnimatedImages,
	fontSize,
	useSystemFont,
	reduceAnimation,
], () => {
	suggestReload();
});

const emojiIndexLangs = ['en-US', 'ja-JP', 'ja-JP_hira'] as const;

function getEmojiIndexLangName(targetLang: typeof emojiIndexLangs[number]) {
	if (langs.find(x => x[0] === targetLang)) {
		return langs.find(x => x[0] === targetLang)![1];
	} else {
		// 絵文字辞書限定の言語定義
		switch (targetLang) {
			case 'ja-JP_hira': return 'ひらがな';
			default: return targetLang;
		}
	}
}

function downloadEmojiIndex(lang: typeof emojiIndexLangs[number]) {
	async function main() {
		const currentIndexes = store.s.additionalUnicodeEmojiIndexes;

		function download() {
			switch (lang) {
				case 'en-US': return import('@misskey-dev/emoji-data/indexes/en-US.json').then(x => x.default);
				case 'ja-JP': return import('@misskey-dev/emoji-data/indexes/ja-JP.json').then(x => x.default);
				case 'ja-JP_hira': return import('@misskey-dev/emoji-data/indexes/ja-JP_hira.json').then(x => x.default);
				default: throw new Error('unrecognized lang: ' + lang);
			}
		}

		currentIndexes[lang] = await download();
		await store.set('additionalUnicodeEmojiIndexes', currentIndexes);
	}

	os.promiseDialog(main());
}

function removeEmojiIndex(lang: string) {
	async function main() {
		const currentIndexes = store.s.additionalUnicodeEmojiIndexes;
		delete currentIndexes[lang];
		await store.set('additionalUnicodeEmojiIndexes', currentIndexes);
	}

	os.promiseDialog(main());
}

let smashCount = 0;
let smashTimer: number | null = null;

function testNotification(): void {
	const notification: Misskey.entities.Notification = {
		id: genId(),
		createdAt: new Date().toUTCString(),
		type: 'test',
	};

	globalEvents.emit('clientNotification', notification);

	// セルフ通知破壊 実績関連
	smashCount++;
	if (smashCount >= 10) {
		claimAchievement('smashTestNotificationButton');
		smashCount = 0;
	}
	if (smashTimer) {
		window.clearTimeout(smashTimer);
	}
	smashTimer = window.setTimeout(() => {
		smashCount = 0;
	}, 300);
}

const headerActions = computed(() => []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts.general,
	icon: 'ti ti-adjustments',
}));
</script>

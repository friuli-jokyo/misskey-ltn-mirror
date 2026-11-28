<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<SearchMarker path="/settings/drive" :label="i18n.ts.drive" :keywords="['drive']" icon="ti ti-cloud">
	<div class="_gaps_m">
		<MkFeatureBanner icon="/fluent-emoji/2601.png" color="#0059ff">
			<SearchText>{{ i18n.ts._settings.driveBanner }}</SearchText>
		</MkFeatureBanner>

		<SearchMarker :keywords="['capacity', 'usage']">
			<FormSection first>
				<template #label><SearchLabel>{{ i18n.ts.usageAmount }}</SearchLabel></template>

				<div v-if="!fetching" class="_gaps_m">
					<div>
						<div :class="$style.meter"><div :class="$style.meterValue" :style="meterStyle"></div></div>
					</div>
					<FormSplit>
						<MkKeyValue>
							<template #key>{{ i18n.ts.capacity }}</template>
							<template #value>{{ bytes(capacity, 1) }}</template>
						</MkKeyValue>
						<MkKeyValue>
							<template #key>{{ i18n.ts.inUse }}</template>
							<template #value>{{ bytes(usage, 1) }}</template>
						</MkKeyValue>
					</FormSplit>
					<template v-for="uploadBandwidth, i in uploadBandwidths" :key="i">
						<div>
							<div :class="$style.meter">
								<div
									:class="$style.meterValue"
									:style="{
										width: `${uploadBandwidth.usage / uploadBandwidth.capacity * 100}%`,
										background: tinycolor({
											h: 180 - (uploadBandwidth.usage / uploadBandwidth.capacity * 180),
											s: 0.7,
											l: 0.5,
										}).toString(),
									}"
								/>
							</div>
						</div>
						<FormSplit :minWidth="144">
							<MkKeyValue>
								<template #key>{{ i18n.ts._poll.duration }}</template>
								<template #value>{{ hours(uploadBandwidth.duration) }}</template>
							</MkKeyValue>
							<MkKeyValue>
								<template #key>{{ i18n.ts.capacity }}</template>
								<template #value>{{ bytes(uploadBandwidth.capacity, 1) }}</template>
							</MkKeyValue>
							<MkKeyValue>
								<template #key>{{ i18n.ts.inUse }}</template>
								<template #value>{{ bytes(uploadBandwidth.usage, 1) }}</template>
							</MkKeyValue>
						</FormSplit>
					</template>
				</div>
			</FormSection>
		</SearchMarker>

		<SearchMarker :keywords="['statistics', 'usage']">
			<FormSection>
				<template #label><SearchLabel>{{ i18n.ts.statistics }}</SearchLabel></template>
				<MkChart src="per-user-drive" :args="{ user: $i }" span="day" :limit="7 * 5" :bar="true" :stacked="true" :detailed="false" :aspectRatio="6"/>
			</FormSection>
		</SearchMarker>

		<SearchMarker :keywords="['general']">
			<FormSection>
				<template #label><SearchLabel>{{ i18n.ts.general }}</SearchLabel></template>

				<div class="_gaps_m">
					<SearchMarker :keywords="['default', 'upload', 'folder']">
						<XUploadFolder/>
					</SearchMarker>

					<FormLink to="/settings/drive/cleaner">
						{{ i18n.ts.drivecleaner }}
					</FormLink>

					<SearchMarker :keywords="['keep', 'original', 'filename']">
						<XKeepOriginalFilename/>
					</SearchMarker>

					<SearchMarker :keywords="['always', 'default', 'mark', 'nsfw', 'sensitive', 'media', 'file']">
						<MkSwitch v-model="alwaysMarkNsfw" @update:modelValue="saveProfile()">
							<template #label><SearchLabel>{{ i18n.ts.alwaysMarkSensitive }}</SearchLabel></template>
						</MkSwitch>
					</SearchMarker>

					<SearchMarker :keywords="['auto', 'nsfw', 'sensitive', 'media', 'file']">
						<MkSwitch v-model="autoSensitive" @update:modelValue="saveProfile()">
							<template #label><SearchLabel>{{ i18n.ts.enableAutoSensitive }}</SearchLabel><span class="_beta">{{ i18n.ts.beta }}</span></template>
							<template #caption><SearchText>{{ i18n.ts.enableAutoSensitiveDescription }}</SearchText></template>
						</MkSwitch>
					</SearchMarker>
				</div>
			</FormSection>
		</SearchMarker>

		<SearchMarker :keywords="['image']">
			<FormSection>
				<template #label><SearchLabel>{{ i18n.ts.image }}</SearchLabel></template>

				<div class="_gaps_m">
					<SearchMarker :keywords="['watermark', 'credit']">
						<MkFolder v-if="$i.policies.watermarkAvailable">
							<template #icon><i class="ti ti-copyright"></i></template>
							<template #label><SearchLabel>{{ i18n.ts.watermark }}</SearchLabel></template>
							<template #caption>{{ i18n.ts._watermarkEditor.tip }}</template>

							<div class="_gaps">
								<div class="_gaps_s">
									<SearchMarker :label="i18n.ts.watermark">
										<XWatermarkPresets/>
									</SearchMarker>

									<SearchMarker :keywords="['sync', 'watermark', 'preset', 'devices']">
										<MkSwitch :modelValue="watermarkPresetsSyncEnabled" @update:modelValue="changeWatermarkPresetsSyncEnabled">
											<template #label><i class="ti ti-cloud-cog"></i> <SearchLabel>{{ i18n.ts.syncBetweenDevices }}</SearchLabel></template>
										</MkSwitch>
									</SearchMarker>
								</div>

								<hr>

								<SearchMarker :keywords="['default', 'watermark', 'preset']">
									<XDefaultWatermarkPresetId/>
								</SearchMarker>
							</div>
						</MkFolder>
					</SearchMarker>

					<SearchMarker :keywords="['label', 'frame', 'credit', 'metadata']">
						<MkFolder>
							<template #icon><i class="ti ti-device-ipad-horizontal"></i></template>
							<template #label><SearchLabel>{{ i18n.ts.frame }}</SearchLabel></template>
							<template #caption>{{ i18n.ts._imageFrameEditor.tip }}</template>

							<div class="_gaps">
								<div class="_gaps_s">
									<SearchMarker :label="i18n.ts.frame">
										<XImageFramePresets/>
									</SearchMarker>

									<SearchMarker :keywords="['sync', 'frame', 'label', 'preset', 'devices']">
										<MkSwitch :modelValue="imageFramePresetsSyncEnabled" @update:modelValue="changeImageFramePresetsSyncEnabled">
											<template #label><i class="ti ti-cloud-cog"></i> <SearchLabel>{{ i18n.ts.syncBetweenDevices }}</SearchLabel></template>
										</MkSwitch>
									</SearchMarker>
								</div>
							</div>
						</MkFolder>
					</SearchMarker>

					<SearchMarker :keywords="['default', 'image', 'compression']">
						<XDefaultImageCompressionLevel/>
					</SearchMarker>
				</div>
			</FormSection>
		</SearchMarker>

		<SearchMarker :keywords="['video']">
			<FormSection>
				<template #label><SearchLabel>{{ i18n.ts.video }}</SearchLabel></template>

				<div class="_gaps_m">
					<SearchMarker :keywords="['default', 'video', 'compression']">
						<XDefaultVideoCompressionLevel/>
					</SearchMarker>
				</div>
			</FormSection>
		</SearchMarker>
	</div>
</SearchMarker>
</template>

<script lang="ts">
const durationFormat = Intl.DurationFormat && new Intl.DurationFormat(navigator.language);

function hours(duration: number) {
	return durationFormat?.format({ hours: duration / 36e5 }) ?? hms(duration, { textFormat: 'locale' });
}
</script>

<script lang="ts" setup>
import { computed, defineAsyncComponent, ref } from 'vue';
import * as Misskey from 'misskey-js';
import tinycolor from 'tinycolor2';
import FormLink from '@/components/form/link.vue';
import MkSwitch from '@/components/MkSwitch.vue';
import FormSection from '@/components/form/section.vue';
import MkKeyValue from '@/components/MkKeyValue.vue';
import FormSplit from '@/components/form/split.vue';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import bytes from '@/filters/bytes.js';
import { hms } from '@/filters/hms.js';
import MkChart from '@/components/MkChart.vue';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { ensureSignin } from '@/i.js';
import { prefer } from '@/preferences.js';
import MkFeatureBanner from '@/components/MkFeatureBanner.vue';
import MkFolder from '@/components/MkFolder.vue';
import { genId } from '@/utility/id.js';
import XUploadFolder from '@/preferences/controls/uploadFolder.vue';
import XKeepOriginalFilename from '@/preferences/controls/keepOriginalFilename.vue';
import XWatermarkPresets from '@/preferences/controls/watermarkPresets.vue';
import XDefaultWatermarkPresetId from '@/preferences/controls/defaultWatermarkPresetId.vue';
import XImageFramePresets from '@/preferences/controls/imageFramePresets.vue';
import XDefaultImageCompressionLevel from '@/preferences/controls/defaultImageCompressionLevel.vue';
import XDefaultVideoCompressionLevel from '@/preferences/controls/defaultVideoCompressionLevel.vue';

const $i = ensureSignin();

const fetching = ref(true);
const usage = ref<number | null>(null);
const capacity = ref<number | null>(null);
const uploadBandwidths = ref<Misskey.entities.DriveResponse['uploadBandwidths'] | null>(null);
const alwaysMarkNsfw = ref($i.alwaysMarkNsfw);
const autoSensitive = ref($i.autoSensitive);

const watermarkPresetsSyncEnabled = ref(prefer.isSyncEnabled('watermarkPresets'));

function changeWatermarkPresetsSyncEnabled(value: boolean) {
	if (value) {
		prefer.enableSync('watermarkPresets').then((res) => {
			if (res == null) return;
			if (res.enabled) watermarkPresetsSyncEnabled.value = true;
		});
	} else {
		prefer.disableSync('watermarkPresets');
		watermarkPresetsSyncEnabled.value = false;
	}
}

const imageFramePresetsSyncEnabled = ref(prefer.isSyncEnabled('imageFramePresets'));

function changeImageFramePresetsSyncEnabled(value: boolean) {
	if (value) {
		prefer.enableSync('imageFramePresets').then((res) => {
			if (res == null) return;
			if (res.enabled) imageFramePresetsSyncEnabled.value = true;
		});
	} else {
		prefer.disableSync('imageFramePresets');
		imageFramePresetsSyncEnabled.value = false;
	}
}

const meterStyle = computed(() => {
	if (!capacity.value || !usage.value) return {};
	return {
		width: `${usage.value / capacity.value * 100}%`,
		background: tinycolor({
			h: 180 - (usage.value / capacity.value * 180),
			s: 0.7,
			l: 0.5,
		}).toHslString(),
	};
});

misskeyApi('drive').then(info => {
	capacity.value = info.capacity;
	usage.value = info.usage;
	uploadBandwidths.value = info.uploadBandwidths;
	fetching.value = false;
});

function saveProfile() {
	misskeyApi('i/update', {
		alwaysMarkNsfw: !!alwaysMarkNsfw.value,
		autoSensitive: !!autoSensitive.value,
	}).catch(err => {
		os.alert({
			type: 'error',
			title: i18n.ts.error,
			text: err.message,
		});
		alwaysMarkNsfw.value = true;
	});
}

const headerActions = computed(() => []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts.drive,
	icon: 'ti ti-cloud',
}));
</script>

<style lang="scss" module>
.meter {
	height: 10px;
	background: rgba(0, 0, 0, 0.1);
	border-radius: 999px;
	overflow: clip;
}

.meterValue {
	height: 100%;
	border-radius: 999px;
}
</style>

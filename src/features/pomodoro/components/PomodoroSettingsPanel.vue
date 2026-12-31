<template>
  <div class="pomodoro-settings-container">
    <div class="focus-settings-title flex items-center justify-between">
      <span>{{ t('pomodoro.focusSettings') }}</span>
      <button
        v-if="showClose"
        type="button"
        @click="emit('close')"
        class="focus-settings-close p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
        :aria-label="t('pomodoro.close')"
        :title="t('pomodoro.close')"
      >
        <X :size="16" />
      </button>
    </div>
    <div class="focus-settings-tabs" role="group" :aria-label="t('pomodoro.focusSettings')">
      <button
        v-for="tab in (['appearance', 'sound', 'duration'] as const)"
        :key="tab"
        type="button"
        data-focus-control
        :data-settings-tab="tab"
        :aria-pressed="settingsTab === tab"
        @click="settingsTab = tab"
      >
        {{ t('pomodoro.settingsTabs.' + tab) }}
      </button>
    </div>

    <button v-if="localAvailable && localPermission !== 'granted'" type="button"
      class="focus-music-toggle" data-focus-control @click="enableLocalPermission">
      {{ t('periodicTasks.enableNotifications') }}
    </button>
    <p v-if="localAvailable && localPermission === 'denied'" class="focus-setting-hint" role="status">{{ t('periodicTasks.notificationsDenied') }}</p>
    <!-- Appearance tab -->
    <div v-if="settingsTab === 'appearance'">
      <div class="focus-option-heading">{{ t('pomodoro.background') }}</div>
      <div class="focus-backgrounds" role="group" :aria-label="t('pomodoro.background')">
        <button
          v-for="scene in focusBackgrounds"
          :key="scene.id"
          type="button"
          class="focus-background-choice"
          :class="{'is-plain': scene.id === 'none'}"
          :data-background="scene.id"
          data-focus-control
          :aria-pressed="background === scene.id"
          @click="chooseBackground(scene.id)"
        >
          <img v-if="scene.thumbnail" :src="scene.thumbnail" alt="" loading="lazy" decoding="async" />
          <span>{{ t('pomodoro.backgrounds.' + scene.id) }}</span>
          <Check v-if="background === scene.id" :size="12" aria-hidden="true" />
        </button>
      </div>
      <p v-if="backgroundLoading || backgroundError" class="focus-setting-hint" role="status">
        {{ t(backgroundError ? 'pomodoro.backgroundFailed' : 'pomodoro.backgroundLoading') }}
      </p>
      <p v-if="selectedBackground.source" class="focus-media-credit">
        <a :href="selectedBackground.source" data-focus-control target="_blank" rel="noopener noreferrer">
          {{ selectedBackground.author }} · Unsplash
        </a>
      </p>
      <div class="focus-counter-row">
        <div class="focus-option-heading">{{ t('pomodoro.counterStyle') }}</div>
        <div class="focus-counter-styles" role="group" :aria-label="t('pomodoro.counterStyle')">
          <button
            v-for="counter in counters"
            :key="counter"
            type="button"
            data-focus-control
            :aria-pressed="counterStyle === counter"
            @click="chooseCounter(counter)"
          >
            <Hash v-if="counter === 'digital'" :size="14" />
            <Circle v-else :size="14" />
            {{ t('pomodoro.counters.' + counter) }}
          </button>
        </div>
      </div>
    </div>

    <!-- Sound tab -->
    <div v-else-if="settingsTab === 'sound'">
      <div class="focus-option-heading">{{ t('pomodoro.backgroundMusic') }}</div>
      <div class="focus-tracks" role="group" :aria-label="t('pomodoro.backgroundMusic')">
        <div
          v-for="song in focusTracks"
          :key="song.id"
          class="focus-track"
          :class="{'is-selected': track === song.id}"
        >
          <button
            type="button"
            class="focus-track-choice"
            :data-track="song.id"
            data-focus-control
            :aria-pressed="track === song.id"
            @click="chooseTrack(song.id)"
          >
            <CloudRain v-if="song.id === 'rain'" :size="15" />
            <Flame v-else-if="song.id === 'fireplace'" :size="15" />
            <Music2 v-else :size="15" />
            <span>
              <strong>{{ t('pomodoro.tracks.' + song.id) }}</strong>
              <small>{{ song.title }}</small>
            </span>
            <Check v-if="track === song.id" :size="13" class="track-check" />
            <small v-else class="track-duration">{{ formatAudioTime(song.duration) }}</small>
          </button>
          <div v-if="track === song.id" class="focus-track-timeline">
            <input
              class="focus-seek"
              type="range"
              min="0"
              :max="audioDuration"
              step="1"
              :value="audioTime"
              :style="{'--seek-progress': (audioDuration ? audioTime / audioDuration * 100 : 0) + '%'}"
              data-focus-control
              :aria-label="t('pomodoro.seekAudio')"
              :aria-valuetext="t('pomodoro.audioPosition', {current: formatAudioTime(audioTime), duration: formatAudioTime(audioDuration)})"
              @pointerdown="beginSeeking"
              @input="seekAudio(Number(($event.target as HTMLInputElement).value))"
              @change="endSeeking"
              @pointerup="endSeeking"
              @pointercancel="endSeeking"
              @blur="endSeeking"
            />
            <div class="focus-audio-times" aria-hidden="true">
              <span>{{ formatAudioTime(audioTime) }}</span>
              <span>{{ formatAudioTime(audioDuration) }}</span>
            </div>
          </div>
        </div>
      </div>
      <button
        type="button"
        class="focus-music-toggle"
        data-focus-control
        :aria-pressed="soundStatus === 'playing' || soundStatus === 'loading'"
        @click="toggleMusic"
      >
        <Pause v-if="soundStatus === 'playing' || soundStatus === 'loading'" :size="14" />
        <Play v-else :size="14" />
        {{ t(soundStatus === 'loading' ? 'pomodoro.musicLoading' : soundStatus === 'playing' ? 'pomodoro.pauseMusic' : 'pomodoro.playMusic') }}
      </button>
      <label class="focus-volume">
        <span>
          <Volume2 v-if="volume > 0" :size="14" />
          <VolumeX v-else :size="14" />
          {{ t('pomodoro.volume') }}
        </span>
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          :value="Math.round(volume * 100)"
          data-focus-control
          :aria-label="t('pomodoro.volume')"
          @input="changeVolume(Number(($event.target as HTMLInputElement).value) / 100)"
        />
        <output>{{ Math.round(volume * 100) }}%</output>
      </label>
      <p v-if="soundStatus === 'error'" class="focus-setting-hint" role="status">
        {{ t('pomodoro.musicFailed') }}
      </p>
      <div class="focus-media-credit">
        <a :href="selectedTrack.source" data-focus-control target="_blank" rel="noopener noreferrer">
          {{ selectedTrack.title }} — {{ selectedTrack.author }}
        </a>
        <a :href="selectedTrack.licenseUrl" data-focus-control target="_blank" rel="noopener noreferrer">
          {{ selectedTrack.license }}
        </a>
        <span>{{ t('pomodoro.audioAdapted') }}</span>
      </div>
    </div>

    <!-- Duration tab -->
    <div v-else class="focus-duration-settings">
      <button
        v-if="targetDuration"
        type="button"
        class="focus-duration-target"
        data-focus-control
        @click="emit('target-settings')"
      >
        {{ t('planFocusSettings.title') }}
      </button>
      <div class="focus-duration-presets" role="group" :aria-label="t('pomodoro.timerPresets')">
        <button
          v-for="preset in focusDurationPresets"
          :key="preset.id"
          type="button"
          data-focus-control
          :data-duration-preset="preset.id"
          :aria-pressed="focusDurationFields.every(field => durationDraft[field.key] === preset[field.key])"
          @click="chooseDurationPreset(preset)"
        >
          <strong>{{ t('pomodoro.presets.' + preset.id) }}</strong>
          <span>{{ preset.focus }} / {{ preset.shortBreak }} / {{ preset.longBreak }} {{ t('pomodoro.minutesShort') }}</span>
        </button>
      </div>
      <div class="focus-duration-fields">
        <label v-for="field in focusDurationFields" :key="field.key">
          <span>{{ t('pomodoro.' + field.key) }}</span>
          <span class="focus-duration-input">
            <input
              type="number"
              inputmode="numeric"
              :min="field.min"
              :max="field.max"
              step="1"
              :value="Number.isFinite(durationDraft[field.key]) ? durationDraft[field.key] : ''"
              data-focus-control
              :data-duration-field="field.key"
              :aria-label="t('pomodoro.' + field.key)"
              :aria-invalid="durationInvalid?.key === field.key"
              :aria-describedby="durationInvalid?.key === field.key ? 'focus-duration-error' : undefined"
              @input="changeDuration(field.key, ($event.target as HTMLInputElement).valueAsNumber)"
            />
            <span aria-hidden="true">{{ t('pomodoro.minutesShort') }}</span>
          </span>
        </label>
      </div>
      <p v-if="durationInvalid" id="focus-duration-error" class="focus-setting-hint focus-duration-error" role="alert">
        {{ t('pomodoro.durationRange', {mode: t('pomodoro.' + durationInvalid.key), min: durationInvalid.min, max: durationInvalid.max}) }}
      </p>
      <p class="focus-setting-hint">
        {{ t(targetDuration ? 'pomodoro.targetDurationHint' : running || canReset || remote ? 'pomodoro.durationRunningHint' : 'pomodoro.durationHint') }}
      </p>
      <button
        type="button"
        class="focus-duration-apply"
        data-focus-control
        :disabled="busy || Boolean(durationInvalid) || !durationChanged"
        @click="applyDurations"
      >
        <Check v-if="durationApplied" :size="13" />
        {{ t(durationApplied ? 'pomodoro.durationApplied' : 'pomodoro.apply') }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted } from 'vue'
import { nativeNotificationsAvailable, localNotificationPermission, requestLocalNotificationPermission } from '@/features/mobile/localNotifications'
import { useI18n } from 'vue-i18n'
import {
  Check, Circle, CloudRain, Flame, Hash, Music2, Pause, Play, Volume2, VolumeX, X
} from 'lucide-vue-next'
import {
  focusCounters, focusBackgrounds, focusTracks, focusDurationFields, focusDurationPresets,
  invalidFocusDuration, useFocusEnvironment
} from '../lib/focusEnvironment'
import type { ModeKey, TimerDurations } from '../stores/pomodoro'

const props = withDefaults(defineProps<{
  durations: TimerDurations
  targetDuration?: boolean
  running?: boolean
  remote?: boolean
  busy?: boolean
  canReset?: boolean
  initialTab?: 'appearance' | 'sound' | 'duration'
  showClose?: boolean
}>(), {
  showClose: false,
})

const emit = defineEmits<{
  configure: [durations: TimerDurations]
  'target-settings': []
  close: []
}>()

const { t } = useI18n()
const localAvailable = nativeNotificationsAvailable()
const localPermission = ref<NotificationPermission>('default')
onMounted(async () => { if (localAvailable) localPermission.value = await localNotificationPermission() })
async function enableLocalPermission() { localPermission.value = await requestLocalNotificationPermission() }
const counters = focusCounters
const env = useFocusEnvironment()
const {
  counterStyle, background, track, volume, soundStatus,
  backgroundLoading, backgroundError, settingsTab,
  selectedBackground, selectedTrack, audioDuration, audioTime,
  chooseCounter, chooseBackground, chooseTrack, toggleMusic, formatAudioTime,
  beginSeeking, seekAudio, endSeeking, changeVolume
} = env

if (props.initialTab) {
  settingsTab.value = props.initialTab
}

const durationDraft = ref<TimerDurations>({ ...props.durations })
const durationEdited = ref(false)
const durationApplied = ref(false)
const durationInvalid = computed(() => invalidFocusDuration(durationDraft.value))
const durationChanged = computed(() => focusDurationFields.some(field => durationDraft.value[field.key] !== props.durations[field.key]))

function chooseDurationPreset(preset: typeof focusDurationPresets[number]) {
  durationDraft.value = { focus: preset.focus, shortBreak: preset.shortBreak, longBreak: preset.longBreak }
  durationEdited.value = true
  durationApplied.value = false
}

function changeDuration(key: ModeKey, value: number) {
  durationDraft.value[key] = value
  durationEdited.value = true
  durationApplied.value = false
}

function applyDurations() {
  if (props.busy || durationInvalid.value || !durationChanged.value) return
  emit('configure', { ...durationDraft.value })
  durationEdited.value = false
  durationApplied.value = true
}

watch(() => props.durations, value => {
  if (!durationEdited.value) durationDraft.value = { ...value }
}, { deep: true })

defineExpose({
  settingsTab,
})
</script>

<style scoped>
.pomodoro-settings-container {
  width: 100%;
}
.focus-settings-title {
  margin-bottom: 12px;
  font-size: 12px;
  font-weight: 550;
  color: hsl(var(--foreground));
}
.focus-settings-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  cursor: pointer;
}
.focus-settings-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: 18px;
  padding: 4px;
  border-radius: 11px;
  background: hsl(var(--muted) / .55);
}
.focus-settings-tabs button {
  flex: 1;
  padding: 7px 8px;
  border: 1px solid transparent;
  border-radius: 8px;
  font-size: 11px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
  transition: background 160ms, color 160ms;
}
.focus-settings-tabs button[aria-pressed='true'] {
  border-color: hsl(var(--border) / .5);
  background: hsl(var(--card));
  color: hsl(var(--foreground));
  box-shadow: 0 1px 3px hsl(var(--foreground) / .03);
}
.focus-option-heading {
  margin-bottom: 10px;
  font-size: 11px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
}
.focus-option-heading:not(:first-child) {
  margin-top: 18px;
}
.focus-counter-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid hsl(var(--border) / .55);
}
.focus-counter-row .focus-option-heading {
  margin: 0;
}
.focus-counter-styles {
  display: flex;
  gap: 5px;
}
.focus-counter-styles button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 9px;
  border: 1px solid hsl(var(--border) / .6);
  border-radius: 8px;
  font-size: 11px;
  color: hsl(var(--muted-foreground));
  transition: background 160ms, color 160ms, border-color 160ms;
}
.focus-counter-styles button[aria-pressed='true'] {
  background: hsl(var(--primary) / .055);
  border-color: hsl(var(--primary) / .25);
  color: hsl(var(--foreground));
}
.focus-duration-target {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  padding: 9px 10px;
  margin-bottom: 12px;
  border: 1px solid hsl(var(--border) / .6);
  border-radius: 10px;
  font-size: 11px;
  color: hsl(var(--muted-foreground));
}
.focus-duration-target:hover {
  background: hsl(var(--muted) / .4);
  color: hsl(var(--foreground));
}
.focus-duration-presets {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.focus-duration-presets button {
  padding: 9px 10px;
  border: 1px solid hsl(var(--border) / .6);
  border-radius: 10px;
  text-align: left;
  transition: background 160ms, border-color 160ms;
}
.focus-duration-presets button strong,
.focus-duration-presets button span {
  display: block;
  font-weight: 400;
}
.focus-duration-presets button strong {
  font-size: 11px;
  color: hsl(var(--foreground));
}
.focus-duration-presets button span {
  margin-top: 4px;
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  color: hsl(var(--muted-foreground));
}
.focus-duration-presets button[aria-pressed='true'] {
  background: hsl(var(--primary) / .055);
  border-color: hsl(var(--primary) / .25);
}
.focus-duration-presets button:hover {
  background: hsl(var(--muted) / .4);
}
.focus-duration-fields {
  margin-top: 14px;
}
.focus-duration-fields > label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 0;
  font-size: 12px;
  color: hsl(var(--foreground));
}
.focus-duration-fields > label + label {
  border-top: 1px solid hsl(var(--border) / .4);
}
.focus-duration-input {
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 0 10px 0 2px;
  border: 1px solid hsl(var(--border) / .7);
  border-radius: 9px;
  background: hsl(var(--background) / .4);
  transition: border-color 160ms, box-shadow 160ms;
}
.focus-duration-input:focus-within {
  border-color: hsl(var(--primary) / .45);
  box-shadow: 0 0 0 2px hsl(var(--primary) / .06);
}
.focus-duration-input input {
  appearance: textfield;
  -moz-appearance: textfield;
  width: 48px;
  padding: 8px 3px;
  border: 0;
  outline: none;
  background: transparent;
  text-align: center;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color: hsl(var(--foreground));
}
.focus-duration-input input::-webkit-inner-spin-button,
.focus-duration-input input::-webkit-outer-spin-button {
  appearance: none;
  -webkit-appearance: none;
  margin: 0;
}
.focus-duration-input > span {
  font-size: 10px;
  color: hsl(var(--muted-foreground));
}
.focus-duration-error {
  color: hsl(var(--destructive));
}
.focus-duration-apply {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  margin-top: 15px;
  padding: 10px;
  border-radius: 10px;
  background: hsl(var(--primary));
  color: hsl(var(--primary-foreground));
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}
.focus-backgrounds {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px;
}
.focus-background-choice {
  position: relative;
  min-width: 0;
  aspect-ratio: 1.45;
  overflow: hidden;
  border: 2px solid transparent;
  border-radius: 10px;
  background: hsl(var(--muted));
  color: white;
  transition: border-color 160ms, box-shadow 160ms;
}
.focus-background-choice img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 250ms ease;
}
.focus-background-choice::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(transparent 30%, rgb(0 0 0 / .6));
}
.focus-background-choice > span {
  position: absolute;
  bottom: 7px;
  inset-inline: 5px;
  z-index: 1;
  font-size: 10px;
  text-align: center;
  white-space: nowrap;
}
.focus-background-choice > svg {
  position: absolute;
  top: 5px;
  right: 5px;
  z-index: 1;
  padding: 1px;
  border-radius: 50%;
  background: hsl(var(--primary));
  color: hsl(var(--primary-foreground));
  width: 15px;
  height: 15px;
}
.focus-background-choice[aria-pressed='true'] {
  border-color: hsl(var(--primary) / .7);
  box-shadow: 0 0 0 2px hsl(var(--primary) / .08);
}
.focus-background-choice:hover img {
  transform: scale(1.035);
}
.focus-background-choice.is-plain {
  background: linear-gradient(145deg, hsl(var(--background)), hsl(var(--primary) / .1));
  color: hsl(var(--foreground));
}
.focus-background-choice.is-plain::after {
  display: none;
}
.focus-tracks {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.focus-track {
  border: 1px solid hsl(var(--border) / .6);
  border-radius: 11px;
  transition: background 160ms, border-color 160ms;
}
.focus-track.is-selected {
  border-color: hsl(var(--primary) / .25);
  background: hsl(var(--primary) / .045);
}
.focus-track-choice {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  padding: 10px 11px;
  border-radius: 10px;
  color: hsl(var(--muted-foreground));
  text-align: left;
  transition: background 160ms;
}
.focus-track-choice > svg {
  flex-shrink: 0;
}
.focus-track-choice > span {
  flex: 1;
  min-width: 0;
}
.focus-track-choice strong,
.focus-track-choice small {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-weight: 400;
}
.focus-track-choice strong {
  font-size: 12px;
  color: hsl(var(--foreground));
}
.focus-track-choice small {
  margin-top: 3px;
  font-size: 10px;
}
.focus-track-choice .track-duration {
  margin: 0;
  font-variant-numeric: tabular-nums;
}
.focus-track-choice:hover {
  background: hsl(var(--muted) / .4);
}
.track-check {
  color: hsl(var(--primary));
}
.focus-music-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  margin-top: 12px;
  padding: 10px;
  border-radius: 10px;
  background: hsl(var(--primary));
  color: hsl(var(--primary-foreground));
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}
.focus-track-timeline {
  padding: 0 12px 10px;
}
.focus-seek {
  display: block;
  appearance: none;
  -webkit-appearance: none;
  width: 100%;
  height: 20px;
  margin: 0;
  cursor: pointer;
  background: transparent;
  accent-color: hsl(var(--primary));
}
.focus-seek::-webkit-slider-runnable-track {
  height: 3px;
  border-radius: 3px;
  background: linear-gradient(to right, hsl(var(--primary) / .75) var(--seek-progress), hsl(var(--border)) var(--seek-progress));
}
.focus-seek::-moz-range-track {
  height: 3px;
  border-radius: 3px;
  background: hsl(var(--border));
}
.focus-seek::-moz-range-progress {
  height: 3px;
  border-radius: 3px;
  background: hsl(var(--primary) / .75);
}
.focus-seek::-webkit-slider-thumb {
  appearance: none;
  -webkit-appearance: none;
  width: 9px;
  height: 9px;
  margin-top: -3px;
  border: 2px solid hsl(var(--card));
  border-radius: 50%;
  background: hsl(var(--primary));
  box-shadow: 0 0 0 1px hsl(var(--primary) / .2);
}
.focus-seek::-moz-range-thumb {
  width: 6px;
  height: 6px;
  border: 2px solid hsl(var(--card));
  border-radius: 50%;
  background: hsl(var(--primary));
  box-shadow: 0 0 0 1px hsl(var(--primary) / .2);
}
.focus-audio-times {
  display: flex;
  justify-content: space-between;
  font-size: 10px;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
  color: hsl(var(--muted-foreground));
}
.focus-seek:focus-visible {
  outline: 2px solid hsl(var(--primary) / .4);
  outline-offset: 2px;
  border-radius: 4px;
}
.focus-volume {
  display: flex;
  align-items: center;
  gap: 9px;
  margin-top: 17px;
  color: hsl(var(--muted-foreground));
  font-size: 10px;
}
.focus-volume > span {
  display: flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
.focus-volume input {
  flex: 1;
  min-width: 0;
  height: 4px;
  accent-color: hsl(var(--primary));
  cursor: pointer;
}
.focus-volume output {
  width: 30px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.focus-setting-hint {
  margin-top: 10px;
  font-size: 10px;
  line-height: 1.6;
  color: hsl(var(--muted-foreground));
}
.focus-media-credit {
  display: flex;
  flex-wrap: wrap;
  gap: 3px 7px;
  margin-top: 13px;
  font-size: 9px;
  line-height: 1.5;
  color: hsl(var(--muted-foreground));
}
.focus-media-credit a:hover {
  text-decoration: underline;
}
.focus-media-credit > span {
  width: 100%;
}
button:disabled {
  opacity: .35;
  cursor: default;
}
button:focus-visible {
  outline: 2px solid hsl(var(--primary) / .5);
  outline-offset: 4px;
}
</style>

<template>
  <!-- ===================================================================== -->
  <!-- 1. FULL FLOATING VOICE ROOM WINDOW (Tandem Language Party Style)      -->
  <!-- ===================================================================== -->
  <Teleport to="body">
  <Transition name="fade-slide">
    <div
      v-if="voiceRooms.activeRoom && !voiceRooms.isMinimized"
      data-voice-room-modal
      :class="{ 'voice-mobile-room-modal': mobileVoice }"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-3 sm:p-6 backdrop-blur-[2px]"
      @click.self="voiceRooms.minimizeRoom()"
      @keydown.esc.stop.prevent="voiceRooms.minimizeRoom()"
    >
      <section
        ref="roomWindow"
        role="dialog"
        aria-modal="true"
        tabindex="-1"
        :aria-label="voiceRooms.activeRoom.title"
        @click.capture="closeFloatingMenus"
        class="relative flex max-h-[88dvh] w-full max-w-[680px] flex-col overflow-hidden rounded-[24px] border border-border/60 bg-card text-foreground shadow-2xl"
      >
        <!-- TOP HEADER -->
        <header data-voice-room-header class="relative flex items-center justify-between gap-4 px-4 py-4 sm:px-5 sm:py-5">
          <button v-if="mobileVoice" type="button" :aria-label="t('voiceRooms.minimize')" data-mobile-voice-collapse class="voice-mobile-icon" @click="minimizeFromMenu"><ChevronDown class="h-5 w-5" /></button>
          <h2 class="min-w-0 flex-1 truncate text-lg font-bold tracking-tight text-foreground sm:text-xl">
            {{ voiceRooms.activeRoom.title }}
          </h2>

          <div class="flex shrink-0 items-center gap-1">
            <button type="button" data-voice-audio-settings :aria-expanded="audioSettingsOpen" :aria-label="t('voiceRooms.audioSettings', { quality: qualityPresentation.label })"
              class="flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-medium hover:bg-muted"
              :class="qualityPresentation.className" @click="toggleAudioSettings">
              <span class="h-2 w-2 rounded-full bg-current" aria-hidden="true" />
              <span class="hidden sm:inline">{{ qualityPresentation.label }}</span>
              <Settings2 class="h-4 w-4" />
            </button>
          </div>
          <div class="relative shrink-0">
            <button
              type="button"
              data-voice-room-menu-trigger
              class="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted/80 hover:text-foreground"
              :aria-expanded="headerMenuOpen"
              aria-haspopup="menu"
              :aria-label="t('voiceRooms.roomOptions')"
              @click.stop="headerMenuOpen = !headerMenuOpen"
            >
              <MoreHorizontal class="h-5 w-5" />
            </button>

            <Transition name="fade-slide">
              <div
                v-if="headerMenuOpen"
                data-voice-room-menu
                role="menu"
                class="absolute right-0 top-11 z-30 w-52 overflow-hidden rounded-2xl border border-border/70 bg-popover p-1.5 text-popover-foreground shadow-xl"
                @click.stop
              >
                <button type="button" role="menuitem" class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium hover:bg-muted" @click="minimizeFromMenu">
                  <Minimize2 class="h-4 w-4 text-muted-foreground" />
                  <span>{{ t('voiceRooms.minimize') }}</span>
                </button>
                <button type="button" role="menuitem" class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium hover:bg-muted" @click="toggleOutputFromMenu">
                  <VolumeX v-if="!voiceRooms.isOutputMuted" class="h-4 w-4 text-muted-foreground" />
                  <Volume2 v-else class="h-4 w-4 text-muted-foreground" />
                  <span>{{ voiceRooms.isOutputMuted ? t('voiceRooms.unmuteRoom') : t('voiceRooms.muteRoom') }}</span>
                </button>
                <div class="my-1 border-t border-border/60" />
                <button v-if="voiceRooms.myRole === 'host'" type="button" role="menuitem" class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400" @click="openEndFromMenu">
                  <Power class="h-4 w-4" />
                  <span>{{ t('voiceRooms.endRoom') }}</span>
                </button>
                <button type="button" role="menuitem" class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400" @click="leaveFromMenu">
                  <LogOut class="h-4 w-4" />
                  <span>{{ t('voiceRooms.leaveRoom') }}</span>
                </button>
              </div>
            </Transition>
          </div>
        </header>

        <div v-if="mobileVoice" class="voice-mobile-room-status"><span>{{ roleDisplayLabel(voiceRooms.myRole) }} · {{ t('voiceRooms.peopleCount', voiceRooms.totalParticipantCount) }}</span><span :class="qualityPresentation.className" role="status">{{ qualityPresentation.label }}</span></div>
        <!-- INCOMING SPEAKER INVITATION BANNER -->
        <Transition name="fade-slide">
          <div
            v-if="voiceRooms.myPendingInvitation"
            data-speaker-invite-banner
            class="mx-5 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-500/35 bg-violet-500/10 px-4 py-3 sm:mx-7"
          >
            <div class="flex items-center gap-3">
              <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-white shadow-xs">
                <Mic class="h-4.5 w-4.5" />
              </div>
              <div>
                <p class="text-xs font-bold text-foreground">{{ t('voiceRooms.speakerInvitation') }}</p>
                <p class="text-[11px] text-muted-foreground">
                  {{ t('voiceRooms.invitationHint', { name: voiceRooms.myPendingInvitation.invitedByName }) }}
                </p>
              </div>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                data-accept-speaker-invite
                class="inline-flex h-8 items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 text-xs font-semibold text-white shadow-2xs transition-opacity hover:opacity-90"
                @click="handleAcceptInvite"
              >
                <Check class="h-3.5 w-3.5" />
                <span>{{ t('voiceRooms.accept') }}</span>
              </button>
              <button
                type="button"
                data-decline-speaker-invite
                class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                @click="handleDeclineInvite"
              >
                <span>{{ t('voiceRooms.decline') }}</span>
              </button>
            </div>
          </div>
        </Transition>

        <!-- MAIN SCROLLABLE BODY -->
        <div data-voice-room-body class="flex-1 overflow-y-auto px-4 py-4 sm:px-5 space-y-4">
          <div v-if="voiceRooms.needsAudioGesture || voiceRooms.error" class="flex flex-wrap items-center justify-between gap-2">
            <button v-if="voiceRooms.needsAudioGesture && !voiceRooms.isOutputMuted" type="button" class="rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary" @click="voiceRooms.enableAudio()">{{ t('voiceRooms.enableAudio') }}</button>
            <p v-if="voiceRooms.error" role="alert" class="w-full text-xs text-destructive">{{ voiceRooms.error }}</p>
          </div>
          <div v-if="voiceRooms.connection === 'reconnecting'" role="status" data-voice-reconnecting class="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
            <span>{{ t('voiceRooms.reconnectMessage') }}</span>
            <button type="button" class="rounded-lg bg-card px-3 py-1.5 font-medium" @click="voiceRooms.cancelConnection()">{{ t('voiceRooms.leave') }}</button>
          </div>
          <section v-if="audioSettingsOpen" data-voice-audio-settings-panel class="space-y-3 rounded-2xl border border-border/60 bg-muted/20 p-3">
            <div class="flex flex-wrap items-center justify-between gap-1">
              <h3 class="text-sm font-semibold">{{ t('voiceRooms.audioConnection') }}</h3>
              <button class="rounded-lg px-2 py-1 text-xs text-muted-foreground hover:bg-muted" type="button" @click="voiceRooms.refreshAudioDevices()">{{ t('voiceRooms.refreshDevices') }}</button>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="space-y-1 text-xs">
                <span class="block font-medium">{{ t('voiceRooms.microphone') }}</span>
                <select data-voice-microphone-select class="w-full rounded-lg border border-border bg-card px-2 py-2 text-xs"
                  :disabled="audioDeviceControlsDisabled" :value="voiceRooms.microphoneId"
                  @change="changeDevice('audioinput', $event)">
                  <option value="default">{{ t('voiceRooms.systemDefault') }}</option>
                  <option v-for="device in inputDevices" :key="device.deviceId" :value="device.deviceId">{{ device.label }}</option>
                </select>
              </label>
              <label class="space-y-1 text-xs">
                <span class="block font-medium">{{ t('voiceRooms.speakerHeadphones') }}</span>
                <select v-if="voiceRooms.supportsOutputSelection" data-voice-speaker-select class="w-full rounded-lg border border-border bg-card px-2 py-2 text-xs"
                  :disabled="audioDeviceControlsDisabled" :value="voiceRooms.speakerId"
                  @change="changeDevice('audiooutput', $event)">
                  <option value="default">{{ t('voiceRooms.systemDefault') }}</option>
                  <option v-for="device in outputDevices" :key="device.deviceId" :value="device.deviceId">{{ device.label }}</option>
                </select>
                <span v-else class="block text-muted-foreground">{{ t('voiceRooms.outputUnsupported') }}</span>
              </label>
            </div>
            <div class="space-y-1.5">
              <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span class="text-muted-foreground">{{ t('voiceRooms.micTestHint') }}</span>
                <button v-if="voiceRooms.micTestState === 'idle'" data-voice-mic-test-start type="button" class="rounded-lg bg-card px-3 py-1.5 font-medium disabled:opacity-50"
                  :disabled="audioDeviceControlsDisabled || !voiceRooms.isMicMuted" @click="voiceRooms.startMicrophoneTest()">{{ t('voiceRooms.testMic') }}</button>
                <button v-else data-voice-mic-test-stop type="button" class="rounded-lg bg-card px-3 py-1.5 font-medium" @click="voiceRooms.stopMicrophoneTest()">{{ t('voiceRooms.stopTest') }}</button>
              </div>
              <p v-if="!voiceRooms.isMicMuted" class="text-[11px] text-muted-foreground">{{ t('voiceRooms.muteBeforeTest') }}</p>
              <p v-if="voiceRooms.micTestState === 'requesting'" class="text-[11px] text-muted-foreground" role="status">{{ t('voiceRooms.micPermission') }}</p>
              <meter v-if="voiceRooms.micTestState === 'testing'" data-voice-mic-level :aria-label="t('voiceRooms.micLevel')" min="0" max="100" :value="voiceRooms.micTestLevel" class="h-3 w-full" />
              <p v-if="voiceRooms.deviceError" role="alert" class="text-xs text-destructive">{{ voiceRooms.deviceError }}</p>
            </div>
            <div class="border-t border-border/60 pt-2.5 text-xs">
              <p class="font-medium" :class="qualityPresentation.className">{{ qualityPresentation.label }}</p>
              <dl class="mt-1 grid grid-cols-3 gap-2 tabular-nums">
                <div><dt class="text-[10px] text-muted-foreground">{{ t('voiceRooms.roundTrip') }}</dt><dd>{{ metricValue(voiceRooms.metrics.rttMs, ' ms') }}</dd></div>
                <div><dt class="text-[10px] text-muted-foreground">Jitter</dt><dd>{{ metricValue(voiceRooms.metrics.jitterMs, ' ms') }}</dd></div>
                <div><dt class="text-[10px] text-muted-foreground">{{ t('voiceRooms.packetLoss') }}</dt><dd>{{ metricValue(voiceRooms.metrics.lossPercent, '%', 1) }}</dd></div>
              </dl>
              <p class="mt-1 text-[10px] leading-relaxed text-muted-foreground">
                {{ voiceRooms.metrics.sampledTracks ? t('voiceRooms.lastSample', { sampled: voiceRooms.metrics.sampledTracks, available: voiceRooms.metrics.availableTracks }) : t('voiceRooms.noSamples') }}
                {{ t('voiceRooms.networkMetricsHint') }}
              </p>
            </div>
          </section>
          <!-- =============================================================== -->
          <!-- SECTION A: SAHNE — EV SAHİBİ VE KONUŞMACILAR                    -->
          <!-- =============================================================== -->
          <section class="space-y-4 px-1 py-1">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <h3 class="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{{ t('voiceRooms.speakers') }} · {{ voiceRooms.speakersAndHost.length }}</h3>
              </div>
            </div>

            <!-- Speakers Avatar Grid -->
            <div class="grid grid-cols-4 gap-3 sm:grid-cols-6">
              <button
                v-for="speaker in voiceRooms.speakersAndHost"
                :key="speaker.user_id"
                type="button"
                :data-voice-participant="speaker.user_id"
                class="group flex flex-col items-center text-center outline-none"
                @click.stop="openParticipantMenu($event, speaker.user_id)"
              >
                <!-- Avatar Circle with Speaking Ring & Role/Mic Badges -->
                <div class="relative">
                  <div
                    class="relative flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full bg-primary/10 text-xs sm:text-sm font-bold text-primary transition-all duration-200 group-hover:scale-103 overflow-hidden"
                    :class="
                      speaker.isSpeaking && !speaker.isMuted
                        ? 'ring-2 ring-emerald-500 ring-offset-2 ring-offset-card shadow-sm'
                        : 'ring-1 ring-border/70'
                    "
                  >
                    <img
                      v-if="speaker.avatarUrl"
                      :src="speaker.avatarUrl"
                      :alt="speaker.name"
                      class="h-full w-full rounded-full object-cover"
                    />
                    <span v-else>{{ accountInitials(speaker.name) }}</span>
                  </div>

                  <!-- Bottom-Right Primary Status Badge -->
                  <!-- 1. Active Speaking Soundwave Badge -->
                  <span
                    v-if="speaker.isSpeaking && !speaker.isMuted"
                    class="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-white ring-2 ring-card"
                    :title="t('voiceRooms.speaking')"
                  >
                    <AudioLines class="h-3 w-3 animate-pulse motion-reduce:animate-none" />
                  </span>

                  <!-- 2. Host Crown Badge -->
                  <span
                    v-else-if="speaker.role === 'host'"
                    class="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-card"
                    :title="t('voiceRooms.host')"
                  >
                    <Crown class="h-3 w-3" />
                  </span>

                  <!-- 3. Moderator Shield Badge -->
                  <span
                    v-else-if="speaker.role === 'moderator'"
                    class="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-blue-500 text-white ring-2 ring-card"
                    :title="t('voiceRooms.moderator')"
                  >
                    <ShieldCheck class="h-3 w-3" />
                  </span>

                  <!-- 4. Muted Speaker Badge -->
                  <span
                    v-else-if="speaker.isMuted"
                    class="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-card text-rose-500 ring-2 ring-card border border-border/50"
                    :title="t('voiceRooms.micMuted')"
                  >
                    <MicOff class="h-3 w-3" />
                  </span>

                </div>

                <!-- Name -->
                <span class="mt-1.5 max-w-[82px] truncate text-[11px] font-semibold text-foreground group-hover:text-primary">
                  {{ speaker.name }}
                  <template v-if="speaker.user_id === voiceRooms.currentUserId"> ({{ t('voiceRooms.you') }})</template>
                </span>

                <span v-if="speaker.role !== 'speaker'" class="mt-0.5 text-[9px] font-medium text-muted-foreground">
                  {{ speaker.role === 'host' ? t('voiceRooms.host') : t('voiceRooms.moderator') }}
                </span>
              </button>
            </div>
          </section>

          <!-- =============================================================== -->
          <!-- SECTION B: DİNLEYİCİLER                                         -->
          <!-- =============================================================== -->
          <section class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <h3 class="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{{ t('voiceRooms.listeners') }} · {{ voiceRooms.totalListenerCount }}</h3>
              </div>
            </div>

            <!-- Listeners Avatar Grid -->
            <div v-if="displayedListeners.length" class="grid grid-cols-5 gap-3 sm:grid-cols-9">
              <button
                v-for="listener in displayedListeners"
                :key="listener.user_id"
                type="button"
                :data-voice-listener="listener.user_id"
                class="group flex flex-col items-center text-center outline-none"
                @click.stop="openParticipantMenu($event, listener.user_id)"
              >
                <div class="relative">
                  <div
                    class="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-full bg-muted/80 text-xs font-bold text-foreground p-0.5 transition-transform duration-150 group-hover:scale-105 overflow-hidden"
                    :class="
                      listener.handRaised
                        ? 'ring-2 ring-violet-500'
                        : 'ring-1 ring-border/50'
                    "
                  >
                    <img
                      v-if="listener.avatarUrl"
                      :src="listener.avatarUrl"
                      :alt="listener.name"
                      class="h-full w-full rounded-full object-cover"
                    />
                    <span v-else>{{ accountInitials(listener.name) }}</span>
                  </div>

                  <!-- Raised Hand Badge (Top Right of Listener Avatar) -->
                  <span
                    v-if="listener.handRaised"
                    data-hand-raised-badge
                    class="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-violet-600 text-amber-300 ring-2 ring-card"
                    :title="t('voiceRooms.handRaised')"
                  >
                    <Hand class="h-3 w-3 fill-current" />
                  </span>
                </div>

                <span class="mt-1 max-w-[68px] truncate text-[10px] font-medium text-foreground group-hover:text-primary">
                  {{ listener.name }}
                  <template v-if="listener.user_id === voiceRooms.currentUserId"> ({{ t('voiceRooms.you') }})</template>
                </span>
              </button>
            </div>

            <p v-else class="py-2 text-center text-xs text-muted-foreground">
              {{ t('voiceRooms.noListeners') }}
            </p>

            <!-- +282 Overflow Pill -->
            <div v-if="extraListenersCount > 0" class="flex justify-center pt-1">
              <button
                type="button"
                class="inline-flex items-center justify-center rounded-full bg-muted/80 px-4 py-1 text-xs font-bold text-foreground transition-colors hover:bg-muted"
                @click="voiceRooms.showAllListeners = !voiceRooms.showAllListeners"
              >
                +{{ extraListenersCount }}
              </button>
            </div>
          </section>
        </div>

        <!-- ================================================================= -->
        <!-- BOTTOM CONTROL BAR (Tandem 4-Pill Ergonomic Bar)                  -->
        <!-- ================================================================= -->
        <footer class="relative border-t border-border/40 bg-muted/15 px-4 py-3 sm:px-5" data-voice-room-controls>
          <!-- Pending Speaker Requests Floating Popover (Host on-demand) -->
          <Transition name="fade-slide">
            <div
              v-if="requestsExpanded && voiceRooms.handRaiseRequests.length > 0"
              data-voice-requests-popover
              class="absolute bottom-full left-1/2 z-20 mb-2 w-[min(320px,calc(100vw-32px))] -translate-x-1/2 space-y-2 rounded-2xl border border-border/80 bg-card p-3 shadow-xl sm:bottom-16 sm:mb-0"
              @click.stop
            >
              <div class="flex items-center justify-between border-b border-border/50 pb-2 text-xs">
                <span class="font-semibold text-foreground">{{ t('voiceRooms.requests') }}</span>
                <span class="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary tabular-nums">
                  {{ voiceRooms.handRaiseRequests.length }}
                </span>
              </div>
              <div class="max-h-56 space-y-2 overflow-y-auto pr-0.5">
                <div
                  v-for="reqUser in voiceRooms.handRaiseRequests"
                  :key="reqUser.user_id"
                  class="flex items-center justify-between gap-2 rounded-xl bg-muted/35 px-2.5 py-2 text-xs"
                >
                  <div class="flex min-w-0 items-center gap-2">
                    <div class="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-[10px] font-bold text-primary">
                      <img v-if="reqUser.avatarUrl" :src="reqUser.avatarUrl" :alt="reqUser.name" class="h-full w-full object-cover" />
                      <span v-else>{{ accountInitials(reqUser.name) }}</span>
                    </div>
                    <span class="truncate font-semibold text-foreground">{{ reqUser.name }}</span>
                  </div>

                  <div class="flex shrink-0 items-center gap-1">
                    <template v-if="voiceRooms.canManageRoomSpeakers">
                      <button
                        type="button"
                        :data-approve-hand="reqUser.user_id"
                        class="inline-flex h-7 items-center gap-1 rounded-lg bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground hover:opacity-90"
                        @click="handleApproveHand(reqUser.user_id)"
                      >
                        <Check class="h-3 w-3" />
                        <span>{{ t('voiceRooms.invite') }}</span>
                      </button>
                      <button
                        type="button"
                        :data-reject-hand="reqUser.user_id"
                        class="inline-flex h-7 items-center rounded-lg border border-border/70 bg-card px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                        @click="handleRejectHand(reqUser.user_id)"
                      >
                        <X class="h-3 w-3" />
                      </button>
                    </template>
                  </div>
                </div>
              </div>
            </div>
          </Transition>

          <!-- Audio Volume Popover -->
          <Transition name="fade-slide">
            <div
              v-if="volumePopoverOpen"
              data-voice-volume-popover
              class="absolute bottom-full left-1/2 z-20 mb-1 w-64 -translate-x-1/2 space-y-2.5 rounded-2xl border border-border/80 bg-card p-3.5 shadow-xl sm:bottom-16 sm:mb-0"
            >
              <div class="flex items-center justify-between text-xs">
                <span class="font-semibold text-foreground">{{ t('voiceRooms.roomVolume') }}</span>
                <span class="font-mono text-muted-foreground">{{ voiceRooms.isOutputMuted ? t('voiceRooms.muted') : `${voiceRooms.outputVolume}%` }}</span>
              </div>
              <div class="flex items-center gap-2.5">
                <button
                  type="button"
                  class="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  :aria-label="voiceRooms.isOutputMuted ? t('voiceRooms.unmuteRoom') : t('voiceRooms.muteRoom')"
                  @click="voiceRooms.toggleOutputMute()"
                >
                  <component :is="voiceRooms.isOutputMuted || voiceRooms.outputVolume === 0 ? VolumeX : Volume2" class="h-4 w-4" />
                </button>
                <input
                  type="range"
                  :aria-label="t('voiceRooms.roomVolume')"
                  min="0"
                  max="100"
                  :value="voiceRooms.outputVolume"
                  class="h-1.5 flex-1 accent-primary cursor-pointer"
                  @input="voiceRooms.setOutputVolume(Number(($event.target as HTMLInputElement).value))"
                />
              </div>
            </div>
          </Transition>

          <div class="flex items-start justify-center gap-2 sm:gap-7">
            <!-- Role-specific primary action -->
            <button
              v-if="voiceRooms.isListener && voiceRooms.activeRoom.mode === 'speaker'"
              type="button"
              data-voice-raise-hand
              class="group flex w-[58px] flex-col items-center gap-1.5 text-center text-[11px] font-medium sm:w-[66px]"
              :class="voiceRooms.isMyHandRaised ? 'text-primary' : 'text-foreground'"
              @click="handleToggleHand"
            >
              <span class="flex h-11 w-11 items-center justify-center rounded-full border transition-all group-hover:scale-105 group-active:scale-95 sm:h-12 sm:w-12" :class="voiceRooms.isMyHandRaised ? 'border-primary bg-primary text-primary-foreground shadow-sm' : 'border-primary/25 bg-primary/10 text-primary'">
                <Hand class="h-5 w-5" />
              </span>
              <span>{{ voiceRooms.isMyHandRaised ? t('voiceRooms.withdraw') : t('voiceRooms.raiseHand') }}</span>
            </button>

            <div v-else-if="voiceRooms.isListener" class="flex w-[58px] flex-col items-center gap-1.5 text-center text-[11px] font-medium text-muted-foreground sm:w-[66px]">
              <span class="flex h-11 w-11 items-center justify-center rounded-full border border-border/60 bg-muted/45 sm:h-12 sm:w-12"><Headphones class="h-5 w-5" /></span>
              <span>{{ t('voiceRooms.listening') }}</span>
            </div>

            <button
              v-else-if="voiceRooms.isSpeaker || voiceRooms.isModerator"
              type="button"
              data-voice-step-down
              class="group flex w-[58px] flex-col items-center gap-1.5 text-center text-[11px] font-medium text-foreground sm:w-[66px]"
              @click="handleStepDownToListener"
            >
              <span class="flex h-11 w-11 items-center justify-center rounded-full border border-border/60 bg-muted/45 text-muted-foreground transition-all group-hover:scale-105 group-hover:bg-muted group-active:scale-95 sm:h-12 sm:w-12"><Headphones class="h-5 w-5" /></span>
              <span>{{ t('voiceRooms.becomeListener') }}</span>
            </button>

            <button
              v-else-if="voiceRooms.activeRoom.mode === 'speaker'"
              type="button"
              data-voice-requests-trigger
              class="group flex w-[58px] flex-col items-center gap-1.5 text-center text-[11px] font-medium sm:w-[66px]"
              :class="voiceRooms.handRaiseRequests.length ? 'text-primary' : 'text-foreground'"
              @click.stop="toggleRequestsPopover"
            >
              <span class="relative flex h-11 w-11 items-center justify-center rounded-full border transition-all group-hover:scale-105 group-active:scale-95 sm:h-12 sm:w-12" :class="voiceRooms.handRaiseRequests.length ? 'border-primary/30 bg-primary/10 text-primary' : 'border-border/60 bg-muted/45 text-muted-foreground'">
                <Hand class="h-5 w-5" />
                <span v-if="voiceRooms.handRaiseRequests.length" class="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground ring-2 ring-card">{{ voiceRooms.handRaiseRequests.length }}</span>
              </span>
              <span>{{ t('voiceRooms.requests') }}</span>
            </button>

            <!-- Microphone + compact output control -->
            <div v-if="!mobileVoice || voiceRooms.canUseMic" class="relative order-first flex w-[58px] flex-col items-center gap-1.5 text-center text-[11px] font-medium sm:w-[66px]">
              <button
                type="button"
                data-voice-toggle-mic
                :disabled="!voiceRooms.canUseMic || voiceRooms.micPending"
                class="group flex flex-col items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-55"
                :class="voiceRooms.canUseMic && !voiceRooms.isMicMuted ? 'text-primary' : 'text-foreground'"
                @click="handleToggleMic"
              >
                <span class="flex h-11 w-11 items-center justify-center rounded-full border transition-all group-hover:scale-105 group-active:scale-95 sm:h-12 sm:w-12" :class="voiceRooms.canUseMic && !voiceRooms.isMicMuted ? 'border-primary bg-primary text-primary-foreground shadow-sm' : 'border-border/60 bg-muted/45 text-muted-foreground'">
                  <component :is="voiceRooms.isMicMuted || !voiceRooms.canUseMic ? MicOff : Mic" class="h-5 w-5" />
                </span>
                <span>{{ voiceRooms.canUseMic && !voiceRooms.isMicMuted ? t('voiceRooms.micOn') : t('voiceRooms.microphone') }}</span>
              </button>
              <button v-if="!mobileVoice" type="button" data-voice-volume-menu class="absolute -right-0.5 top-7 flex h-5 w-5 items-center justify-center rounded-full border border-border/70 bg-card text-muted-foreground shadow-sm hover:text-foreground" :title="t('voiceRooms.soundControl')" :aria-label="t('voiceRooms.soundControl')" @click="volumePopoverOpen = !volumePopoverOpen">
                <ChevronDown class="h-3 w-3" />
              </button>
            </div>

            <button v-if="mobileVoice" type="button" data-voice-volume-menu class="group flex w-[58px] flex-col items-center gap-1.5 text-center text-[11px] font-medium" :aria-expanded="volumePopoverOpen" :aria-label="t('voiceRooms.soundControl')" @click="volumePopoverOpen = !volumePopoverOpen">
              <span class="flex h-11 w-11 items-center justify-center rounded-full border border-border/60 bg-muted/45"><component :is="voiceRooms.isOutputMuted || voiceRooms.outputVolume === 0 ? VolumeX : Volume2" class="h-5 w-5" /></span><span>{{ t('voiceRooms.sound') }}</span>
            </button>

            <button
              v-if="voiceRooms.myRole === 'host' && !mobileVoice"
              type="button"
              data-voice-end
              class="group flex w-[58px] flex-col items-center gap-1.5 text-center text-[11px] font-medium text-rose-600 dark:text-rose-400 sm:w-[66px]"
              @click="openEndRoomDialog"
            >
              <span class="flex h-11 w-11 items-center justify-center rounded-full border border-rose-500/25 bg-rose-500/[0.07] transition-all group-hover:scale-105 group-hover:bg-rose-500/12 group-active:scale-95 sm:h-12 sm:w-12"><Power class="h-5 w-5" /></span>
              <span>{{ t('voiceRooms.endRoom') }}</span>
            </button>

            <button type="button" data-voice-leave class="group flex w-[58px] flex-col items-center gap-1.5 text-center text-[11px] font-medium text-rose-600 dark:text-rose-400 sm:w-[66px]" @click="handleLeaveRoom">
              <span class="flex h-11 w-11 items-center justify-center rounded-full border border-border/60 bg-card transition-all group-hover:scale-105 group-hover:border-rose-500/30 group-hover:bg-rose-500/[0.07] group-active:scale-95 sm:h-12 sm:w-12"><LogOut class="h-5 w-5" /></span>
              <span>{{ t('voiceRooms.leave') }}</span>
            </button>
          </div>
        </footer>
      </section>
    </div>
  </Transition>

  <Transition name="fade-slide">
    <div
      v-if="voiceRooms.activeRoom && !voiceRooms.isMinimized && voiceRooms.selectedParticipant"
      ref="participantMenuEl"
      data-participant-action-menu
      :class="{ 'voice-mobile-participant-sheet': mobileVoice }"
      role="menu"
      :style="participantMenuStyle"
      class="fixed z-[70] max-h-[calc(100dvh-24px)] w-[min(268px,calc(100vw-24px))] overflow-y-auto rounded-2xl border border-border/70 bg-popover p-1.5 text-popover-foreground shadow-2xl"
      @click.stop
    >
      <div class="flex items-center gap-3 px-2.5 py-2.5">
        <span class="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-xs font-bold text-primary ring-1 ring-border/70">
          <img v-if="voiceRooms.selectedParticipant.avatarUrl" :src="voiceRooms.selectedParticipant.avatarUrl" :alt="voiceRooms.selectedParticipant.name" class="h-full w-full object-cover" />
          <span v-else>{{ accountInitials(voiceRooms.selectedParticipant.name) }}</span>
        </span>
        <span class="min-w-0 flex-1">
          <span class="block truncate text-sm font-bold text-foreground">{{ voiceRooms.selectedParticipant.name }}</span>
          <span class="block truncate text-[11px] text-muted-foreground">
            {{ voiceRooms.selectedParticipant.username ? `@${voiceRooms.selectedParticipant.username}` : roleDisplayLabel(voiceRooms.selectedParticipant.role) }}
          </span>
        </span>
      </div>

      <button v-if="mobileVoice" type="button" :aria-label="t('voiceRooms.closeParticipantMenu')" class="absolute right-2 top-2 rounded-full p-2" @click="voiceRooms.selectParticipant(null)"><X class="h-5 w-5" /></button>
      <div class="my-1 border-t border-border/60" />

      <label v-if="voiceRooms.supportsParticipantVolume && voiceRooms.selectedParticipant.user_id !== voiceRooms.currentUserId && voiceRooms.selectedParticipant.role !== 'listener'" class="block space-y-1 rounded-xl px-3 py-2 text-xs">
        <span class="flex items-center justify-between gap-2"><span class="font-medium">{{ t('voiceRooms.participantVolume') }}</span><span class="tabular-nums text-muted-foreground">{{ voiceRooms.participantVolumes[voiceRooms.selectedParticipant.user_id] ?? 100 }}%</span></span>
        <input type="range" data-voice-participant-volume min="0" max="100" :aria-label="t('voiceRooms.participantVolumeLabel')"
          class="h-1.5 w-full cursor-pointer accent-primary" :value="voiceRooms.participantVolumes[voiceRooms.selectedParticipant.user_id] ?? 100"
          @input="voiceRooms.setParticipantVolume(voiceRooms.selectedParticipant.user_id, Number(($event.target as HTMLInputElement).value))" />
      </label>
      <button
        v-if="voiceRooms.selectedParticipant.profileId"
        type="button"
        role="menuitem"
        data-action-view-profile
        class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium transition-colors hover:bg-muted"
        @click="visitParticipantProfile(voiceRooms.selectedParticipant.profileId)"
      >
        <UserRound class="h-4 w-4 text-muted-foreground" />
        <span>{{ t('voiceRooms.visitProfile') }}</span>
      </button>
      <button
        v-if="voiceRooms.selectedParticipant.role === 'listener' && voiceRooms.canManageRoomSpeakers && voiceRooms.activeRoom.mode === 'speaker'"
        type="button"
        role="menuitem"
        data-action-invite-speaker
        class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium transition-colors hover:bg-muted"
        @click="handleInviteToSpeak(voiceRooms.selectedParticipant.user_id)"
      >
        <Mic class="h-4 w-4 text-muted-foreground" />
        <span>{{ t('voiceRooms.inviteSpeak') }}</span>
      </button>
      <button
        v-if="voiceRooms.selectedParticipant.handRaised && voiceRooms.canManageRoomSpeakers"
        type="button"
        role="menuitem"
        data-action-reject-hand
        class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium transition-colors hover:bg-muted"
        @click="handleDismissHand(voiceRooms.selectedParticipant.user_id)"
      >
        <X class="h-4 w-4 text-muted-foreground" />
        <span>{{ t('voiceRooms.rejectHand') }}</span>
      </button>
      <button
        v-if="(voiceRooms.selectedParticipant.role === 'speaker' || voiceRooms.selectedParticipant.role === 'moderator') && canDemoteSelected"
        type="button"
        role="menuitem"
        data-action-demote-listener
        class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium transition-colors hover:bg-muted"
        @click="handleMoveToListener(voiceRooms.selectedParticipant.user_id)"
      >
        <Headphones class="h-4 w-4 text-muted-foreground" />
        <span>{{ voiceRooms.selectedParticipant.user_id === voiceRooms.currentUserId ? t('voiceRooms.stepDown') : t('voiceRooms.demote') }}</span>
      </button>
      <button
        v-if="voiceRooms.selectedParticipant.user_id !== voiceRooms.currentUserId && !voiceRooms.selectedParticipant.isMuted && canDemoteSelected"
        type="button"
        role="menuitem"
        data-action-mute-speaker
        class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium transition-colors hover:bg-muted"
        @click="handleMuteParticipant(voiceRooms.selectedParticipant.user_id)"
      >
        <MicOff class="h-4 w-4 text-muted-foreground" />
        <span>{{ t('voiceRooms.mute') }}</span>
      </button>
      <button
        v-if="voiceRooms.canManageRoomModerators && voiceRooms.selectedParticipant.role === 'speaker'"
        type="button"
        role="menuitem"
        data-action-assign-mod
        class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium transition-colors hover:bg-muted"
        @click="handleAssignModerator(voiceRooms.selectedParticipant.user_id)"
      >
        <ShieldCheck class="h-4 w-4 text-muted-foreground" />
        <span>{{ t('voiceRooms.assignModerator') }}</span>
      </button>
      <button
        v-if="voiceRooms.canManageRoomModerators && voiceRooms.selectedParticipant.role === 'moderator'"
        type="button"
        role="menuitem"
        data-action-revoke-mod
        class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium transition-colors hover:bg-muted"
        @click="handleRevokeModerator(voiceRooms.selectedParticipant.user_id)"
      >
        <ShieldOff class="h-4 w-4 text-muted-foreground" />
        <span>{{ t('voiceRooms.revokeModerator') }}</span>
      </button>

      <template v-if="canRemoveSelected">
        <div class="my-1 border-t border-border/60" />
        <button
          type="button"
          role="menuitem"
          data-action-remove-participant
          class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-rose-600 transition-colors hover:bg-rose-500/10 dark:text-rose-400"
          @click="handleRemoveParticipant(voiceRooms.selectedParticipant.user_id)"
        >
          <UserRoundX class="h-4 w-4" />
          <span>{{ t('voiceRooms.removeParticipant') }}</span>
        </button>
      </template>
    </div>
  </Transition>

  <!-- ===================================================================== -->
  <!-- 2. OVAL FLOATING MINI PLAYER (Minimized Persistent Audio Connection)  -->
  <!-- ===================================================================== -->
  <Transition name="fade-slide">
    <aside
      v-if="voiceRooms.activeRoom && voiceRooms.isMinimized"
      data-voice-mini-player
      :class="{ 'voice-mobile-mini': mobileVoice }"
      class="fixed bottom-5 right-5 z-50 flex max-w-[calc(100%-2.5rem)] items-center gap-2 rounded-full border border-border/70 bg-card/95 px-2.5 py-1.5 text-foreground shadow-xl backdrop-blur-md"
    >
      <!-- Active Speaker or Host Avatar with Live Pulse -->
      <button
        type="button"
        class="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-bold text-primary ring-1 ring-primary/35 transition-transform hover:scale-105 overflow-hidden"
        :title="t('voiceRooms.expand')"
        @click="voiceRooms.expandRoom()"
      >
        <img
          v-if="miniAvatarPerson?.avatarUrl"
          :src="miniAvatarPerson.avatarUrl"
          :alt="miniAvatarPerson.name"
          class="h-full w-full rounded-full object-cover"
        />
        <span v-else-if="miniAvatarPerson">{{ accountInitials(miniAvatarPerson.name) }}</span>
        <Radio v-else class="h-4 w-4 text-primary" />
        <span class="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-emerald-500" />
      </button>

      <!-- Room Name & Live Count Info -->
      <button
        type="button"
        class="min-w-0 max-w-[160px] pr-1 text-left"
        @click="voiceRooms.expandRoom()"
      >
        <div class="flex items-center gap-1.5">
          <span class="truncate text-xs font-semibold text-foreground">{{ voiceRooms.activeRoom.title }}</span>
        </div>
        <p class="truncate text-[10px] text-muted-foreground tabular-nums">
          <span class="font-medium" :class="qualityPresentation.className">{{ voiceRooms.connection === 'connected' ? t('voiceRooms.connected') : t('voiceRooms.reconnecting') }}</span>
          <span class="mx-1 text-muted-foreground/50">·</span>
          <span>{{ t('voiceRooms.peopleCount', voiceRooms.totalParticipantCount) }}</span>
        </p>
      </button>

      <!-- Role-Appropriate Quick Control -->
      <div class="flex items-center gap-1">
        <!-- If Speaker/Host/Mod: Quick Mic Toggle -->
        <button
          v-if="voiceRooms.canUseMic"
          type="button"
          class="inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors"
          :class="
            voiceRooms.isMicMuted
              ? 'bg-muted/70 text-rose-500 hover:bg-muted'
              : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
          "
          :disabled="voiceRooms.micPending"
          :title="voiceRooms.isMicMuted ? t('voiceRooms.unmuteMic') : t('voiceRooms.muteMic')"
          :aria-label="voiceRooms.isMicMuted ? t('voiceRooms.unmuteMic') : t('voiceRooms.muteMic')"
          @click="handleToggleMic"
        >
          <component :is="voiceRooms.isMicMuted ? MicOff : Mic" class="h-3.5 w-3.5" />
        </button>

        <!-- If Listener: Quick Raise Hand Toggle -->
        <button
          v-else-if="voiceRooms.isListener && voiceRooms.activeRoom.mode === 'speaker'"
          type="button"
          class="inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors"
          :class="
            voiceRooms.isMyHandRaised
              ? 'bg-amber-500/15 text-amber-600'
              : 'bg-violet-500/12 text-violet-600'
          "
          :title="voiceRooms.isMyHandRaised ? t('voiceRooms.withdrawHand') : t('voiceRooms.raiseHand')"
          :aria-label="voiceRooms.isMyHandRaised ? t('voiceRooms.withdrawHand') : t('voiceRooms.raiseHand')"
          @click="handleToggleHand"
        >
          <Hand class="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          class="inline-flex h-8 w-8 items-center justify-center rounded-full text-rose-600 transition-colors hover:bg-rose-500/12"
          :title="t('voiceRooms.leaveRoom')"
          :aria-label="t('voiceRooms.leaveRoom')"
          @click="handleLeaveRoom"
        >
          <LogOut class="h-3.5 w-3.5" />
        </button>
      </div>
    </aside>
  </Transition>

  <Transition name="fade-slide">
    <div
      v-if="lifecycleDialog"
      class="fixed inset-0 z-[70] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
      @click.self="closeLifecycleDialog"
      @keydown.esc.stop.prevent="closeLifecycleDialog"
    >
      <section
        role="dialog"
        aria-modal="true"
        :aria-labelledby="lifecycleDialog === 'end' ? 'voice-end-title' : 'voice-leave-title'"
        class="w-full max-w-md rounded-[24px] border border-border/70 bg-card p-5 text-foreground shadow-2xl sm:p-6"
      >
        <div class="flex items-start gap-3">
          <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
            <Power v-if="lifecycleWillEnd" class="h-5 w-5" />
            <LogOut v-else class="h-5 w-5" />
          </div>
          <div class="min-w-0 flex-1">
            <h3 :id="lifecycleDialog === 'end' ? 'voice-end-title' : 'voice-leave-title'" class="text-base font-bold">
              {{ lifecycleTitle }}
            </h3>
            <p class="mt-1 text-sm leading-5 text-muted-foreground">{{ lifecycleDescription }}</p>
          </div>
          <button type="button" class="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" :aria-label="t('voiceRooms.close')" @click="closeLifecycleDialog">
            <X class="h-4 w-4" />
          </button>
        </div>

        <div v-if="lifecycleDialog === 'leave' && voiceRooms.activeModerators.length" class="mt-5 space-y-2">
          <p class="text-xs font-semibold text-muted-foreground">{{ t('voiceRooms.successor') }}</p>
          <button
            v-for="moderator in voiceRooms.activeModerators"
            :key="moderator.id"
            type="button"
            class="flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition-colors"
            :class="successorId === moderator.id ? 'border-primary/45 bg-primary/8' : 'border-border/70 hover:bg-muted/60'"
            @click="successorId = moderator.id"
          >
            <span class="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-xs font-bold text-primary">
              <img v-if="moderator.avatarUrl" :src="moderator.avatarUrl" :alt="moderator.name" class="h-full w-full object-cover" />
              <span v-else>{{ accountInitials(moderator.name) }}</span>
            </span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-semibold">{{ moderator.name }}</span>
              <span class="block text-xs text-muted-foreground">{{ t('voiceRooms.moderator') }}</span>
            </span>
            <span class="flex h-5 w-5 items-center justify-center rounded-full border" :class="successorId === moderator.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border'">
              <Check v-if="successorId === moderator.id" class="h-3 w-3" />
            </span>
          </button>
        </div>

        <p v-if="voiceRooms.error" role="alert" class="mt-4 rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">{{ voiceRooms.error }}</p>

        <div class="mt-6 flex justify-end gap-2">
          <button type="button" :disabled="voiceRooms.actionPending" class="h-10 rounded-xl bg-muted px-4 text-sm font-semibold text-foreground hover:bg-muted/80 disabled:opacity-60" @click="closeLifecycleDialog">
            {{ t('voiceRooms.dismiss') }}
          </button>
          <button
            type="button"
            :disabled="voiceRooms.actionPending || (!lifecycleWillEnd && !successorId)"
            class="inline-flex h-10 items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
            @click="confirmLifecycleAction"
          >
            <Power v-if="lifecycleWillEnd" class="h-4 w-4" />
            <LogOut v-else class="h-4 w-4" />
            {{ lifecycleConfirmLabel }}
          </button>
        </div>
      </section>
    </div>
  </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  AudioLines,
  Check,
  ChevronDown,
  Crown,
  Hand,
  Headphones,
  LogOut,
  Mic,
  MicOff,
  Minimize2,
  MoreHorizontal,
  Power,
  Radio,
  Settings2,
  ShieldCheck,
  ShieldOff,
  UserRound,
  UserRoundX,
  Volume2,
  VolumeX,
  X,
} from 'lucide-vue-next'
import { useVoiceRoomsStore } from '@/stores/voiceRooms'
import { useUIStore } from '@/stores/ui'
import { accountInitials } from '@/lib/accountProfile'
import { openPublicProfile } from '@/lib/publicProfile'

const { t } = useI18n()
const voiceRooms = useVoiceRoomsStore()
const ui = useUIStore()
const mobileVoice = ref(false)
onMounted(() => {
  mobileVoice.value = document.querySelector('[data-mobile-app]') !== null
  window.addEventListener('pomodolist:mobile-back', handleMobileBack)
})
onBeforeUnmount(() => window.removeEventListener('pomodolist:mobile-back', handleMobileBack))

function handleMobileBack(event: Event) {
  if (!mobileVoice.value || event.defaultPrevented || !voiceRooms.activeRoom) return
  if (lifecycleDialog.value) { event.preventDefault(); closeLifecycleDialog(); return }
  if (voiceRooms.isMinimized) return
  event.preventDefault()
  if (voiceRooms.selectedParticipant) voiceRooms.selectParticipant(null)
  else if (headerMenuOpen.value) headerMenuOpen.value = false
  else if (requestsExpanded.value) requestsExpanded.value = false
  else if (volumePopoverOpen.value) volumePopoverOpen.value = false
  else if (audioSettingsOpen.value) toggleAudioSettings()
  else voiceRooms.minimizeRoom()
}
const audioSettingsOpen = ref(false)
const inputDevices = computed(() => voiceRooms.audioDevices.filter((device) => device.kind === 'audioinput'))
const outputDevices = computed(() => voiceRooms.audioDevices.filter((device) => device.kind === 'audiooutput'))
const audioDeviceControlsDisabled = computed(() => voiceRooms.connection !== 'connected' || voiceRooms.devicePending || voiceRooms.micPending || voiceRooms.micTestState !== 'idle')
const qualityPresentation = computed(() => {
  if (voiceRooms.connection === 'reconnecting') return { label: t('voiceRooms.reconnectingQuality'), className: 'text-amber-600 dark:text-amber-400' }
  switch (voiceRooms.quality) {
    case 'excellent': return { label: t('voiceRooms.excellent'), className: 'text-emerald-600 dark:text-emerald-400' }
    case 'good': return { label: t('voiceRooms.good'), className: 'text-emerald-600 dark:text-emerald-400' }
    case 'poor': return { label: t('voiceRooms.poor'), className: 'text-amber-600 dark:text-amber-400' }
    case 'lost': return { label: t('voiceRooms.lost'), className: 'text-destructive' }
    default: return { label: t('voiceRooms.measuring'), className: 'text-muted-foreground' }
  }
})
function metricValue(value: number | null, unit: string, decimals = 0) {
  return value === null ? '—' : value.toFixed(decimals) + unit
}
function toggleAudioSettings() {
  audioSettingsOpen.value = !audioSettingsOpen.value
  if (audioSettingsOpen.value) void voiceRooms.refreshAudioDevices()
  else voiceRooms.stopMicrophoneTest()
}
async function changeDevice(kind: 'audioinput' | 'audiooutput', event: Event) {
  const element = event.target as HTMLSelectElement
  if (!await voiceRooms.setAudioDevice(kind, element.value)) {
    element.value = kind === 'audioinput' ? voiceRooms.microphoneId : voiceRooms.speakerId
  }
}
watch(() => [voiceRooms.activeRoom?.code, voiceRooms.isMinimized], () => {
  audioSettingsOpen.value = false
  voiceRooms.stopMicrophoneTest()
})

const miniAvatarPerson = computed(() => voiceRooms.activeSpeaker || voiceRooms.host || null)

function visitParticipantProfile(profileId?: string) {
  if (!profileId) return
  voiceRooms.minimizeRoom()
  openPublicProfile(profileId)
}

const requestsExpanded = ref(false)
const volumePopoverOpen = ref(false)
const headerMenuOpen = ref(false)
const participantMenuEl = ref<HTMLElement | null>(null)
const participantMenuPosition = ref<{
  placement: 'above' | 'below'
  left: number
  top?: number
  bottom?: number
}>({ placement: 'above', left: 12, bottom: 12 })
const lifecycleDialog = ref<'leave' | 'end' | null>(null)
const successorId = ref('')
const roomWindow = ref<HTMLElement | null>(null)
watch(roomWindow, (element) => element?.focus({ preventScroll: true }), { flush: 'post' })
watch(() => voiceRooms.handRaiseRequests.length, (count) => {
  if (count === 0) requestsExpanded.value = false
})

const displayedListeners = computed(() => {
  if (voiceRooms.showAllListeners) return voiceRooms.listeners
  return voiceRooms.listeners.slice(0, 8)
})

const extraListenersCount = computed(() => {
  return Math.max(0, voiceRooms.totalListenerCount - displayedListeners.value.length)
})

const lifecycleWillEnd = computed(() => {
  return lifecycleDialog.value === 'end' || voiceRooms.totalParticipantCount <= 1 || voiceRooms.activeModerators.length === 0
})

const lifecycleTitle = computed(() => {
  if (lifecycleDialog.value === 'end') return t('voiceRooms.endEveryone')
  if (voiceRooms.totalParticipantCount <= 1) return t('voiceRooms.endAndLeave')
  if (!voiceRooms.activeModerators.length) return t('voiceRooms.activeModeratorRequired')
  return t('voiceRooms.transferAndLeave')
})

const lifecycleDescription = computed(() => {
  if (lifecycleDialog.value === 'end') return t('voiceRooms.endEveryoneHint')
  if (voiceRooms.totalParticipantCount <= 1) return t('voiceRooms.aloneHint')
  if (!voiceRooms.activeModerators.length) return t('voiceRooms.moderatorRequiredHint')
  return t('voiceRooms.transferHint')
})

const lifecycleConfirmLabel = computed(() => lifecycleWillEnd.value ? t('voiceRooms.endRoom') : t('voiceRooms.transferExit'))

const canDemoteSelected = computed(() => {
  const target = voiceRooms.selectedParticipant
  if (!target || target.role === 'host' || target.role === 'listener') return false
  return target.id === voiceRooms.currentUserId || voiceRooms.myRole === 'host' || (voiceRooms.myRole === 'moderator' && target.role === 'speaker')
})

const canRemoveSelected = computed(() => {
  const target = voiceRooms.selectedParticipant
  if (!target || target.id === voiceRooms.currentUserId || target.role === 'host') return false
  if (voiceRooms.myRole === 'host') return true
  return voiceRooms.myRole === 'moderator' && (target.role === 'speaker' || target.role === 'listener')
})

const participantMenuStyle = computed(() => (
  participantMenuPosition.value.placement === 'above'
    ? { bottom: `${participantMenuPosition.value.bottom ?? 12}px`, left: `${participantMenuPosition.value.left}px` }
    : { top: `${participantMenuPosition.value.top ?? 12}px`, left: `${participantMenuPosition.value.left}px` }
))

function roleDisplayLabel(role: typeof voiceRooms.myRole): string {
  switch (role) {
    case 'host':
      return t('voiceRooms.host')
    case 'moderator':
      return t('voiceRooms.moderator')
    case 'speaker':
      return t('voiceRooms.speaker')
    default:
      return t('voiceRooms.listener')
  }
}

function handleToggleHand() {
  return voiceRooms.control({ action: 'hand', raised: !voiceRooms.isMyHandRaised })
}

function closeFloatingMenus(event: MouseEvent) {
  if (!(event.target instanceof Element)) return
  if (volumePopoverOpen.value && !event.target.closest('[data-voice-volume-popover], [data-voice-volume-menu]')) {
    volumePopoverOpen.value = false
  }
  if (requestsExpanded.value && !event.target.closest('[data-voice-requests-popover], [data-voice-requests-trigger]')) {
    requestsExpanded.value = false
  }
  if (headerMenuOpen.value && !event.target.closest('[data-voice-room-menu], [data-voice-room-menu-trigger]')) {
    headerMenuOpen.value = false
  }
  if (voiceRooms.selectedParticipant && !event.target.closest('[data-participant-action-menu], [data-voice-participant], [data-voice-listener]')) {
    voiceRooms.selectParticipant(null)
  }
}

function toggleRequestsPopover() {
  if (!voiceRooms.handRaiseRequests.length) {
    requestsExpanded.value = false
    return
  }
  volumePopoverOpen.value = false
  headerMenuOpen.value = false
  requestsExpanded.value = !requestsExpanded.value
}

function openParticipantMenu(event: MouseEvent, participantId: string) {
  if (voiceRooms.selectedParticipantId === participantId) {
    voiceRooms.selectParticipant(null)
    return
  }
  const trigger = event.currentTarget as HTMLElement | null
  if (!trigger) return
  const anchor = (trigger.firstElementChild as HTMLElement | null) ?? trigger
  const rect = anchor.getBoundingClientRect()
  const margin = 12
  const gap = 8
  const width = Math.min(268, window.innerWidth - margin * 2)
  const left = Math.max(margin, Math.min(window.innerWidth - width - margin, rect.left + rect.width / 2 - width / 2))
  const bottom = Math.max(margin, window.innerHeight - rect.top + gap)
  participantMenuPosition.value = { placement: 'above', left, bottom }
  headerMenuOpen.value = false
  volumePopoverOpen.value = false
  requestsExpanded.value = false
  voiceRooms.selectParticipant(participantId)

  void nextTick(() => {
    const menuEl = participantMenuEl.value
    if (!menuEl || voiceRooms.selectedParticipantId !== participantId) return
    const menuWidth = menuEl.offsetWidth || width
    const menuHeight = menuEl.offsetHeight || 220
    const clampedLeft = Math.max(margin, Math.min(window.innerWidth - menuWidth - margin, rect.left + rect.width / 2 - menuWidth / 2))
    const aboveTop = rect.top - gap - menuHeight
    if (aboveTop < margin) {
      participantMenuPosition.value = {
        placement: 'below',
        left: clampedLeft,
        top: Math.min(window.innerHeight - menuHeight - margin, rect.bottom + gap),
      }
    } else if (clampedLeft !== participantMenuPosition.value.left) {
      participantMenuPosition.value = {
        ...participantMenuPosition.value,
        left: clampedLeft,
      }
    }
  })
}

function minimizeFromMenu() {
  headerMenuOpen.value = false
  voiceRooms.minimizeRoom()
}

function toggleOutputFromMenu() {
  voiceRooms.toggleOutputMute()
  headerMenuOpen.value = false
}

function openEndFromMenu() {
  headerMenuOpen.value = false
  openEndRoomDialog()
}

function leaveFromMenu() {
  headerMenuOpen.value = false
  void handleLeaveRoom()
}

function handleToggleMic() { return voiceRooms.toggleMic() }
function handleStepDownToListener() { return voiceRooms.control({ action: 'step-down' }) }
function handleAcceptInvite() { return voiceRooms.control({ action: 'accept' }) }
function handleDeclineInvite() { return voiceRooms.control({ action: 'decline' }) }

function moderate(action: string, id: string) {
  const target = voiceRooms.participants.find((participant) => participant.id === id)
  return target ? voiceRooms.control({ action, target: target.id, sid: target.sid }) : Promise.resolve(false)
}

async function handleInviteToSpeak(id: string) {
  if (await moderate('approve', id)) voiceRooms.selectParticipant(null)
}

async function handleDismissHand(id: string) {
  if (await moderate('reject', id)) voiceRooms.selectParticipant(null)
}
function handleApproveHand(id: string) { return moderate('approve', id) }
function handleRejectHand(id: string) { return moderate('reject', id) }
async function handleAssignModerator(id: string) {
  if (await moderate('assign-moderator', id)) voiceRooms.selectParticipant(null)
}
async function handleRevokeModerator(id: string) {
  if (await moderate('revoke-moderator', id)) voiceRooms.selectParticipant(null)
}
async function handleMuteParticipant(id: string) {
  if (await moderate('mute', id)) voiceRooms.selectParticipant(null)
}

async function handleRemoveParticipant(id: string) {
  const targetName = voiceRooms.selectedParticipant?.name || t('voiceRooms.participant')
  if (!(await moderate('kick', id))) return
  voiceRooms.selectParticipant(null)
  ui.addToast(t('voiceRooms.removedToast', { name: targetName }), 'info')
}

function handleMoveToListener(id: string) {
  const action = id === voiceRooms.currentUserId ? handleStepDownToListener() : moderate('demote', id)
  void action.then((completed) => {
    if (completed) voiceRooms.selectParticipant(null)
  })
  return action
}

async function handleLeaveRoom() {
  volumePopoverOpen.value = false
  requestsExpanded.value = false
  voiceRooms.error = ''
  if (voiceRooms.myRole === 'host') {
    successorId.value = voiceRooms.activeModerators[0]?.id || ''
    lifecycleDialog.value = 'leave'
    return
  }
  if (await voiceRooms.leaveRoom()) ui.addToast(t('voiceRooms.leftToast'), 'info')
}

function openEndRoomDialog() {
  voiceRooms.error = ''
  successorId.value = ''
  lifecycleDialog.value = 'end'
}

function closeLifecycleDialog() {
  if (voiceRooms.actionPending) return
  lifecycleDialog.value = null
  successorId.value = ''
  voiceRooms.error = ''
}

async function confirmLifecycleAction() {
  const shouldEnd = lifecycleWillEnd.value
  let completed = false
  if (shouldEnd) {
    completed = await voiceRooms.endRoom()
  } else {
    const successor = voiceRooms.activeModerators.find((moderator) => moderator.id === successorId.value)
    if (!successor) return
    completed = await voiceRooms.leaveRoom(successor.id, successor.sid)
  }
  if (!completed) return
  lifecycleDialog.value = null
  successorId.value = ''
  ui.addToast(shouldEnd ? t('voiceRooms.endedToast') : t('voiceRooms.transferredToast'), 'info')
}
</script>

<style scoped>
.voice-mobile-room-modal { z-index: 65; padding: 0; align-items: stretch; background:hsl(var(--card)); }
.voice-mobile-room-modal > section { width:100%; max-width:none; height:100vh; height:100dvh; max-height:100vh; max-height:100dvh; border:0; border-radius:0; box-shadow:none; padding-top:env(safe-area-inset-top,0px); }
.voice-mobile-room-modal [data-voice-room-header] { gap:6px; padding:8px max(12px,env(safe-area-inset-right,0px)) 6px max(12px,env(safe-area-inset-left,0px)); }
.voice-mobile-room-modal [data-voice-room-header] h2 { font-size:18px; white-space:normal; overflow-wrap:anywhere; }
.voice-mobile-icon,.voice-mobile-room-modal [data-voice-room-header] button { min-width:48px; min-height:48px; display:inline-flex; align-items:center; justify-content:center; }
.voice-mobile-room-status { display:flex; flex-wrap:wrap; justify-content:space-between; gap:6px; font-size:12px; color:hsl(var(--muted-foreground)); padding:0 16px 12px; border-bottom:1px solid hsl(var(--border)/.6); }
.voice-mobile-room-modal [data-voice-room-body] { min-height:0; overscroll-behavior:contain; padding:16px; }
.voice-mobile-room-modal [data-voice-room-body] section { min-width:0; }
.voice-mobile-room-modal [data-voice-room-body] button,.voice-mobile-room-modal [data-speaker-invite-banner] button { min-height:44px; }
.voice-mobile-room-modal [data-voice-room-controls] { flex-shrink:0; padding:12px max(8px,env(safe-area-inset-right,0px)) calc(12px + env(safe-area-inset-bottom,0px)) max(8px,env(safe-area-inset-left,0px)); }
.voice-mobile-room-modal [data-voice-room-controls] button { min-width:48px; min-height:48px; }
.voice-mobile-room-modal [data-voice-room-controls] button > span:first-child { min-width:48px; min-height:48px; }
.voice-mobile-room-modal [data-voice-room-controls] [data-voice-volume-popover] button { min-width:44px; min-height:44px; }
.voice-mobile-room-modal button:focus-visible,.voice-mobile-mini button:focus-visible,.voice-mobile-participant-sheet button:focus-visible { outline:2px solid hsl(var(--primary)); outline-offset:2px; }
.voice-mobile-participant-sheet { top:auto!important; left:0!important; bottom:0!important; width:100%; max-height:75vh; max-height:75dvh; padding:10px 14px calc(12px + env(safe-area-inset-bottom,0px)); border-radius:24px 24px 0 0; }
.voice-mobile-participant-sheet button { min-height:48px; }
.voice-mobile-mini { min-height:56px; border-radius:16px; }
.voice-mobile-mini button { min-height:44px; }
.voice-mobile-mini button:not(:nth-child(2)) { min-width:44px; }
.voice-mobile-mini > button:nth-child(2) { flex:1; min-width:0; max-width:unset; }
</style>

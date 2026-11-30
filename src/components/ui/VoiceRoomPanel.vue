<template>
  <!-- ===================================================================== -->
  <!-- 1. FULL FLOATING VOICE ROOM WINDOW (Tandem Language Party Style)      -->
  <!-- ===================================================================== -->
  <Teleport to="body">
  <Transition name="fade-slide">
    <div
      v-if="voiceRooms.activeRoom && !voiceRooms.isMinimized"
      data-voice-room-modal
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
        @click.capture="closeVolumeOnOutsideClick"
        class="relative flex max-h-[92dvh] w-full max-w-[820px] flex-col overflow-hidden rounded-[28px] border border-border/70 bg-card text-foreground shadow-2xl"
      >
        <!-- TOP HEADER -->
        <header class="flex flex-wrap items-start justify-between gap-3 border-b border-border/40 px-5 py-4 sm:px-7 sm:py-5">
          <div class="flex min-w-0 flex-1 items-start gap-3.5 sm:gap-4">
            <!-- Category Squircle Icon -->
            <div
              class="flex h-13 w-13 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-2xl shadow-sm"
              :class="voiceRooms.activeRoom.avatarClass"
            >
              <component :is="categoryIcon(voiceRooms.activeRoom.category)" class="h-6 w-6 sm:h-7 sm:w-7 stroke-[2.2]" />
            </div>

            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                  :class="voiceRooms.activeRoom.categoryBadgeClass"
                >
                  {{ voiceRooms.activeRoom.categoryLabel }}
                </span>
              </div>

              <h2 class="truncate text-lg font-bold tracking-tight text-foreground sm:text-xl">
                {{ voiceRooms.activeRoom.title }}
              </h2>

              <p class="line-clamp-1 text-xs text-muted-foreground">
                {{ voiceRooms.activeRoom.description }}
              </p>
            </div>
          </div>

          <!-- Header Right Badges & Window Controls -->
          <div class="flex shrink-0 items-center gap-2">
            <!-- Live Indicator Pill -->
            <span
              class="inline-flex items-center gap-1.5 rounded-full border border-rose-500/20 bg-rose-500/10 px-3 py-1 text-xs font-semibold text-rose-600 dark:text-rose-400"
            >
              <span class="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
              {{ voiceRooms.connection === 'connected' ? 'Canlı' : 'Yeniden bağlanıyor…' }}
            </span>

            <!-- Participant Count Pill -->
            <span
              class="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/40 px-3 py-1 text-xs font-medium text-foreground"
            >
              <Users class="h-3.5 w-3.5 text-muted-foreground" />
              <span><strong class="font-bold">{{ voiceRooms.totalParticipantCount }}</strong> Katılımcı</span>
            </span>

            <!-- Minimize Window Button (Keeps audio connection alive) -->
            <button
              type="button"
              data-voice-minimize
              class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-muted/60 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              title="Pencereyi Küçült (Sohbet devam eder)"
              aria-label="Küçült"
              @click="voiceRooms.minimizeRoom()"
            >
              <Minus class="h-4 w-4" />
            </button>

            <!-- Close Window Button (Minimizes to mini-player per Section 2 rule) -->
            <button
              type="button"
              data-voice-close
              class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-muted/60 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              title="Arka Plana Al (Odadan ayrılmaz)"
              aria-label="Pencereyi Kapat"
              @click="voiceRooms.closePanel()"
            >
              <X class="h-4 w-4" />
            </button>
          </div>
        </header>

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
                <p class="text-xs font-bold text-foreground">Konuşmacı olmaya davet edildin</p>
                <p class="text-[11px] text-muted-foreground">
                  <strong>{{ voiceRooms.myPendingInvitation.invitedByName }}</strong> seni konuşmacı olarak davet etti. Mikrofonun başlangıçta kapalı olacak.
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
                <span>Kabul Et</span>
              </button>
              <button
                type="button"
                data-decline-speaker-invite
                class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                @click="handleDeclineInvite"
              >
                <span>Reddet</span>
              </button>
            </div>
          </div>
        </Transition>

        <!-- MAIN SCROLLABLE BODY -->
        <div class="flex-1 overflow-y-auto px-5 py-4 sm:px-7 sm:py-5 space-y-5">
          <div v-if="voiceRooms.needsAudioGesture || voiceRooms.error" class="flex flex-wrap items-center justify-between gap-2">
            <button v-if="voiceRooms.needsAudioGesture" type="button" class="rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary" @click="voiceRooms.enableAudio()">Sesi Başlat</button>
            <p v-if="voiceRooms.error" role="alert" class="w-full text-xs text-destructive">{{ voiceRooms.error }}</p>
          </div>
          <!-- =============================================================== -->
          <!-- SECTION A: EV SAHİBİ VE KONUŞMACILAR                            -->
          <!-- =============================================================== -->
          <section class="space-y-4">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <Mic class="h-4.5 w-4.5 text-foreground" />
                <h3 class="text-sm font-bold text-foreground sm:text-base">Ev Sahibi ve Konuşmacılar</h3>
                <span class="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-2 text-xs font-semibold text-muted-foreground">
                  {{ voiceRooms.speakersAndHost.length }}
                </span>
              </div>
            </div>

            <!-- Speakers Avatar Grid -->
            <div class="grid grid-cols-3 gap-4 sm:grid-cols-6">
              <button
                v-for="speaker in voiceRooms.speakersAndHost"
                :key="speaker.user_id"
                type="button"
                :data-voice-participant="speaker.user_id"
                class="group flex flex-col items-center text-center outline-none"
                @click="voiceRooms.selectParticipant(speaker.user_id)"
              >
                <!-- Avatar Circle with Speaking Ring & Role/Mic Badges -->
                <div class="relative">
                  <div
                    class="relative flex h-16 w-16 sm:h-[72px] sm:w-[72px] items-center justify-center rounded-full bg-primary/10 text-sm sm:text-base font-bold text-primary p-0.5 transition-all duration-200 group-hover:scale-103 overflow-hidden"
                    :class="
                      speaker.isSpeaking && !speaker.isMuted
                        ? 'ring-3 ring-violet-500/80 shadow-[0_0_20px_rgba(139,92,246,0.45)]'
                        : voiceRooms.selectedParticipantId === speaker.user_id
                          ? 'ring-2 ring-primary'
                          : 'ring-1 ring-border/60'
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
                    class="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-violet-600 text-white ring-2 ring-card shadow-xs"
                    title="Şu an konuşuyor"
                  >
                    <AudioLines class="h-3.5 w-3.5 animate-pulse" />
                  </span>

                  <!-- 2. Host Crown Badge -->
                  <span
                    v-else-if="speaker.role === 'host'"
                    class="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-violet-600 text-white ring-2 ring-card shadow-xs"
                    title="Ev Sahibi"
                  >
                    <Crown class="h-3.5 w-3.5" />
                  </span>

                  <!-- 3. Moderator Shield Badge -->
                  <span
                    v-else-if="speaker.role === 'moderator'"
                    class="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-blue-500 text-white ring-2 ring-card shadow-xs"
                    title="Moderatör"
                  >
                    <ShieldCheck class="h-3.5 w-3.5" />
                  </span>

                  <!-- 4. Muted Speaker Badge -->
                  <span
                    v-else-if="speaker.isMuted"
                    class="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full border border-border/80 bg-card text-rose-500 ring-2 ring-card shadow-xs"
                    title="Mikrofon Kapalı"
                  >
                    <MicOff class="h-3.5 w-3.5" />
                  </span>

                  <!-- 5. Unmuted Idle Speaker Badge -->
                  <span
                    v-else
                    class="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white ring-2 ring-card shadow-xs"
                    title="Mikrofon Açık"
                  >
                    <Mic class="h-3.5 w-3.5" />
                  </span>

                  <!-- Secondary Top-Right Mute Badge for Host/Moderator when muted -->
                  <span
                    v-if="(speaker.role === 'host' || speaker.role === 'moderator') && speaker.isMuted"
                    class="absolute -top-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-border/80 bg-card text-rose-500 shadow-2xs"
                    title="Mikrofon Kapalı"
                  >
                    <MicOff class="h-3 w-3" />
                  </span>
                </div>

                <!-- Name -->
                <span class="mt-2 max-w-[96px] truncate text-xs sm:text-[13px] font-bold text-foreground group-hover:text-primary">
                  {{ speaker.name }}
                  <template v-if="speaker.user_id === voiceRooms.currentUserId"> (Sen)</template>
                </span>

                <!-- Role Pill -->
                <span
                  v-if="speaker.role === 'host'"
                  class="mt-1 inline-flex items-center rounded-full bg-violet-500/12 px-2.5 py-0.5 text-[10px] font-semibold text-violet-600 dark:text-violet-300"
                >
                  Ev Sahibi
                </span>
                <span
                  v-else-if="speaker.role === 'moderator'"
                  class="mt-1 inline-flex items-center rounded-full bg-blue-500/12 px-2.5 py-0.5 text-[10px] font-semibold text-blue-600 dark:text-blue-300"
                >
                  Moderatör
                </span>
              </button>
            </div>
          </section>

          <!-- SELECTED PARTICIPANT PROFILE & ROLE ACTIONS CARD -->
          <Transition name="fade-slide">
            <div
              v-if="voiceRooms.selectedParticipant"
              data-participant-action-menu
              class="rounded-2xl border border-border/80 bg-muted/30 p-3.5 sm:p-4"
            >
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    class="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-xs font-bold text-primary ring-2 ring-border transition-transform"
                    :class="voiceRooms.selectedParticipant.avatarUrl ? 'hover:scale-105 cursor-zoom-in' : 'cursor-default'"
                    :title="voiceRooms.selectedParticipant.avatarUrl ? 'Profil fotoğrafını büyüt' : ''"
                    @click="voiceRooms.selectedParticipant.avatarUrl && openProfilePhotoPreview({ url: voiceRooms.selectedParticipant.avatarUrl, name: voiceRooms.selectedParticipant.name, subtitle: roleDisplayLabel(voiceRooms.selectedParticipant.role) })"
                  >
                    <img
                      v-if="voiceRooms.selectedParticipant.avatarUrl"
                      :src="voiceRooms.selectedParticipant.avatarUrl"
                      :alt="voiceRooms.selectedParticipant.name"
                      class="h-full w-full object-cover"
                    />
                    <span v-else>{{ accountInitials(voiceRooms.selectedParticipant.name) }}</span>
                  </button>
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="text-xs sm:text-sm font-bold text-foreground">
                        {{ voiceRooms.selectedParticipant.name }}
                      </span>
                      <span class="rounded-full bg-primary/10 px-2 py-0.2 text-[10px] font-semibold text-primary">
                        {{ roleDisplayLabel(voiceRooms.selectedParticipant.role) }}
                      </span>
                    </div>
                    <p class="mt-0.5 truncate text-[11px] text-muted-foreground">
                      Sesli oda katılımcısı
                    </p>
                  </div>
                </div>

                <!-- Role-Authorized Actions -->
                <div class="flex flex-wrap items-center gap-1.5">
                  <!-- Invite Listener to Speak (Host or Moderator) -->
                  <button
                    v-if="voiceRooms.selectedParticipant.role === 'listener' && voiceRooms.canManageRoomSpeakers && voiceRooms.activeRoom.mode === 'speaker'"
                    type="button"
                    data-action-invite-speaker
                    class="inline-flex h-8 items-center gap-1.5 rounded-lg bg-violet-600 px-3 text-xs font-medium text-white shadow-2xs hover:opacity-90"
                    @click="handleInviteToSpeak(voiceRooms.selectedParticipant.user_id)"
                  >
                    <Mic class="h-3.5 w-3.5" />
                    <span>Konuşmacı Olarak Davet Et</span>
                  </button>

                  <!-- Move Speaker back to Listener -->
                  <button
                    v-if="
                      (voiceRooms.selectedParticipant.role === 'speaker' || voiceRooms.selectedParticipant.role === 'moderator') &&
                      canDemoteSelected
                    "
                    type="button"
                    data-action-demote-listener
                    class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-3 text-xs font-medium text-foreground hover:bg-muted"
                    @click="handleMoveToListener(voiceRooms.selectedParticipant.user_id)"
                  >
                    <Headphones class="h-3.5 w-3.5" />
                    <span>{{ voiceRooms.selectedParticipant.user_id === voiceRooms.currentUserId ? 'Dinleyiciye Geç' : 'Dinleyiciye Al' }}</span>
                  </button>

                  <!-- Mute Speaker (Host or Moderator) -->
                  <button
                    v-if="
                      voiceRooms.selectedParticipant.user_id !== voiceRooms.currentUserId &&
                      !voiceRooms.selectedParticipant.isMuted &&
                      canDemoteSelected
                    "
                    type="button"
                    data-action-mute-speaker
                    class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-3 text-xs font-medium text-foreground hover:bg-muted"
                    @click="handleMuteParticipant(voiceRooms.selectedParticipant.user_id)"
                  >
                    <MicOff class="h-3.5 w-3.5 text-rose-500" />
                    <span>Sessize Al</span>
                  </button>

                  <!-- Assign / Revoke Moderator (Strictly Host Only) -->
                  <button
                    v-if="
                      voiceRooms.canManageRoomModerators &&
                      voiceRooms.selectedParticipant.role === 'speaker'
                    "
                    type="button"
                    data-action-assign-mod
                    class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 text-xs font-medium text-blue-600 dark:text-blue-300 hover:bg-blue-500/20"
                    @click="handleAssignModerator(voiceRooms.selectedParticipant.user_id)"
                  >
                    <ShieldCheck class="h-3.5 w-3.5" />
                    <span>Moderatör Yap</span>
                  </button>

                  <button
                    v-if="
                      voiceRooms.canManageRoomModerators &&
                      voiceRooms.selectedParticipant.role === 'moderator'
                    "
                    type="button"
                    data-action-revoke-mod
                    class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border/80 bg-card px-3 text-xs font-medium text-muted-foreground hover:text-foreground"
                    @click="handleRevokeModerator(voiceRooms.selectedParticipant.user_id)"
                  >
                    <span>Moderatörlüğü Kaldır</span>
                  </button>

                  <button
                    type="button"
                    class="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label="Kapat"
                    @click="voiceRooms.selectParticipant(null)"
                  >
                    <X class="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </Transition>

          <div class="border-t border-border/40" />

          <!-- =============================================================== -->
          <!-- SECTION B: DİNLEYİCİLER                                         -->
          <!-- =============================================================== -->
          <section class="space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <Headphones class="h-4.5 w-4.5 text-foreground" />
                <h3 class="text-sm font-bold text-foreground sm:text-base">Dinleyiciler</h3>
                <span class="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-2 text-xs font-semibold text-muted-foreground">
                  {{ voiceRooms.totalListenerCount }}
                </span>
              </div>

              <!-- Filter Dropdown Button (Tüm Dinleyiciler / El Kaldıranlar) -->
              <button
                type="button"
                class="inline-flex h-8 items-center gap-1.5 rounded-full border border-border/70 bg-card px-3.5 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-muted/60"
                @click="voiceRooms.listenerFilter = voiceRooms.listenerFilter === 'all' ? 'raised' : 'all'"
              >
                <span>{{ voiceRooms.listenerFilter === 'all' ? 'Tüm Dinleyiciler' : `El Kaldıranlar (${voiceRooms.handRaiseRequests.length})` }}</span>
                <ChevronDown class="h-3.5 w-3.5 text-muted-foreground" />
              </button>
            </div>

            <!-- Listeners Avatar Grid -->
            <div v-if="displayedListeners.length" class="grid grid-cols-4 gap-3.5 sm:grid-cols-8">
              <button
                v-for="listener in displayedListeners"
                :key="listener.user_id"
                type="button"
                :data-voice-listener="listener.user_id"
                class="group flex flex-col items-center text-center outline-none"
                @click="voiceRooms.selectParticipant(listener.user_id)"
              >
                <div class="relative">
                  <div
                    class="flex h-13 w-13 sm:h-14 sm:w-14 items-center justify-center rounded-full bg-muted/80 text-xs sm:text-sm font-bold text-foreground p-0.5 transition-transform duration-150 group-hover:scale-105 overflow-hidden"
                    :class="
                      listener.handRaised
                        ? 'ring-2 ring-violet-500'
                        : voiceRooms.selectedParticipantId === listener.user_id
                          ? 'ring-2 ring-primary'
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
                    class="absolute -top-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-violet-600 text-amber-300 ring-2 ring-card shadow-sm"
                    title="Konuşma isteği gönderdi"
                  >
                    <Hand class="h-3.5 w-3.5 fill-current" />
                  </span>
                </div>

                <span class="mt-1.5 max-w-[78px] truncate text-xs font-medium text-foreground group-hover:text-primary">
                  {{ listener.name }}
                  <template v-if="listener.user_id === voiceRooms.currentUserId"> (Sen)</template>
                </span>
              </button>
            </div>

            <p v-else class="py-4 text-center text-xs text-muted-foreground">
              Bu filtrede dinleyici bulunmuyor.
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

          <!-- =============================================================== -->
          <!-- PENDING SPEAKER REQUESTS COLLAPSIBLE BAR                        -->
          <!-- =============================================================== -->
          <div
            v-if="voiceRooms.handRaiseRequests.length > 0"
            data-pending-requests-bar
            class="rounded-2xl border border-amber-500/25 bg-amber-500/[0.08] transition-all"
          >
            <button
              type="button"
              class="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left"
              @click="requestsExpanded = !requestsExpanded"
            >
              <div class="flex items-center gap-2.5 text-xs">
                <Hand class="h-4 w-4 text-amber-500 fill-amber-500/30" />
                <span class="font-medium text-foreground">
                  <strong class="font-bold text-amber-700 dark:text-amber-400">{{ voiceRooms.handRaiseRequests.length }}</strong> konuşmacı isteği bekliyor
                </span>
              </div>
              <ChevronDown
                class="h-4 w-4 text-muted-foreground transition-transform duration-200"
                :class="requestsExpanded ? 'rotate-180' : ''"
              />
            </button>

            <div v-if="requestsExpanded" class="border-t border-amber-500/20 px-4 py-2.5 space-y-2">
              <div
                v-for="reqUser in voiceRooms.handRaiseRequests"
                :key="reqUser.user_id"
                class="flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div class="flex items-center gap-2">
                  <div class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-bold text-primary overflow-hidden">
                    <img v-if="reqUser.avatarUrl" :src="reqUser.avatarUrl" :alt="reqUser.name" class="h-full w-full object-cover" />
                    <span v-else>{{ accountInitials(reqUser.name) }}</span>
                  </div>
                  <span class="font-semibold text-foreground">{{ reqUser.name }}</span>
                  <span class="text-[11px] text-muted-foreground">söz almak istiyor</span>
                </div>

                <div class="flex items-center gap-1.5">
                  <template v-if="voiceRooms.canManageRoomSpeakers">
                    <button
                      type="button"
                      :data-approve-hand="reqUser.user_id"
                      class="inline-flex h-7 items-center gap-1 rounded-lg bg-violet-600 px-2.5 text-[11px] font-semibold text-white hover:opacity-90"
                      @click="handleApproveHand(reqUser.user_id)"
                    >
                      <Check class="h-3 w-3" />
                      <span>Davet Gönder</span>
                    </button>
                    <button
                      type="button"
                      :data-reject-hand="reqUser.user_id"
                      class="inline-flex h-7 items-center rounded-lg border border-border/70 bg-card px-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                      @click="handleRejectHand(reqUser.user_id)"
                    >
                      <span>Reddet</span>
                    </button>
                  </template>
                  <template v-else-if="reqUser.user_id === voiceRooms.currentUserId">
                    <button
                      type="button"
                      class="inline-flex h-7 items-center rounded-lg border border-border/70 bg-card px-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                      @click="handleToggleHand"
                    >
                      <span>Geri Çek</span>
                    </button>
                  </template>
                  <span v-else class="text-[11px] text-muted-foreground">Ev sahibi onayı bekleniyor</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- ================================================================= -->
        <!-- BOTTOM CONTROL BAR (Tandem 4-Pill Ergonomic Bar)                  -->
        <!-- ================================================================= -->
        <footer class="relative border-t border-border/40 bg-muted/20 px-5 py-3.5 sm:px-7 sm:py-4">
          <!-- Audio Volume Popover -->
          <Transition name="fade-slide">
            <div
              v-if="volumePopoverOpen"
              data-voice-volume-popover
              class="absolute bottom-full left-1/2 z-20 mb-1 w-64 -translate-x-1/2 space-y-2.5 rounded-2xl border border-border/80 bg-card p-3.5 shadow-xl sm:bottom-16 sm:mb-0"
            >
              <div class="flex items-center justify-between text-xs">
                <span class="font-semibold text-foreground">Oda Ses Seviyesi</span>
                <span class="font-mono text-muted-foreground">{{ voiceRooms.isOutputMuted ? 'Sessiz' : `${voiceRooms.outputVolume}%` }}</span>
              </div>
              <div class="flex items-center gap-2.5">
                <button
                  type="button"
                  class="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  :aria-label="voiceRooms.isOutputMuted ? 'Oda Sesini Aç' : 'Oda Sesini Kapat'"
                  @click="voiceRooms.toggleOutputMute()"
                >
                  <component :is="voiceRooms.isOutputMuted || voiceRooms.outputVolume === 0 ? VolumeX : Volume2" class="h-4 w-4" />
                </button>
                <input
                  type="range"
                  aria-label="Oda Ses Seviyesi"
                  min="0"
                  max="100"
                  :value="voiceRooms.outputVolume"
                  class="h-1.5 flex-1 accent-primary cursor-pointer"
                  @input="voiceRooms.setOutputVolume(Number(($event.target as HTMLInputElement).value))"
                />
              </div>
            </div>
          </Transition>

          <div class="grid grid-cols-2 gap-2.5 sm:gap-3" :class="voiceRooms.myRole === 'host' ? 'sm:grid-cols-5' : 'sm:grid-cols-4'">
            <!-- 1. Raise Hand (Listener) OR Step Down to Listener (Speaker) OR Requests (Host) -->
            <button
              v-if="voiceRooms.isListener"
              type="button"
              data-voice-raise-hand
              :disabled="voiceRooms.activeRoom.mode !== 'speaker'"
              class="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border px-4 text-xs sm:text-sm font-semibold transition-all active:scale-98 disabled:opacity-50"
              :class="
                voiceRooms.isMyHandRaised
                  ? 'border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
                  : 'border-violet-500/25 bg-violet-500/15 text-violet-700 dark:text-violet-300 hover:bg-violet-500/25'
              "
              @click="handleToggleHand"
            >
              <Hand class="h-4 w-4" />
              <span>{{ voiceRooms.isMyHandRaised ? 'İstek Gönderildi' : 'El Kaldır' }}</span>
            </button>

            <button
              v-else-if="voiceRooms.isSpeaker || voiceRooms.isModerator"
              type="button"
              data-voice-step-down
              class="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-border/70 bg-muted/60 px-4 text-xs sm:text-sm font-semibold text-foreground transition-all hover:bg-muted active:scale-98"
              @click="handleStepDownToListener"
            >
              <Headphones class="h-4 w-4 text-muted-foreground" />
              <span>Dinleyici Ol</span>
            </button>

            <button
              v-else
              type="button"
              class="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-violet-500/25 bg-violet-500/15 px-4 text-xs sm:text-sm font-semibold text-violet-700 dark:text-violet-300 transition-all hover:bg-violet-500/25"
              @click="requestsExpanded = !requestsExpanded"
            >
              <Hand class="h-4 w-4" />
              <span>{{ voiceRooms.handRaiseRequests.length > 0 ? `Talepler (${voiceRooms.handRaiseRequests.length})` : 'El Kaldır' }}</span>
            </button>

            <!-- 2. Microphone Toggle + Audio Output Menu Split Pill -->
            <div class="inline-flex h-11 items-center rounded-2xl border border-border/70 bg-muted/60 p-0.5">
              <button
                type="button"
                data-voice-toggle-mic
                :disabled="!voiceRooms.canUseMic || voiceRooms.micPending"
                class="inline-flex h-full flex-1 items-center justify-center gap-2 rounded-l-2xl px-3 text-xs sm:text-sm font-semibold transition-colors"
                :class="
                  !voiceRooms.canUseMic
                    ? 'text-muted-foreground/75 cursor-not-allowed'
                    : voiceRooms.isMicMuted
                      ? 'text-foreground hover:bg-muted'
                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                "
                @click="handleToggleMic"
              >
                <component
                  :is="voiceRooms.isMicMuted ? MicOff : Mic"
                  class="h-4 w-4 shrink-0"
                  :class="voiceRooms.isMicMuted ? 'text-rose-500' : 'text-emerald-600'"
                />
                <span class="truncate">{{ voiceRooms.isMicMuted ? 'Mikrofonu Aç' : 'Mikrofon Açık' }}</span>
              </button>
              <button
                type="button"
                data-voice-volume-menu
                class="inline-flex h-full w-8 items-center justify-center rounded-r-2xl border-l border-border/50 text-muted-foreground hover:bg-muted hover:text-foreground"
                title="Ses Kontrolü"
                aria-label="Ses Kontrolü"
                @click="volumePopoverOpen = !volumePopoverOpen"
              >
                <ChevronDown class="h-3.5 w-3.5" />
              </button>
            </div>

            <!-- 3. Minimize Window Pill -->
            <button
              type="button"
              data-voice-minimize-bottom
              class="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-border/70 bg-muted/60 px-4 text-xs sm:text-sm font-semibold text-foreground transition-all hover:bg-muted active:scale-98"
              @click="voiceRooms.minimizeRoom()"
            >
              <Minus class="h-4 w-4" />
              <span>Küçült</span>
            </button>

            <!-- 4. End Room Pill (host only) -->
            <button
              v-if="voiceRooms.myRole === 'host'"
              type="button"
              data-voice-end
              class="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-rose-500/35 bg-card px-3 text-xs font-semibold text-rose-600 dark:text-rose-400 transition-all hover:bg-rose-500/10 active:scale-98"
              @click="openEndRoomDialog"
            >
              <Power class="h-4 w-4" />
              <span>Odayı Kapat</span>
            </button>

            <!-- 5. Leave Room Pill -->
            <button
              type="button"
              data-voice-leave
              class="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-rose-500/25 bg-rose-500/15 px-4 text-xs sm:text-sm font-semibold text-rose-600 dark:text-rose-400 transition-all hover:bg-rose-500/25 active:scale-98"
              @click="handleLeaveRoom"
            >
              <LogOut class="h-4 w-4" />
              <span>Odadan Ayrıl</span>
            </button>
          </div>
        </footer>
      </section>
    </div>
  </Transition>

  <!-- ===================================================================== -->
  <!-- 2. OVAL FLOATING MINI PLAYER (Minimized Persistent Audio Connection)  -->
  <!-- ===================================================================== -->
  <Transition name="fade-slide">
    <aside
      v-if="voiceRooms.activeRoom && voiceRooms.isMinimized"
      data-voice-mini-player
      class="fixed bottom-5 right-5 z-50 flex max-w-[calc(100%-2.5rem)] items-center gap-3 rounded-full border border-border/80 bg-card/95 px-3.5 py-2 text-foreground shadow-2xl backdrop-blur-md"
    >
      <!-- Active Speaker Avatar with Live Pulse -->
      <button
        type="button"
        class="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary ring-2 ring-violet-500/70 transition-transform hover:scale-105 overflow-hidden"
        title="Odayı Büyüt"
        @click="voiceRooms.expandRoom()"
      >
        <img
          v-if="voiceRooms.activeSpeaker?.avatarUrl"
          :src="voiceRooms.activeSpeaker.avatarUrl"
          :alt="voiceRooms.activeSpeaker.name"
          class="h-full w-full rounded-full object-cover"
        />
        <span v-else-if="voiceRooms.activeSpeaker">{{ accountInitials(voiceRooms.activeSpeaker.name) }}</span>
        <Radio v-else class="h-4.5 w-4.5 text-primary" />
        <span class="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card bg-emerald-500" />
      </button>

      <!-- Room Name & Active Speaker Info -->
      <button
        type="button"
        class="min-w-0 max-w-[180px] text-left"
        @click="voiceRooms.expandRoom()"
      >
        <div class="flex items-center gap-1.5">
          <span class="truncate text-xs font-bold text-foreground">{{ voiceRooms.activeRoom.title }}</span>
        </div>
        <p class="truncate text-[11px] text-muted-foreground">
          <span class="text-emerald-600 dark:text-emerald-400 font-semibold">{{ voiceRooms.connection === 'connected' ? '● Canlı' : 'Yeniden bağlanıyor…' }}</span>
          · {{ voiceRooms.activeSpeaker?.name || voiceRooms.activeRoom.hostName }}
        </p>
      </button>

      <!-- Role-Appropriate Quick Control -->
      <div class="flex items-center gap-1.5 pl-1">
        <!-- If Speaker/Host/Mod: Quick Mic Toggle -->
        <button
          v-if="voiceRooms.canUseMic"
          type="button"
          class="inline-flex h-8.5 w-8.5 items-center justify-center rounded-full border transition-colors"
          :class="
            voiceRooms.isMicMuted
              ? 'border-border/70 bg-muted/70 text-rose-500 hover:bg-muted'
              : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
          "
          :disabled="voiceRooms.micPending"
          :title="voiceRooms.isMicMuted ? 'Mikrofonu Aç' : 'Mikrofonu Kapat'"
          @click="handleToggleMic"
        >
          <component :is="voiceRooms.isMicMuted ? MicOff : Mic" class="h-3.5 w-3.5" />
        </button>

        <!-- If Listener: Quick Raise Hand Toggle -->
        <button
          v-else-if="voiceRooms.isListener && voiceRooms.activeRoom.mode === 'speaker'"
          type="button"
          class="inline-flex h-8.5 w-8.5 items-center justify-center rounded-full border transition-colors"
          :class="
            voiceRooms.isMyHandRaised
              ? 'border-amber-500/40 bg-amber-500/15 text-amber-600'
              : 'border-violet-500/30 bg-violet-500/15 text-violet-600'
          "
          :title="voiceRooms.isMyHandRaised ? 'İsteği Geri Çek' : 'El Kaldır'"
          @click="handleToggleHand"
        >
          <Hand class="h-3.5 w-3.5" />
        </button>

        <!-- Expand Window Button -->
        <button
          type="button"
          data-voice-expand
          class="inline-flex h-8.5 w-8.5 items-center justify-center rounded-full bg-muted/70 text-foreground transition-colors hover:bg-muted"
          title="Pencereyi Büyüt"
          aria-label="Pencereyi Büyüt"
          @click="voiceRooms.expandRoom()"
        >
          <Maximize2 class="h-3.5 w-3.5" />
        </button>

        <!-- Leave Room Quick Button -->
        <button
          v-if="voiceRooms.myRole === 'host'"
          type="button"
          class="inline-flex h-8.5 w-8.5 items-center justify-center rounded-full border border-rose-500/25 bg-card text-rose-600 transition-colors hover:bg-rose-500/10"
          title="Odayı Herkes İçin Kapat"
          aria-label="Odayı Herkes İçin Kapat"
          @click="openEndRoomDialog"
        >
          <Power class="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          class="inline-flex h-8.5 w-8.5 items-center justify-center rounded-full bg-rose-500/15 text-rose-600 transition-colors hover:bg-rose-500/25"
          title="Odadan Ayrıl"
          aria-label="Odadan Ayrıl"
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
          <button type="button" class="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Kapat" @click="closeLifecycleDialog">
            <X class="h-4 w-4" />
          </button>
        </div>

        <div v-if="lifecycleDialog === 'leave' && voiceRooms.activeModerators.length" class="mt-5 space-y-2">
          <p class="text-xs font-semibold text-muted-foreground">Yönetimi devralacak moderatör</p>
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
              <span class="block text-xs text-muted-foreground">Moderatör</span>
            </span>
            <span class="flex h-5 w-5 items-center justify-center rounded-full border" :class="successorId === moderator.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border'">
              <Check v-if="successorId === moderator.id" class="h-3 w-3" />
            </span>
          </button>
        </div>

        <p v-if="voiceRooms.error" role="alert" class="mt-4 rounded-xl bg-destructive/10 px-3 py-2 text-xs text-destructive">{{ voiceRooms.error }}</p>

        <div class="mt-6 flex justify-end gap-2">
          <button type="button" :disabled="voiceRooms.actionPending" class="h-10 rounded-xl bg-muted px-4 text-sm font-semibold text-foreground hover:bg-muted/80 disabled:opacity-60" @click="closeLifecycleDialog">
            Vazgeç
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
import { computed, ref, watch } from 'vue'
import {
  AudioLines,
  Briefcase,
  Check,
  ChevronDown,
  Compass,
  Crown,
  Globe,
  Hand,
  Headphones,
  LogOut,
  Maximize2,
  Mic,
  MicOff,
  Minus,
  Palette,
  Power,
  Radio,
  Rocket,
  ShieldCheck,
  Triangle,
  Users,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-vue-next'
import { useVoiceRoomsStore } from '@/stores/voiceRooms'
import type { GroupCategory } from '@/stores/teams'
import { useUIStore } from '@/stores/ui'
import { accountInitials, openProfilePhotoPreview } from '@/lib/accountProfile'

const voiceRooms = useVoiceRoomsStore()
const ui = useUIStore()

const requestsExpanded = ref(false)
const volumePopoverOpen = ref(false)
const lifecycleDialog = ref<'leave' | 'end' | null>(null)
const successorId = ref('')
const roomWindow = ref<HTMLElement | null>(null)
watch(roomWindow, (element) => element?.focus({ preventScroll: true }), { flush: 'post' })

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
  if (lifecycleDialog.value === 'end') return 'Odayı herkes için kapat?'
  if (voiceRooms.totalParticipantCount <= 1) return 'Odayı sonlandırıp çık?'
  if (!voiceRooms.activeModerators.length) return 'Aktif bir moderatör gerekiyor'
  return 'Yönetimi devredip çık?'
})

const lifecycleDescription = computed(() => {
  if (lifecycleDialog.value === 'end') return 'Oturum sonlandırılacak ve odadaki tüm katılımcılar çıkarılacak.'
  if (voiceRooms.totalParticipantCount <= 1) return 'Odada başka kimse olmadığı için ayrılman bu sesli oturumu kapatacak.'
  if (!voiceRooms.activeModerators.length) return 'Odanın devam etmesi için önce bir konuşmacıyı moderatör yapmalısın. Dilersen odayı herkes için kapatabilirsin.'
  return 'Sen ayrıldıktan sonra seçtiğin moderatör oda sahibi olacak ve oturum kesintisiz devam edecek.'
})

const lifecycleConfirmLabel = computed(() => lifecycleWillEnd.value ? 'Odayı kapat' : 'Devret ve çık')

const canDemoteSelected = computed(() => {
  const target = voiceRooms.selectedParticipant
  if (!target || target.role === 'host' || target.role === 'listener') return false
  return target.id === voiceRooms.currentUserId || voiceRooms.myRole === 'host' || (voiceRooms.myRole === 'moderator' && target.role === 'speaker')
})

function roleDisplayLabel(role: typeof voiceRooms.myRole): string {
  switch (role) {
    case 'host':
      return 'Ev Sahibi'
    case 'moderator':
      return 'Moderatör'
    case 'speaker':
      return 'Konuşmacı'
    default:
      return 'Dinleyici'
  }
}

function categoryIcon(cat: GroupCategory) {
  switch (cat) {
    case 'exam':
      return Triangle
    case 'coding':
      return Zap
    case 'language':
      return Globe
    case 'academic':
      return Rocket
    case 'business':
      return Briefcase
    case 'design':
      return Palette
    default:
      return Compass
  }
}

function handleToggleHand() {
  return voiceRooms.control({ action: 'hand', raised: !voiceRooms.isMyHandRaised })
}

function closeVolumeOnOutsideClick(event: MouseEvent) {
  if (volumePopoverOpen.value && event.target instanceof Element && !event.target.closest('[data-voice-volume-popover], [data-voice-volume-menu]')) {
    volumePopoverOpen.value = false
  }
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

function handleApproveHand(id: string) { return moderate('approve', id) }
function handleRejectHand(id: string) { return moderate('reject', id) }
function handleAssignModerator(id: string) { return moderate('assign-moderator', id) }
function handleRevokeModerator(id: string) { return moderate('revoke-moderator', id) }
function handleMuteParticipant(id: string) { return moderate('mute', id) }

function handleMoveToListener(id: string) {
  return id === voiceRooms.currentUserId ? handleStepDownToListener() : moderate('demote', id)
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
  if (await voiceRooms.leaveRoom()) ui.addToast('Sesli odadan ayrıldınız.', 'info')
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
  ui.addToast(shouldEnd ? 'Sesli oda kapatıldı.' : 'Yönetim devredildi ve odadan ayrıldınız.', 'info')
}
</script>

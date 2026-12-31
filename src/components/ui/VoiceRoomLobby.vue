<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { Search, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useVoiceRoomsStore } from '@/stores/voiceRooms'
import { useAuthStore } from '@/stores/auth'
import { useProfileStore } from '@/stores/profile'
import { accountInitials, accountName } from '@/lib/accountProfile'

const { t } = useI18n()
const voiceRooms = useVoiceRoomsStore()
const auth = useAuthStore()
const profileStore = useProfileStore()
const roomDialog = ref<HTMLDialogElement | null>(null)
const titleInput = ref<HTMLInputElement | null>(null)
const searchInput = defineModel<string>('search', { default: '' })
const createRoomDialogOpen = ref(false)
const mobileVoice = ref(false)
function handleMobileBack(event: Event) {
  if (!mobileVoice.value || !createRoomDialogOpen.value || event.defaultPrevented) return
  event.preventDefault()
  closeRoomDialog()
}
const newRoomForm = reactive({ title: '', description: '' })

let refreshTimer: ReturnType<typeof setInterval> | undefined

function handleWindowFocus() {
  void voiceRooms.loadRooms()
}

function handleVisibilityChange() {
  if (typeof document !== 'undefined' && !document.hidden) {
    void voiceRooms.loadRooms()
  }
}

watch(roomDialog, (dialog) => {
  if (dialog && !dialog.open) {
    dialog.showModal()
    titleInput.value?.focus()
  }
}, { flush: 'post' })
onMounted(() => {
  mobileVoice.value = document.querySelector('[data-mobile-app]') !== null
  window.addEventListener('pomodolist:mobile-back', handleMobileBack)
  void profileStore.load()
  void voiceRooms.loadRooms()
  refreshTimer = setInterval(() => {
    if (typeof document === 'undefined' || !document.hidden) {
      void voiceRooms.loadRooms()
    }
  }, 20_000)
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', handleWindowFocus)
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange)
  }
})
onBeforeUnmount(() => {
  if (voiceRooms.busy) voiceRooms.cancelConnection()
  if (refreshTimer) clearInterval(refreshTimer)
  if (typeof window !== 'undefined') {
    window.removeEventListener('focus', handleWindowFocus)
    window.removeEventListener('pomodolist:mobile-back', handleMobileBack)
  }
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  }
})

const currentUserAvatarUrl = computed(() => {
  return profileStore.profile?.avatar_url || (auth.user as { avatarUrl?: string } | null)?.avatarUrl || ''
})

const currentUserNames = computed(() => {
  const names = new Set<string>()
  const pName = profileStore.profile?.display_name?.trim()
  const uName = accountName(auth.user as { displayName?: string; email?: string } | null).trim()
  if (pName) names.add(pName.toLocaleLowerCase('tr'))
  if (uName) names.add(uName.toLocaleLowerCase('tr'))
  return names
})

function resolveRealAvatarUrl(explicitUrl: string | undefined, personName: string, profileId?: string): string {
  if (explicitUrl && explicitUrl.trim()) return explicitUrl.trim()
  if (profileId && auth.user?.id && profileId === auth.user.id && currentUserAvatarUrl.value) {
    return currentUserAvatarUrl.value
  }
  if (!profileId) {
    const norm = (personName || '').trim().toLocaleLowerCase('tr')
    if (norm && currentUserNames.value.has(norm) && currentUserAvatarUrl.value) {
      return currentUserAvatarUrl.value
    }
  }
  return ''
}

const allLiveRooms = computed(() => {
  const current = voiceRooms.activeRoom
  const rooms = voiceRooms.ownedRooms.filter((room) => room.code !== current?.code)
  if (current) {
    const hostOnline = voiceRooms.speakersAndHost.some((person) => person.role === 'host')
    const otherSpeakers = voiceRooms.speakersAndHost
      .filter((person) => person.role !== 'host')
      .slice(0, 2)
    const rolePriority = { host: 0, moderator: 1, speaker: 2, listener: 3 } as const
    const previewParticipants = [...voiceRooms.participants]
      .sort((a, b) => rolePriority[a.role] - rolePriority[b.role])
      .slice(0, 4)
      .map((person) => ({
        name: person.name,
        avatarUrl: resolveRealAvatarUrl(person.customAvatarUrl, person.name, person.profileId),
        role: person.role,
        profileId: person.profileId,
      }))
    rooms.unshift({
      ...current,
      hostOnline,
      hostProfileId: current.hostProfileId || '',
      hostUsername: current.hostUsername || '',
      participantCount: Math.max(1, voiceRooms.participants.length),
      speakerCount: Math.max(1, voiceRooms.speakersAndHost.length),
      speakerNames: otherSpeakers.map((person) => person.name),
      speakerAvatars: otherSpeakers.map((person) => person.customAvatarUrl || ''),
      previewParticipants,
    })
  }
  return rooms
})

const voiceRoomsList = computed(() => {
  const term = searchInput.value.trim().toLocaleLowerCase()
  return allLiveRooms.value
    .filter((room) => {
      return !term || [room.title, room.description, room.hostName, room.code].some((value) => (value || '').toLocaleLowerCase().includes(term))
    })
    .map((room) => {
      const hostAvatarUrl = resolveRealAvatarUrl(room.hostAvatarUrl, room.hostName, room.hostProfileId)
      const fallbackPreview = [
        {
          name: room.hostName,
          avatarUrl: hostAvatarUrl,
          role: 'host' as const,
          profileId: room.hostProfileId,
        },
        ...room.speakerNames.map((name, idx) => ({
          name,
          avatarUrl: resolveRealAvatarUrl(room.speakerAvatars?.[idx], name),
          role: 'speaker' as const,
          profileId: '',
        })),
      ]
      const rawPreview = room.previewParticipants?.length ? room.previewParticipants : fallbackPreview
      const visiblePreviewAvatars = rawPreview.slice(0, 5).map((person) => ({
        name: person.name || t('voiceRooms.participant'),
        avatarUrl: resolveRealAvatarUrl(person.avatarUrl, person.name || '', person.profileId),
        role: person.role || 'listener',
        profileId: person.profileId || '',
      }))
      const participantCount = Math.max(1, room.participantCount)
      const speakerCount = Math.max(1, room.speakerCount)
      return {
        ...room,
        id: room.code,
        description: room.description || '',
        hostAvatarUrl,
        defaultMode: room.mode,
        participantCount,
        speakerCount,
        listenerCount: Math.max(0, participantCount - speakerCount),
        visiblePreviewAvatars,
      }
    })
})

function resetFilters() {
  searchInput.value = ''
}

function openCreateModal() {
  Object.assign(newRoomForm, { title: '', description: '' })
  voiceRooms.error = ''
  createRoomDialogOpen.value = true
}

function closeRoomDialog() {
  if (voiceRooms.busy) voiceRooms.cancelConnection()
  createRoomDialogOpen.value = false
  voiceRooms.error = ''
}

async function submitCreateVoiceRoom() {
  if (await voiceRooms.connect({ action: 'create', ...newRoomForm, mode: 'speaker' })) closeRoomDialog()
}

async function joinVoiceRoom(code: string) {
  if (await voiceRooms.connect({ action: 'join', code })) closeRoomDialog()
}
</script>

<template>
<div class="space-y-5" :class="{ 'voice-mobile-lobby': mobileVoice }">
  <!-- Header -->
  <header data-voice-lobby-header class="flex flex-wrap items-center justify-between gap-3 border-b border-border/45 pb-4">
    <div v-if="!mobileVoice" class="flex items-center gap-3">
      <div>
        <h1 class="text-lg font-bold tracking-tight text-foreground sm:text-xl">{{ t('voiceRooms.title') }}</h1>
      </div>
    </div>

    <div data-voice-lobby-actions class="flex flex-wrap items-center gap-2.5">
      <div class="flex h-10 w-56 sm:w-72 items-center gap-2 rounded-xl border border-border/60 bg-card/85 px-3 transition-all focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/15">
        <Search class="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          v-model="searchInput"
          type="search"
          class="min-w-0 flex-1 bg-transparent text-xs sm:text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
          :placeholder="t('voiceRooms.searchPlaceholder')"
          :aria-label="t('voiceRooms.searchPlaceholder')"
        />
        <button
          v-if="searchInput"
          type="button"
          :aria-label="t('voiceRooms.clearSearch')"
          class="rounded-lg p-1 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          @click="searchInput = ''"
        >
          <X class="h-3.5 w-3.5" />
        </button>
      </div>

      <button
        type="button"
        data-create-voice-room
        :disabled="voiceRooms.busy"
        class="inline-flex h-10 items-center justify-center rounded-xl bg-primary px-4 text-xs sm:text-sm font-semibold text-primary-foreground shadow-2xs transition-all hover:opacity-90 active:scale-98"
        @click="openCreateModal"
      >
        <span>{{ t('voiceRooms.startRoom') }}</span>
      </button>
    </div>
  </header>

  <div v-if="voiceRooms.busy && !createRoomDialogOpen" class="flex items-center justify-between rounded-xl border border-border/70 bg-card px-4 py-3 text-xs" role="status">
    <span>{{ t('voiceRooms.connecting') }}</span>
    <button type="button" class="rounded-lg bg-muted px-3 py-1.5 font-medium" data-cancel-voice-join @click="voiceRooms.cancelConnection()">{{ t('voiceRooms.cancel') }}</button>
  </div>

  <!-- Responsive Rooms Grid -->
  <section class="space-y-4">
    <div v-if="voiceRoomsList.length" class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      <article
        v-for="room in voiceRoomsList"
        :key="room.id"
        :data-discover-group-id="room.id"
        class="group relative flex min-h-[148px] flex-col rounded-[18px] border bg-card p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-sm"
        :class="[voiceRooms.activeRoom?.code === room.id ? 'border-primary/50 ring-1 ring-primary/20' : 'border-border/65', { 'cursor-pointer': !mobileVoice }]"
        :aria-disabled="voiceRooms.busy"
        :tabindex="mobileVoice ? undefined : 0"
        :role="mobileVoice ? undefined : 'button'"
        @click="!mobileVoice && !voiceRooms.busy && joinVoiceRoom(room.id)"
        @keydown.enter="!mobileVoice && !voiceRooms.busy && ($event.preventDefault(), joinVoiceRoom(room.id))"
        @keydown.space="!mobileVoice && !voiceRooms.busy && ($event.preventDefault(), joinVoiceRoom(room.id))"
      >
        <div v-if="mobileVoice" class="voice-mobile-room-meta"><span>{{ room.mode === 'listen' ? t('voiceRooms.listenRoom') : t('voiceRooms.conversationRoom') }}</span><span>{{ t('voiceRooms.peopleCount', room.participantCount) }}</span></div>
        <div class="min-w-0">
          <h3 class="truncate text-[15px] font-semibold tracking-tight text-foreground transition-colors group-hover:text-primary">
            {{ room.title }}
          </h3>
          <p v-if="room.description" class="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
            {{ room.description }}
          </p>
        </div>

        <div class="mt-auto flex items-end justify-between gap-3 pt-5">
          <div class="flex min-w-0 items-center -space-x-2">
            <div
              v-for="(person, idx) in room.visiblePreviewAvatars"
              :key="`${room.id}-preview-${idx}-${person.name}`"
              class="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-[10px] font-semibold text-foreground ring-2 ring-card"
              :title="person.name"
            >
              <img
                v-if="person.avatarUrl"
                :src="person.avatarUrl"
                :alt="person.name"
                class="h-full w-full object-cover"
              />
              <span v-else>{{ accountInitials(person.name) }}</span>
            </div>
          </div>

          <span class="shrink-0 whitespace-nowrap text-[11px] text-muted-foreground tabular-nums">
            {{ t('voiceRooms.roomCounts', { speakers: room.speakerCount, listeners: room.listenerCount }) }}
          </span>
        </div>
        <button v-if="mobileVoice" type="button" data-mobile-voice-join :disabled="voiceRooms.busy" class="voice-mobile-room-join" @click.stop="joinVoiceRoom(room.id)">
          {{ voiceRooms.activeRoom?.code === room.id ? t('voiceRooms.returnRoom') : t('voiceRooms.joinListener') }}
        </button>
      </article>
    </div>

    <div
      v-else
      class="space-y-3 rounded-2xl border border-dashed border-border/60 bg-card/40 px-4 py-12 text-center"
    >
      <div class="space-y-1">
        <p class="text-sm font-medium text-foreground">
          {{ searchInput ? t('voiceRooms.noMatches') : t('voiceRooms.empty') }}
        </p>
        <p class="text-xs text-muted-foreground">
          {{ searchInput ? t('voiceRooms.clearHint') : t('voiceRooms.emptyHint') }}
        </p>
      </div>
      <button
        v-if="searchInput"
        type="button"
        class="inline-flex h-9 items-center rounded-xl border border-border/60 bg-card px-4 text-xs font-medium text-foreground hover:border-primary/40 hover:text-primary"
        @click="resetFilters"
      >
        {{ t('voiceRooms.clearSearch') }}
      </button>
    </div>
  </section>

  <p v-if="voiceRooms.error && !createRoomDialogOpen && !voiceRooms.activeRoom" role="alert" class="text-xs text-destructive">{{ voiceRooms.error }}</p>

  <!-- Create Voice Room Dialog Modal -->
  <dialog
    v-if="createRoomDialogOpen"
    ref="roomDialog"
    aria-labelledby="voice-lobby-dialog-title"
    @cancel.prevent="closeRoomDialog"
    class="fixed inset-0 m-auto z-50 w-[calc(100%-2rem)] max-w-md rounded-2xl border border-border/70 bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/40"
  >
    <header class="flex items-center justify-between border-b border-border/40 px-5 py-4">
      <div class="flex items-center gap-2">
        <h2 id="voice-lobby-dialog-title" class="text-sm font-semibold">{{ t('voiceRooms.startRoom') }}</h2>
      </div>
      <button
        type="button"
        :aria-label="t('voiceRooms.closeWindow')"
        class="rounded-lg p-1 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
        @click="closeRoomDialog"
      >
        <X class="h-4 w-4" />
      </button>
    </header>

    <form class="space-y-4 p-5" @submit.prevent="submitCreateVoiceRoom">
      <label class="block space-y-1.5 text-xs">
        <span class="font-medium text-foreground">{{ t('voiceRooms.roomTitle') }}</span>
        <input
          ref="titleInput"
          v-model="newRoomForm.title"
          type="text"
          required
          maxlength="80"
          :placeholder="t('voiceRooms.titlePlaceholder')"
          class="h-10 w-full rounded-xl border border-border/60 bg-background/70 px-3.5 text-sm outline-none transition-colors focus:border-primary/50 focus:ring-2 focus:ring-primary/15"
        />
      </label>

      <label class="block space-y-1.5 text-xs">
        <span class="font-medium text-muted-foreground">{{ t('voiceRooms.description') }} <span class="font-normal opacity-75">{{ t('voiceRooms.optional') }}</span></span>
        <input
          v-model="newRoomForm.description"
          type="text"
          maxlength="200"
          :placeholder="t('voiceRooms.descriptionPlaceholder')"
          class="h-9 w-full rounded-xl border border-border/60 bg-background/60 px-3 text-xs outline-none focus:border-primary/50"
        />
      </label>

      <p v-if="voiceRooms.error" role="alert" class="text-xs text-destructive">{{ voiceRooms.error }}</p>
      <div class="flex justify-end gap-2 pt-2">
        <button
          type="button"
          class="rounded-xl px-4 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/60"
          @click="closeRoomDialog"
        >
          {{ voiceRooms.busy ? t('voiceRooms.cancelConnection') : t('voiceRooms.dismiss') }}
        </button>
        <button
          type="submit"
          class="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          :disabled="voiceRooms.busy || !newRoomForm.title.trim()"
        >
          {{ voiceRooms.busy ? t('voiceRooms.joining') : t('voiceRooms.startRoom') }}
        </button>
      </div>
    </form>
  </dialog>
</div>
</template>

<style scoped>
.voice-mobile-lobby { padding: 0 4px 12px; }
.voice-mobile-lobby [data-voice-lobby-header] { display: block; border-bottom: 0; padding-bottom: 0; }
.voice-mobile-lobby [data-voice-lobby-actions] { margin-top: 0; display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 8px; }
.voice-mobile-lobby [data-voice-lobby-actions] > div { width: auto; min-width: 0; min-height: 48px; }
.voice-mobile-lobby [data-voice-lobby-actions] > button { min-height: 48px; }
.voice-mobile-lobby [data-discover-group-id] { border-radius: 20px; padding: 16px; transform: none; }
.voice-mobile-lobby [data-discover-group-id] h3 { white-space: normal; overflow-wrap: anywhere; margin-top: 6px; font-size: 17px; }
.voice-mobile-lobby [data-discover-group-id] p { font-size: 13px; line-height: 1.5; }
.voice-mobile-room-meta { display:flex; justify-content:space-between; gap:8px; color:hsl(var(--muted-foreground)); font-size:12px; font-weight:600; }
.voice-mobile-room-join { margin-top:14px; min-height:48px; width:100%; border-radius:12px; background:hsl(var(--primary)/.10); color:hsl(var(--primary)); font-size:14px; font-weight:650; }
.voice-mobile-room-join:disabled { opacity:.5; }
.voice-mobile-lobby button:focus-visible { outline:2px solid hsl(var(--primary)); outline-offset:2px; }
.voice-mobile-lobby dialog { inset:auto 0 0; width:100%; max-width:640px; max-height:90dvh; margin:0 auto; border-radius:24px 24px 0 0; padding-bottom:env(safe-area-inset-bottom,0px); overflow-y:auto; }
.voice-mobile-lobby dialog :is(button,input) { min-height:48px; }
</style>

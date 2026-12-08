<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { AudioLines, Mic, Radio, Search, Users, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useVoiceRoomsStore } from '@/stores/voiceRooms'
import { useAuthStore } from '@/stores/auth'
import { useProfileStore } from '@/stores/profile'
import type { GroupCategory } from '@/stores/teams'
import { accountInitials, accountName, openProfilePhotoPreview } from '@/lib/accountProfile'
import { openPublicProfile } from '@/lib/publicProfile'
import { getCategoryConfig } from '@/lib/voiceRoomPresentation'

const { t } = useI18n()
const voiceRooms = useVoiceRoomsStore()
const auth = useAuthStore()
const profileStore = useProfileStore()
const roomDialog = ref<HTMLDialogElement | null>(null)
const titleInput = ref<HTMLInputElement | null>(null)
const searchInput = defineModel<string>('search', { default: '' })
const selectedCategory = ref<'all' | GroupCategory>('all')
const createRoomDialogOpen = ref(false)
const groupCategories: GroupCategory[] = ['general', 'exam', 'coding', 'language', 'academic', 'business', 'design']
const newRoomForm = reactive({ title: '', category: 'general' as GroupCategory, description: '' })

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
  if (refreshTimer) clearInterval(refreshTimer)
  if (typeof window !== 'undefined') {
    window.removeEventListener('focus', handleWindowFocus)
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

const categoryCounts = computed(() => {
  const counts: Record<string, number> = { all: allLiveRooms.value.length }
  for (const room of allLiveRooms.value) {
    counts[room.category] = (counts[room.category] || 0) + 1
  }
  return counts
})

const totalParticipantsAcrossRooms = computed(() => {
  return allLiveRooms.value.reduce((sum, room) => sum + (room.participantCount || 0), 0)
})

const voiceRoomsList = computed(() => {
  const current = voiceRooms.activeRoom
  const term = searchInput.value.trim().toLocaleLowerCase()
  return allLiveRooms.value
    .filter((room) => {
      if (selectedCategory.value !== 'all' && room.category !== selectedCategory.value) return false
      const category = getCategoryConfig(room.category)
      return !term || [room.title, room.description, room.hostName, category.label, room.code].some((value) => (value || '').toLocaleLowerCase().includes(term))
    })
    .map((room) => {
      const category = getCategoryConfig(room.category)
      const mediaConfirmed = room.code !== current?.code || voiceRooms.connection === 'connected'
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
      const visiblePreviewAvatars = rawPreview.slice(0, 3).map((person) => ({
        name: person.name || 'Katılımcı',
        avatarUrl: resolveRealAvatarUrl(person.avatarUrl, person.name || '', person.profileId),
        role: person.role || 'listener',
        profileId: person.profileId || '',
      }))
      const participantCount = Math.max(1, room.participantCount)
      const speakerCount = Math.max(1, room.speakerCount)
      const overflowCount = Math.max(0, participantCount - visiblePreviewAvatars.length)
      return {
        ...room,
        id: room.code,
        description: room.description || 'Canlı sesli sohbet ve birlikte odaklanma odası.',
        isLive: participantCount > 0 && mediaConfirmed,
        categoryLabel: category.label,
        categoryBadgeClass: category.badgeClass,
        avatarClass: category.avatarClass,
        iconComponent: category.icon,
        hostAvatarUrl,
        defaultMode: room.mode,
        participantCount,
        speakerCount,
        listenerCount: Math.max(0, participantCount - speakerCount),
        visiblePreviewAvatars,
        overflowCount,
      }
    })
})

function resetFilters() {
  searchInput.value = ''
  selectedCategory.value = 'all'
}

function openCreateModal() {
  Object.assign(newRoomForm, { title: '', category: 'general', description: '' })
  voiceRooms.error = ''
  createRoomDialogOpen.value = true
}

function closeRoomDialog() {
  if (voiceRooms.busy) return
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
<div class="space-y-5">
  <!-- Header -->
  <header class="flex flex-wrap items-center justify-between gap-3 border-b border-border/45 pb-4">
    <div class="flex items-center gap-3">
      <div class="flex h-10 w-10 items-center justify-center rounded-xl border border-primary/15 bg-primary/10 text-primary">
        <Radio class="h-5 w-5" />
      </div>
      <div>
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-lg font-bold tracking-tight text-foreground sm:text-xl">{{ t('community.title') }}</h1>
          <span
            v-if="allLiveRooms.length > 0"
            class="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
          >
            <span class="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse motion-reduce:animate-none" />
            <span class="tabular-nums">{{ allLiveRooms.length }} Canlı Oda</span>
          </span>
          <span
            v-if="totalParticipantsAcrossRooms > 0"
            class="hidden sm:inline-flex items-center gap-1 rounded-full border border-border/60 bg-muted/40 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums"
          >
            <Users class="h-3 w-3" />
            {{ totalParticipantsAcrossRooms }} çevrimiçi
          </span>
        </div>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2.5">
      <div class="flex h-10 w-56 sm:w-72 items-center gap-2 rounded-xl border border-border/60 bg-card/85 px-3 transition-all focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/15">
        <Search class="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          v-model="searchInput"
          type="search"
          class="min-w-0 flex-1 bg-transparent text-xs sm:text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
          placeholder="Oda, konu veya ev sahibi ara..."
          :aria-label="t('community.searchPlaceholder')"
        />
        <button
          v-if="searchInput"
          type="button"
          class="rounded-lg p-1 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          @click="searchInput = ''"
        >
          <X class="h-3.5 w-3.5" />
        </button>
      </div>

      <button
        type="button"
        data-create-community-group
        class="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-xs sm:text-sm font-semibold text-primary-foreground shadow-2xs transition-all hover:opacity-90 active:scale-98"
        @click="openCreateModal"
      >
        <Radio class="h-4 w-4" />
        <span>{{ t('community.startRoom') || 'Oda Başlat' }}</span>
      </button>
    </div>
  </header>

  <!-- Category Filter Strip -->
  <nav aria-label="Oda kategorileri" class="flex items-center gap-1.5 overflow-x-auto pb-1">
    <button
      type="button"
      class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors"
      :class="selectedCategory === 'all'
        ? 'border-primary/40 bg-primary text-primary-foreground shadow-2xs'
        : 'border-border/60 bg-card/70 text-muted-foreground hover:border-border hover:bg-muted/50 hover:text-foreground'"
      @click="selectedCategory = 'all'"
    >
      <span>Tümü</span>
      <span
        v-if="categoryCounts.all > 0"
        class="rounded-full px-1.5 py-0.2 text-[10px] tabular-nums"
        :class="selectedCategory === 'all' ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-muted text-muted-foreground'"
      >
        {{ categoryCounts.all }}
      </span>
    </button>

    <button
      v-for="cat in groupCategories"
      :key="cat"
      type="button"
      class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors"
      :class="selectedCategory === cat
        ? 'border-primary/40 bg-primary text-primary-foreground shadow-2xs'
        : 'border-border/60 bg-card/70 text-muted-foreground hover:border-border hover:bg-muted/50 hover:text-foreground'"
      @click="selectedCategory = cat"
    >
      <span>{{ t(`community.categories.${cat}`) }}</span>
      <span
        v-if="categoryCounts[cat] > 0"
        class="rounded-full px-1.5 py-0.2 text-[10px] tabular-nums"
        :class="selectedCategory === cat ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-muted text-muted-foreground'"
      >
        {{ categoryCounts[cat] }}
      </span>
    </button>
  </nav>

  <!-- Responsive Rooms Grid -->
  <section class="space-y-4">
    <div v-if="voiceRoomsList.length" class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      <article
        v-for="room in voiceRoomsList"
        :key="room.id"
        :data-discover-group-id="room.id"
        class="group relative flex cursor-pointer flex-col rounded-2xl border bg-card p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-md"
        :class="voiceRooms.activeRoom?.code === room.id ? 'border-primary/50 ring-1 ring-primary/20' : 'border-border/65'"
        @click="joinVoiceRoom(room.id)"
      >
        <!-- 1. Top Status & Category Badges -->
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span
              class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
              :class="room.isLive
                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-border/60 bg-muted/60 text-muted-foreground'"
            >
              <span
                class="h-1.5 w-1.5 rounded-full"
                :class="room.isLive ? 'bg-emerald-500 animate-pulse motion-reduce:animate-none' : 'bg-muted-foreground/60'"
              />
              <AudioLines v-if="room.isLive" class="h-3 w-3" />
              <span>{{ room.isLive ? 'Canlı' : 'Hazırlanıyor' }}</span>
            </span>
          </div>

          <span
            class="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
            :class="room.categoryBadgeClass"
          >
            <component :is="room.iconComponent" class="h-3 w-3" />
            <span>{{ room.categoryLabel }}</span>
          </span>
        </div>

        <!-- 2. Title & Description -->
        <div class="mt-3.5 min-w-0">
          <h3 class="truncate text-[15px] font-semibold tracking-tight text-foreground transition-colors group-hover:text-primary">
            {{ room.title }}
          </h3>
          <p class="mt-1.5 line-clamp-2 min-h-[2.25rem] text-xs leading-relaxed text-muted-foreground">
            {{ room.description }}
          </p>
        </div>

        <!-- 3. Participant Avatar Stack & Speaker/People Metrics Strip -->
        <div class="mt-4 flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground">
          <div class="flex items-center -space-x-2">
            <div
              v-for="(person, idx) in room.visiblePreviewAvatars"
              :key="`${room.id}-preview-${idx}-${person.name}`"
              class="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-[10px] font-semibold text-foreground ring-2 ring-card"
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

            <span
              v-if="room.overflowCount > 0"
              class="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-muted/90 px-2 text-[11px] font-semibold text-foreground/80 ring-2 ring-card tabular-nums"
            >
              +{{ room.overflowCount }}
            </span>
          </div>

          <span class="h-3.5 w-px shrink-0 bg-border/75" aria-hidden="true" />

          <span class="inline-flex items-center gap-1.5 font-medium text-foreground/85 tabular-nums">
            <Users class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span>{{ room.participantCount }} kişi</span>
          </span>

          <span class="h-3.5 w-px shrink-0 bg-border/75" aria-hidden="true" />

          <span class="inline-flex items-center gap-1.5 font-medium text-foreground/85 tabular-nums">
            <Mic class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span>{{ room.speakerCount }} konuşmacı</span>
          </span>
        </div>

        <!-- 4. Footer: Host Identity & Primary Action -->
        <div class="mt-4 flex items-center justify-between gap-3 border-t border-border/45 pt-3.5" @click.stop>
          <div class="flex min-w-0 items-center gap-2.5">
            <div
              class="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-[11px] font-bold text-primary ring-1 ring-border/70"
              :class="room.hostAvatarUrl ? 'cursor-zoom-in' : ''"
              @click.stop="room.hostAvatarUrl && openProfilePhotoPreview({ url: room.hostAvatarUrl, name: room.hostName, subtitle: t('community.hostBadge') || 'Ev Sahibi' })"
            >
              <img v-if="room.hostAvatarUrl" :src="room.hostAvatarUrl" :alt="room.hostName" class="h-full w-full object-cover" />
              <span v-else>{{ accountInitials(room.hostName) }}</span>
            </div>
            <div class="min-w-0">
              <button
                v-if="room.hostProfileId"
                type="button"
                class="block max-w-full truncate text-left text-xs font-semibold text-foreground transition-colors hover:text-primary"
                @click.stop="openPublicProfile(room.hostProfileId)"
              >
                {{ room.hostName }}
              </button>
              <span v-else class="block truncate text-xs font-semibold text-foreground">{{ room.hostName }}</span>
              <span class="block text-[10px] text-muted-foreground">{{ t('community.hostBadge') || 'Ev Sahibi' }}</span>
            </div>
          </div>

          <div class="shrink-0">
            <button
              v-if="voiceRooms.activeRoom?.code === room.id"
              type="button"
              :data-join-group="room.id"
              class="inline-flex h-8 items-center justify-center rounded-lg border border-emerald-500/25 bg-emerald-500/12 px-3 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-300"
              @click.stop="voiceRooms.expandRoom()"
            >
              <span>Odayı Aç</span>
            </button>
            <button
              v-else
              type="button"
              :data-join-group="room.id"
              class="inline-flex h-8 items-center justify-center rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
              @click.stop="joinVoiceRoom(room.id)"
            >
              <span>Katıl</span>
            </button>
          </div>
        </div>
      </article>
    </div>

    <div
      v-else
      class="space-y-3 rounded-2xl border border-dashed border-border/60 bg-card/40 px-4 py-12 text-center"
    >
      <div class="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-muted/70 text-muted-foreground">
        <Radio class="h-5 w-5" />
      </div>
      <div class="space-y-1">
        <p class="text-sm font-medium text-foreground">
          {{ searchInput || selectedCategory !== 'all' ? 'Kriterlere uygun canlı oda bulunamadı' : 'Henüz aktif sesli oda yok' }}
        </p>
        <p class="text-xs text-muted-foreground">
          {{ searchInput || selectedCategory !== 'all' ? 'Aramanı veya kategori filtreni temizleyerek diğer odaları görebilirsin.' : 'İlk odayı başlatarak toplulukla canlı sohbete veya ortak yayına başlayabilirsin.' }}
        </p>
      </div>
      <button
        v-if="searchInput || selectedCategory !== 'all'"
        type="button"
        class="inline-flex h-9 items-center rounded-xl border border-border/60 bg-card px-4 text-xs font-medium text-foreground hover:border-primary/40 hover:text-primary"
        @click="resetFilters"
      >
        Filtreleri Temizle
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
        <Radio class="h-4 w-4 text-primary" />
        <h2 id="voice-lobby-dialog-title" class="text-sm font-semibold">{{ t('community.startRoom') || 'Yeni Sesli Oda Başlat' }}</h2>
      </div>
      <button
        type="button"
        aria-label="Pencereyi kapat"
        class="rounded-lg p-1 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
        @click="closeRoomDialog"
      >
        <X class="h-4 w-4" />
      </button>
    </header>

    <form class="space-y-4 p-5" @submit.prevent="submitCreateVoiceRoom">
      <label class="block space-y-1.5 text-xs">
        <span class="font-medium text-foreground">Oda Başlığı</span>
        <input
          ref="titleInput"
          v-model="newRoomForm.title"
          type="text"
          required
          maxlength="80"
          placeholder="Örn. IELTS Speaking Practice, Full-Stack TypeScript..."
          class="h-10 w-full rounded-xl border border-border/60 bg-background/70 px-3.5 text-sm outline-none transition-colors focus:border-primary/50 focus:ring-2 focus:ring-primary/15"
        />
      </label>

      <div class="space-y-1.5 text-xs">
        <span class="block font-medium text-muted-foreground">Kategori</span>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="cat in groupCategories"
            :key="cat"
            type="button"
            class="inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] font-medium transition-colors"
            :class="newRoomForm.category === cat
              ? 'border-primary/40 bg-primary text-primary-foreground'
              : 'border-border/60 bg-muted/30 text-muted-foreground hover:bg-muted/60 hover:text-foreground'"
            @click="newRoomForm.category = cat"
          >
            {{ t(`community.categories.${cat}`) }}
          </button>
        </div>
      </div>

      <label class="block space-y-1.5 text-xs">
        <span class="font-medium text-muted-foreground">Kısa Konu / Açıklama <span class="font-normal opacity-75">(isteğe bağlı)</span></span>
        <input
          v-model="newRoomForm.description"
          type="text"
          maxlength="200"
          placeholder="İsteğe bağlı — odanın konusunu kısaca yaz..."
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
          Vazgeç
        </button>
        <button
          type="submit"
          class="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          :disabled="voiceRooms.busy || !newRoomForm.title.trim()"
        >
          {{ voiceRooms.busy ? 'Bağlanıyor…' : 'Odayı Başlat' }}
        </button>
      </div>
    </form>
  </dialog>
</div>
</template>

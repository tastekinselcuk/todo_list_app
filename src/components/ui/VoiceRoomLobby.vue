<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { Headphones, Mic, Play, Radio, Search, Users, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import { useVoiceRoomsStore } from '@/stores/voiceRooms'
import { useAuthStore } from '@/stores/auth'
import { useProfileStore } from '@/stores/profile'
import type { GroupCategory } from '@/stores/teams'
import { accountInitials, accountName, openProfilePhotoPreview } from '@/lib/accountProfile'
import { getCategoryConfig } from '@/lib/voiceRoomPresentation'

const { t } = useI18n()
const voiceRooms = useVoiceRoomsStore()
const auth = useAuthStore()
const profileStore = useProfileStore()
const roomDialog = ref<HTMLDialogElement | null>(null)
const searchInput = defineModel<string>('search', { default: '' })
const createRoomDialogOpen = ref(false)
const groupCategories: GroupCategory[] = ['general', 'exam', 'coding', 'language', 'academic', 'business', 'design']
const categorySelectOptions = computed(() => groupCategories.map((value) => ({ value, label: t(`community.categories.${value}`) })))
const newRoomForm = reactive({ title: '', category: 'general' as GroupCategory, description: '', mode: 'speaker' as 'speaker' | 'listen' })

let refreshTimer: ReturnType<typeof setInterval> | undefined

function handleWindowFocus() {
  void voiceRooms.loadRooms()
}

watch(roomDialog, (dialog) => { if (dialog && !dialog.open) dialog.showModal() }, { flush: 'post' })
onMounted(() => {
  void profileStore.load()
  void voiceRooms.loadRooms()
  refreshTimer = setInterval(() => {
    void voiceRooms.loadRooms()
  }, 8000)
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', handleWindowFocus)
  }
})
onBeforeUnmount(() => {
  if (refreshTimer) clearInterval(refreshTimer)
  if (typeof window !== 'undefined') {
    window.removeEventListener('focus', handleWindowFocus)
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

function resolveRealAvatarUrl(explicitUrl: string | undefined, personName: string): string {
  if (explicitUrl && explicitUrl.trim()) return explicitUrl.trim()
  const norm = (personName || '').trim().toLocaleLowerCase('tr')
  if (norm && currentUserNames.value.has(norm) && currentUserAvatarUrl.value) {
    return currentUserAvatarUrl.value
  }
  return ''
}

const voiceRoomsList = computed(() => {
  const current = voiceRooms.activeRoom
  const rooms = voiceRooms.ownedRooms.filter((room) => room.code !== current?.code)
  if (current) {
    const hostOnline = voiceRooms.speakersAndHost.some((person) => person.role === 'host')
    const otherSpeakers = voiceRooms.speakersAndHost
      .filter((person) => person.role !== 'host')
      .slice(0, 2)
    rooms.unshift({
      ...current,
      hostOnline,
      participantCount: Math.max(1, voiceRooms.participants.length),
      speakerCount: Math.max(1, voiceRooms.speakersAndHost.length),
      speakerNames: otherSpeakers.map((person) => person.name),
      speakerAvatars: otherSpeakers.map((person) => person.customAvatarUrl || ''),
    })
  }
  const term = searchInput.value.trim().toLocaleLowerCase()
  return rooms
    .filter((room) => {
      const category = getCategoryConfig(room.category)
      return !term || [room.title, room.description, room.hostName, category.label, room.code].some((value) => (value || '').toLocaleLowerCase().includes(term))
    })
    .map((room) => {
      const category = getCategoryConfig(room.category)
      const mediaConfirmed = room.code !== current?.code || voiceRooms.connection === 'connected'
      return {
        ...room,
        id: room.code,
        description: room.description || 'Canlı sesli çalışma ve odak odası.',
        isLive: room.participantCount > 0 && mediaConfirmed,
        categoryLabel: category.label,
        categoryBadgeClass: category.badgeClass,
        avatarClass: category.avatarClass,
        iconComponent: category.icon,
        hostAvatarUrl: resolveRealAvatarUrl(room.hostAvatarUrl, room.hostName),
        defaultMode: room.mode,
        listenerCount: Math.max(0, room.participantCount - room.speakerCount),
        speakers: room.speakerNames.map((name, idx) => ({
          name,
          avatarUrl: resolveRealAvatarUrl(room.speakerAvatars?.[idx], name),
        })),
      }
    })
})

function openCreateModal() {
  Object.assign(newRoomForm, { title: '', category: 'general', description: '', mode: 'speaker' })
  voiceRooms.error = ''
  createRoomDialogOpen.value = true
}

function closeRoomDialog() {
  if (voiceRooms.busy) return
  createRoomDialogOpen.value = false
  voiceRooms.error = ''
}

async function submitCreateVoiceRoom() {
  if (await voiceRooms.connect({ action: 'create', ...newRoomForm })) closeRoomDialog()
}

async function joinVoiceRoom(code: string) {
  if (await voiceRooms.connect({ action: 'join', code })) closeRoomDialog()
}
</script>

<template>
<div class="space-y-4">
  <!-- Clean Minimalist Sesli Odalar Header -->
  <header class="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 pb-4">
    <div class="flex items-center gap-3">
      <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Radio class="h-5 w-5" />
      </div>
      <div>
        <div class="flex items-center gap-2.5">
          <h1 class="text-lg font-bold tracking-tight text-foreground sm:text-xl">{{ t('community.title') }}</h1>
          <span
            v-if="voiceRoomsList.length > 0"
            class="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
          >
            <span class="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse motion-reduce:animate-none" />
            {{ voiceRoomsList.filter(r => r.isLive).length }} Canlı Oda
          </span>
        </div>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-3">
      <!-- Quick Search: Ergonomic height, balanced typography -->
      <div class="flex h-10 w-56 sm:w-72 items-center gap-2.5 rounded-xl border border-border/60 bg-card/80 px-3.5 transition-all focus-within:border-primary/50 focus-within:ring-1 focus-within:ring-primary/20">
        <Search class="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          v-model="searchInput"
          type="search"
          class="min-w-0 flex-1 bg-transparent text-xs sm:text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
          placeholder="Oda veya konu ara..."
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

      <!-- Start Voice Room Button: High quality balanced proportion -->
      <button
        type="button"
        data-create-community-group
        class="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 sm:px-4.5 text-xs sm:text-sm font-semibold text-primary-foreground shadow-2xs transition-all hover:opacity-90 active:scale-98"
        @click="openCreateModal"
      >
        <Radio class="h-4 w-4" />
        <span>{{ t('community.startRoom') || 'Oda Başlat' }}</span>
      </button>
    </div>
  </header>

  <!-- 2-Column Spacious Voice Rooms Grid -->
  <section class="space-y-4 pt-1">
    <div v-if="voiceRoomsList.length" class="grid grid-cols-1 md:grid-cols-2 gap-4.5 sm:gap-5">
      <article
        v-for="room in voiceRoomsList"
        :key="room.id"
        :data-discover-group-id="room.id"
        class="group relative flex flex-col justify-between rounded-2xl border bg-card/80 p-5 transition-all hover:border-primary/40 hover:bg-card hover:shadow-xs cursor-pointer"
        :class="voiceRooms.activeRoom?.code === room.id ? 'border-primary/60 ring-1 ring-primary/25' : 'border-border/60'"
        @click="joinVoiceRoom(room.id)"
      >
        <!-- Top Section: Squircle Avatar, Category Badge, Title, Description -->
        <div class="space-y-3.5">
          <div class="flex items-start gap-3.5">
            <!-- Squircle Avatar -->
            <div
              class="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl shadow-2xs transition-transform group-hover:scale-102"
              :class="room.avatarClass"
            >
              <component :is="room.iconComponent" class="h-6 w-6 stroke-[2.2]" />
            </div>

            <div class="min-w-0 flex-1 space-y-1">
              <!-- Category Badge & Live Pulse -->
              <div class="flex items-center justify-between gap-2">
                <span
                  class="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                  :class="room.categoryBadgeClass"
                >
                  {{ room.categoryLabel }}
                </span>
                <span
                  v-if="room.isLive"
                  class="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400"
                >
                  <span class="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Canlı
                </span>
              </div>

              <!-- Room Title -->
              <h3 class="text-base font-bold tracking-tight text-foreground transition-colors group-hover:text-primary truncate">
                {{ room.title }}
              </h3>

              <!-- Subtitle / Description (2-line clamp) -->
              <p class="line-clamp-2 text-xs text-muted-foreground leading-relaxed">
                {{ room.description }}
              </p>
            </div>
          </div>

          <!-- Host on Left of |, Other Speakers on Right of | -->
          <div class="flex items-center gap-2.5 text-xs pt-0.5">
            <!-- Left of | : Sesli Sohbeti Kuran / Ev Sahibi -->
            <div class="inline-flex items-center gap-2 shrink-0">
              <div
                class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-bold text-primary ring-1 ring-border/50 overflow-hidden"
                :class="room.hostAvatarUrl ? 'cursor-zoom-in transition-transform hover:scale-105' : ''"
                @click.stop="room.hostAvatarUrl && openProfilePhotoPreview({ url: room.hostAvatarUrl, name: room.hostName, subtitle: t('community.hostBadge') || 'Ev Sahibi' })"
              >
                <img v-if="room.hostAvatarUrl" :src="room.hostAvatarUrl" :alt="room.hostName" class="h-full w-full object-cover" />
                <span v-else>{{ accountInitials(room.hostName) }}</span>
              </div>
              <span class="font-semibold text-foreground text-xs">{{ room.hostName }}</span>
            </div>

            <!-- Separator | -->
            <span class="text-muted-foreground/35 select-none font-light">|</span>

            <!-- Right of | : Diğer Kişiler Profil Resimleriyle -->
            <div class="flex items-center gap-2 overflow-hidden min-w-0">
              <template v-if="room.speakers.length">
                <div
                  v-for="(speaker, speakerIndex) in room.speakers"
                  :key="speakerIndex"
                  class="inline-flex items-center gap-1.5 shrink-0"
                >
                  <div
                    class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted/80 text-[9px] font-bold text-foreground ring-1 ring-border/50 overflow-hidden"
                    :class="speaker.avatarUrl ? 'cursor-zoom-in transition-transform hover:scale-105' : ''"
                    @click.stop="speaker.avatarUrl && openProfilePhotoPreview({ url: speaker.avatarUrl, name: speaker.name, subtitle: 'Konuşmacı' })"
                  >
                    <img v-if="speaker.avatarUrl" :src="speaker.avatarUrl" :alt="speaker.name" class="h-full w-full object-cover" />
                    <span v-else>{{ accountInitials(speaker.name) }}</span>
                  </div>
                  <span class="text-xs text-muted-foreground truncate max-w-[85px]">{{ speaker.name }}</span>
                </div>
                <span v-if="room.speakerCount - Number(room.hostOnline) > room.speakers.length" class="text-[11px] font-medium text-muted-foreground shrink-0">
                  +{{ room.speakerCount - Number(room.hostOnline) - room.speakers.length }}
                </span>
              </template>
              <span
                v-else
                class="inline-flex items-center rounded-full bg-muted/70 px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground"
              >
                {{ t('community.hostBadge') || 'Ev Sahibi' }}
              </span>
            </div>
          </div>
        </div>

        <!-- Divider Line -->
        <div class="border-t border-border/40 my-3.5" />

        <!-- Bottom Row: Metrics & Action Button -->
        <div class="flex items-center justify-between gap-3" @click.stop>
          <!-- Metrics (Katılımcı, Dinleyici, Konuşmacı) -->
          <div class="flex flex-wrap items-center gap-3 sm:gap-4 text-xs tabular-nums text-muted-foreground">
            <span class="inline-flex items-center gap-1.5 font-medium">
              <Users class="h-3.5 w-3.5 text-muted-foreground/75" />
              <span><strong class="font-semibold text-foreground">{{ room.participantCount }}</strong> Katılımcı</span>
            </span>
            <span class="inline-flex items-center gap-1.5 font-medium">
              <Headphones class="h-3.5 w-3.5 text-muted-foreground/75" />
              <span><strong class="font-semibold text-foreground">{{ room.listenerCount }}</strong> Dinleyici</span>
            </span>
            <span class="inline-flex items-center gap-1.5 font-medium">
              <Mic class="h-3.5 w-3.5 text-muted-foreground/75" />
              <span><strong class="font-semibold text-foreground">{{ room.speakerCount }}</strong> Konuşmacı</span>
            </span>
          </div>

          <!-- Action Button: Sohbete Katıl / Dinle -->
          <div>
            <button
              v-if="voiceRooms.activeRoom?.code === room.id"
              type="button"
              :data-join-group="room.id"
              class="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 shadow-2xs transition-all hover:bg-emerald-500/25 active:scale-98"
              @click.stop="voiceRooms.expandRoom()"
            >
              <Radio class="h-3.5 w-3.5 animate-pulse" />
              <span>Odadasın · Aç</span>
            </button>
            <button
              v-else-if="room.defaultMode === 'listen'"
              type="button"
              :data-join-group="room.id"
              class="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-border/70 bg-card px-3.5 text-xs font-medium text-foreground shadow-2xs transition-all hover:bg-muted/70 hover:border-border active:scale-98"
              @click.stop="joinVoiceRoom(room.id)"
            >
              <Play class="h-3.5 w-3.5 fill-current" />
              <span>{{ t('community.listenVoiceRoom') || 'Dinle' }}</span>
            </button>
            <button
              v-else
              type="button"
              :data-join-group="room.id"
              class="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-medium text-primary-foreground shadow-2xs transition-all hover:opacity-90 active:scale-98"
              @click.stop="joinVoiceRoom(room.id)"
            >
              <Radio class="h-3.5 w-3.5" />
              <span>{{ t('community.joinVoiceRoom') || 'Sohbete Katıl' }}</span>
            </button>
          </div>
        </div>
      </article>
    </div>

    <div
      v-else
      class="space-y-3 rounded-2xl border border-dashed border-border/60 bg-card/35 px-4 py-12 text-center"
    >
      <p class="text-xs text-muted-foreground">
        {{ searchInput ? 'Arama kriterine uygun sesli oda bulunamadı.' : 'Henüz aktif bir sesli oda bulunmuyor. İlk odayı başlatarak sohbeti açabilirsin.' }}
      </p>
      <button
        v-if="searchInput"
        type="button"
        class="inline-flex h-9 items-center rounded-xl border border-border/60 bg-card px-4 text-xs font-medium text-foreground hover:border-primary/40 hover:text-primary"
        @click="searchInput = ''"
      >
        Aramayı Temizle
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
      <label class="block space-y-1 text-xs">
        <span class="text-muted-foreground font-medium">Oda Başlığı</span>
        <input
          v-model="newRoomForm.title"
          type="text"
          required
          maxlength="80"
          placeholder="Örn. IELTS Speaking Practice, Full-Stack TypeScript..."
          class="h-9 w-full rounded-xl border border-border/60 bg-background/60 px-3 text-xs outline-none focus:border-primary/50"
        />
      </label>

      <label class="block space-y-1 text-xs">
        <span class="text-muted-foreground font-medium">Kategori</span>
        <CustomSelect
          v-model="newRoomForm.category"
          :options="categorySelectOptions"
          size="sm"
        />
      </label>

      <label class="block space-y-1 text-xs">
        <span class="text-muted-foreground font-medium">Konu / Açıklama</span>
        <input
          v-model="newRoomForm.description"
          type="text"
          maxlength="200"
          placeholder="Odada neler konuşulacak, kimler katılabilir..."
          class="h-9 w-full rounded-xl border border-border/60 bg-background/60 px-3 text-xs outline-none focus:border-primary/50"
        />
      </label>

      <div class="space-y-1.5 text-xs">
        <span class="text-muted-foreground font-medium">Oda Modu</span>
        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            class="flex flex-col items-start gap-1 rounded-xl border p-2.5 text-left transition-all"
            :class="newRoomForm.mode === 'speaker' ? 'border-primary bg-primary/10 text-primary font-semibold' : 'border-border/60 bg-muted/20 text-muted-foreground hover:bg-muted/40'"
            @click="newRoomForm.mode = 'speaker'"
          >
            <div class="flex items-center gap-1.5">
              <Mic class="h-3.5 w-3.5" />
              <span class="text-xs">Sesli Sohbet</span>
            </div>
            <span class="text-[10px] font-normal opacity-80">Karşılıklı konuşma ve pratik</span>
          </button>

          <button
            type="button"
            class="flex flex-col items-start gap-1 rounded-xl border p-2.5 text-left transition-all"
            :class="newRoomForm.mode === 'listen' ? 'border-primary bg-primary/10 text-primary font-semibold' : 'border-border/60 bg-muted/20 text-muted-foreground hover:bg-muted/40'"
            @click="newRoomForm.mode = 'listen'"
          >
            <div class="flex items-center gap-1.5">
              <Headphones class="h-3.5 w-3.5" />
              <span class="text-xs">Sessiz Odak</span>
            </div>
            <span class="text-[10px] font-normal opacity-80">Derin çalışma ve dinleme</span>
          </button>
        </div>
      </div>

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

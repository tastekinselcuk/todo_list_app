<template>
  <Teleport to="body">
    <Transition name="fade-slide">
      <div
        v-if="preview"
        data-profile-photo-lightbox
        class="fixed inset-0 z-[115] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-md dark:bg-black/75 sm:p-6"
        role="dialog"
        aria-modal="true"
        :aria-label="preview.name || 'Fotoğraf Önizleme'"
        @click.self="close"
        @keydown.esc.stop.prevent="close"
      >
        <!-- Mode A: Instagram-Style Gallery + Comments Modal (for Profile Gallery Photos) -->
        <div
          v-if="activePhotoId"
          class="flex h-[min(88dvh,760px)] w-[min(94vw,1060px)] flex-col overflow-hidden rounded-[24px] border border-border/50 bg-card text-foreground shadow-2xl lg:flex-row"
        >
          <!-- Left Photo Stage -->
          <div
            class="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-muted/75 p-3 dark:bg-zinc-950 sm:p-6"
            @click.self="zoomed = false"
          >
            <img
              :src="activeItem.url"
              alt=""
              aria-hidden="true"
              referrerpolicy="no-referrer"
              class="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-25 blur-3xl saturate-125 dark:opacity-20"
            />
            <div
              class="pointer-events-none absolute inset-0 bg-background/45 dark:bg-black/45"
              aria-hidden="true"
            />

            <span
              v-if="items.length > 1"
              class="pointer-events-none absolute left-3.5 top-3.5 z-20 rounded-full border border-border/70 bg-background/85 px-2.5 py-1 text-[11px] font-medium tabular-nums text-foreground shadow-sm backdrop-blur-md dark:border-white/15 dark:bg-black/60 dark:text-white/95"
            >
              {{ currentIndex + 1 }} / {{ items.length }}
            </span>

            <button
              v-if="items.length > 1"
              type="button"
              data-photo-lightbox-prev
              class="absolute left-3 top-1/2 z-20 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-border/70 bg-background/85 text-foreground shadow-sm backdrop-blur-md transition-colors hover:bg-background dark:border-white/15 dark:bg-black/60 dark:text-white/95 dark:hover:bg-black/85 sm:left-4"
              title="Önceki fotoğraf"
              aria-label="Önceki fotoğraf"
              @click.stop="prevPhoto"
            >
              <ChevronLeft class="h-5 w-5" />
            </button>

            <img
              :src="activeItem.url"
              :alt="preview.name"
              referrerpolicy="no-referrer"
              class="relative z-10 max-h-full max-w-full select-none rounded-xl object-contain shadow-xl ring-1 ring-black/10 transition-transform duration-200 dark:ring-white/10"
              :class="zoomed ? 'scale-150 cursor-zoom-out' : 'scale-100 cursor-zoom-in'"
              @click="zoomed = !zoomed"
            />

            <button
              v-if="items.length > 1"
              type="button"
              data-photo-lightbox-next
              class="absolute right-3 top-1/2 z-20 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-border/70 bg-background/85 text-foreground shadow-sm backdrop-blur-md transition-colors hover:bg-background dark:border-white/15 dark:bg-black/60 dark:text-white/95 dark:hover:bg-black/85 sm:right-4"
              title="Sonraki fotoğraf"
              aria-label="Sonraki fotoğraf"
              @click.stop="nextPhoto"
            >
              <ChevronRight class="h-5 w-5" />
            </button>

            <!-- Carousel Dots -->
            <div
              v-if="items.length > 1"
              class="absolute bottom-3.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-border/60 bg-background/80 px-2.5 py-1.5 shadow-sm backdrop-blur-md dark:border-white/10 dark:bg-black/55"
            >
              <button
                v-for="(item, idx) in items"
                :key="item.id || idx"
                type="button"
                class="h-1.5 rounded-full transition-all"
                :class="idx === currentIndex ? 'w-4 bg-foreground dark:bg-white' : 'w-1.5 bg-foreground/30 hover:bg-foreground/60 dark:bg-white/40 dark:hover:bg-white/70'"
                :aria-label="`${idx + 1}. fotoğrafa git`"
                @click.stop="goToPhoto(idx)"
              />
            </div>

            <button
              type="button"
              class="absolute bottom-3.5 right-3.5 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full border border-border/70 bg-background/85 text-foreground shadow-sm backdrop-blur-md transition-colors hover:bg-background dark:border-white/15 dark:bg-black/60 dark:text-white/95 dark:hover:bg-black/85"
              :title="zoomed ? 'Uzaklaştır' : 'Yakınlaştır'"
              :aria-label="zoomed ? 'Uzaklaştır' : 'Yakınlaştır'"
              @click.stop="zoomed = !zoomed"
            >
              <component :is="zoomed ? ZoomOut : ZoomIn" class="h-4 w-4" />
            </button>
          </div>

          <!-- Right Theme-Adaptive Author & Comments Panel -->
          <aside
            data-photo-comments-panel
            class="flex max-h-[42dvh] w-full shrink-0 flex-col border-t border-border/60 bg-card lg:max-h-none lg:w-[370px] lg:border-l lg:border-t-0"
          >
            <!-- Real Owner Author Header -->
            <header class="flex shrink-0 items-center justify-between gap-3 border-b border-border/50 px-4 py-3.5">
              <div class="flex min-w-0 items-center gap-2.5">
                <span
                  class="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-bold ring-1 ring-border/60"
                  :class="preview.authorAvatarUrl ? 'bg-muted' : avatarClasses[preview.authorAvatarTone || 'slate']"
                >
                  <img
                    v-if="preview.authorAvatarUrl"
                    :src="preview.authorAvatarUrl"
                    :alt="preview.name"
                    referrerpolicy="no-referrer"
                    class="h-full w-full object-cover"
                  />
                  <span v-else>{{ accountInitials(preview.name || '?') }}</span>
                </span>
                <div class="min-w-0">
                  <p class="truncate text-sm font-semibold leading-tight text-foreground">{{ preview.name || 'Profil' }}</p>
                  <p v-if="preview.authorUsername" class="mt-0.5 truncate font-mono text-[11px] leading-tight text-muted-foreground">
                    @{{ preview.authorUsername }}
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-close-photo-lightbox
                class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
                title="Kapat"
                aria-label="Kapat"
                @click="close"
              >
                <X class="h-4 w-4" />
              </button>
            </header>

            <!-- Photo Caption (if any) -->
            <div v-if="activeSubtitle" class="shrink-0 border-b border-border/40 bg-muted/20 px-4 py-2.5">
              <p class="text-xs leading-relaxed text-foreground/85">{{ activeSubtitle }}</p>
            </div>

            <!-- Comments Feed -->
            <div class="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
              <div v-if="commentsLoading" class="flex items-center justify-center py-10 text-muted-foreground">
                <Loader2 class="h-4 w-4 animate-spin" />
              </div>

              <div
                v-else-if="commentsError"
                class="rounded-2xl border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
              >
                {{ commentsError === 'PROFILE_SETUP_REQUIRED' ? 'Yorumlar için veritabanı güncellemesi gerekiyor.' : 'Yorumlar yüklenemedi.' }}
              </div>

              <div v-else-if="!comments.length" class="flex flex-col items-center justify-center py-10 text-center">
                <span class="mb-2 flex h-10 w-10 items-center justify-center rounded-2xl bg-muted/70 text-muted-foreground">
                  <MessageCircle class="h-5 w-5" />
                </span>
                <p class="text-xs font-semibold text-foreground">Henüz yorum yok</p>
                <p class="mt-0.5 text-[11px] text-muted-foreground">Bu kare hakkında ilk yorumu sen bırak.</p>
              </div>

              <article
                v-for="comment in comments"
                :key="comment.id"
                class="flex items-start gap-2.5 rounded-2xl border border-border/45 bg-muted/35 p-3"
              >
                <span
                  class="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full text-[10px] font-bold ring-1 ring-border/50"
                  :class="comment.author.avatar_url ? 'bg-muted' : avatarClasses[comment.author.avatar_tone]"
                >
                  <img
                    v-if="comment.author.avatar_url"
                    :src="comment.author.avatar_url"
                    :alt="comment.author.display_name"
                    referrerpolicy="no-referrer"
                    class="h-full w-full object-cover"
                  />
                  <span v-else>{{ accountInitials(comment.author.display_name || '?') }}</span>
                </span>

                <div class="min-w-0 flex-1">
                  <div class="flex items-center justify-between gap-2">
                    <div class="flex min-w-0 items-center gap-1.5">
                      <span class="truncate text-xs font-semibold text-foreground">{{ comment.author.display_name }}</span>
                      <span v-if="comment.author.username" class="truncate font-mono text-[10px] text-muted-foreground">
                        @{{ comment.author.username }}
                      </span>
                    </div>
                    <button
                      v-if="canDeleteComment(comment)"
                      type="button"
                      class="shrink-0 rounded-full p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                      title="Yorumu sil"
                      aria-label="Yorumu sil"
                      @click="removeComment(comment.id)"
                    >
                      <Trash2 class="h-3 w-3" />
                    </button>
                  </div>
                  <p class="mt-1 whitespace-pre-line break-words text-xs leading-relaxed text-foreground/90">
                    {{ comment.body }}
                  </p>
                  <p class="mt-1 text-[10px] text-muted-foreground">{{ formatCommentTime(comment.created_at) }}</p>
                </div>
              </article>
            </div>

            <!-- Comment Input Composer -->
            <form class="flex shrink-0 items-center gap-2 border-t border-border/50 bg-card px-3.5 py-3" @submit.prevent="submitComment">
              <input
                v-model="commentDraft"
                type="text"
                maxlength="500"
                data-photo-comment-input
                placeholder="Yorum ekle…"
                :disabled="sendingComment"
                class="h-9 min-w-0 flex-1 rounded-full border border-border/75 bg-background px-3.5 text-xs text-foreground placeholder:text-muted-foreground/70 outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/15 disabled:opacity-50"
              />
              <button
                type="submit"
                data-photo-comment-send
                :disabled="sendingComment || !commentDraft.trim()"
                class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:opacity-35"
                title="Gönder"
                aria-label="Yorumu gönder"
              >
                <Loader2 v-if="sendingComment" class="h-3.5 w-3.5 animate-spin" />
                <Send v-else class="h-3.5 w-3.5" />
              </button>
            </form>
          </aside>
        </div>

        <!-- Mode B: Clean Minimal Single-Image Lightbox (Avatars, Listelerim Covers, etc.) -->
        <div
          v-else
          class="relative flex max-h-[88dvh] max-w-[92vw] flex-col items-center justify-center gap-3"
          @click.self="close"
        >
          <div class="fixed right-4 top-4 z-20 flex items-center gap-2">
            <button
              type="button"
              class="inline-flex h-10 w-10 items-center justify-center rounded-full border border-border/70 bg-background/85 text-foreground shadow-md backdrop-blur-md transition-colors hover:bg-background dark:border-white/15 dark:bg-black/60 dark:text-white/95 dark:hover:bg-black/85"
              :title="zoomed ? 'Uzaklaştır' : 'Yakınlaştır'"
              :aria-label="zoomed ? 'Uzaklaştır' : 'Yakınlaştır'"
              @click="zoomed = !zoomed"
            >
              <component :is="zoomed ? ZoomOut : ZoomIn" class="h-4 w-4" />
            </button>
            <button
              type="button"
              data-close-photo-lightbox
              class="inline-flex h-10 w-10 items-center justify-center rounded-full border border-border/70 bg-background/85 text-foreground shadow-md backdrop-blur-md transition-colors hover:bg-background dark:border-white/15 dark:bg-black/60 dark:text-white/95 dark:hover:bg-black/85"
              title="Kapat"
              aria-label="Kapat"
              @click="close"
            >
              <X class="h-4 w-4" />
            </button>
          </div>

          <img
            :src="activeItem.url"
            :alt="preview.name"
            referrerpolicy="no-referrer"
            class="max-h-[78dvh] max-w-[90vw] select-none rounded-2xl shadow-2xl ring-1 ring-black/10 transition-transform duration-200 dark:ring-white/15"
            :class="[
              preview.fit === 'contain' ? 'h-auto w-auto object-contain' : 'aspect-square w-full max-w-[min(86vw,520px)] object-cover',
              zoomed ? 'scale-125 cursor-zoom-out' : 'scale-100 cursor-zoom-in',
            ]"
            @click="zoomed = !zoomed"
          />

          <div
            v-if="preview.name || activeSubtitle"
            class="flex max-w-[min(86vw,540px)] flex-wrap items-center justify-center gap-x-2 gap-y-0.5 rounded-full border border-border/70 bg-background/90 px-4 py-1.5 text-center text-foreground shadow-lg backdrop-blur-md dark:border-white/15 dark:bg-black/70 dark:text-white"
          >
            <span v-if="preview.name" class="text-xs font-semibold">{{ preview.name }}</span>
            <span v-if="preview.name && activeSubtitle" class="text-xs text-muted-foreground/50 dark:text-white/40">·</span>
            <span v-if="activeSubtitle" class="truncate text-xs text-muted-foreground dark:text-white/80">{{ activeSubtitle }}</span>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, Loader2, MessageCircle, Send, Trash2, X, ZoomIn, ZoomOut } from 'lucide-vue-next'
import {
  PROFILE_PHOTO_PREVIEW_EVENT,
  accountInitials,
  avatarClasses,
  type ProfilePhotoPreviewItem,
  type ProfilePhotoPreviewPayload,
} from '@/lib/accountProfile'
import { useAuthStore } from '@/stores/auth'
import { useProfileStore, type ProfilePhotoComment } from '@/stores/profile'

const auth = useAuthStore()
const profileStore = useProfileStore()

const preview = ref<ProfilePhotoPreviewPayload | null>(null)
const items = ref<ProfilePhotoPreviewItem[]>([])
const currentIndex = ref(0)
const zoomed = ref(false)
const comments = ref<ProfilePhotoComment[]>([])
const commentsLoading = ref(false)
const commentsError = ref('')
const commentDraft = ref('')
const sendingComment = ref(false)
let commentsGeneration = 0

const activeItem = computed<ProfilePhotoPreviewItem>(() => {
  return items.value[currentIndex.value] || {
    url: preview.value?.url || '',
    subtitle: preview.value?.subtitle || '',
  }
})

const activePhotoId = computed(() => activeItem.value.id || '')
const activeSubtitle = computed(() => activeItem.value.subtitle || preview.value?.subtitle || '')

function handleOpenEvent(event: Event) {
  const detail = (event as CustomEvent<ProfilePhotoPreviewPayload>)?.detail
  if (!detail?.url) return
  zoomed.value = false
  preview.value = detail
  if (detail.items?.length) {
    items.value = detail.items
    const idx = typeof detail.index === 'number' ? detail.index : 0
    currentIndex.value = Math.max(0, Math.min(detail.items.length - 1, idx))
  } else {
    items.value = [{ url: detail.url, subtitle: detail.subtitle }]
    currentIndex.value = 0
  }
  commentDraft.value = ''
}

function goToPhoto(idx: number) {
  if (idx < 0 || idx >= items.value.length) return
  zoomed.value = false
  currentIndex.value = idx
}

function prevPhoto() {
  if (items.value.length <= 1) return
  zoomed.value = false
  currentIndex.value = (currentIndex.value - 1 + items.value.length) % items.value.length
}

function nextPhoto() {
  if (items.value.length <= 1) return
  zoomed.value = false
  currentIndex.value = (currentIndex.value + 1) % items.value.length
}

function handleKeydown(event: KeyboardEvent) {
  if (!preview.value) return
  if (event.key === 'Escape') {
    close()
    return
  }
  const target = event.target as HTMLElement | null
  if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    prevPhoto()
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    nextPhoto()
  }
}

function close() {
  preview.value = null
  items.value = []
  currentIndex.value = 0
  zoomed.value = false
  comments.value = []
  commentDraft.value = ''
  commentsError.value = ''
}

async function fetchActiveComments(photoId: string) {
  const gen = ++commentsGeneration
  if (!photoId) {
    comments.value = []
    commentsLoading.value = false
    commentsError.value = ''
    return
  }
  commentsLoading.value = true
  commentsError.value = ''
  const res = await profileStore.listPhotoComments(photoId)
  if (gen !== commentsGeneration || activePhotoId.value !== photoId) return
  comments.value = res.comments
  commentsError.value = res.error
  commentsLoading.value = false
}

watch(activePhotoId, (photoId) => {
  commentDraft.value = ''
  void fetchActiveComments(photoId)
})

function canDeleteComment(comment: ProfilePhotoComment) {
  const uid = auth.user?.id
  if (!uid) return false
  return comment.author_id === uid || preview.value?.photoOwnerId === uid
}

async function submitComment() {
  const photoId = activePhotoId.value
  const text = commentDraft.value.trim()
  if (!photoId || !text || sendingComment.value) return
  sendingComment.value = true
  commentsError.value = ''
  try {
    const res = await profileStore.addPhotoComment(photoId, text)
    if (res.comment && activePhotoId.value === photoId) {
      comments.value.push(res.comment)
      commentDraft.value = ''
    } else if (res.error) {
      commentsError.value = res.error
    }
  } finally {
    sendingComment.value = false
  }
}

async function removeComment(commentId: string) {
  const res = await profileStore.deletePhotoComment(commentId)
  if (res.success) {
    comments.value = comments.value.filter((item) => item.id !== commentId)
  } else if (res.error) {
    commentsError.value = res.error
  }
}

function formatCommentTime(iso: string) {
  if (!iso) return ''
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso))
  } catch {
    return ''
  }
}

onMounted(() => {
  if (typeof window !== 'undefined') {
    window.addEventListener(PROFILE_PHOTO_PREVIEW_EVENT, handleOpenEvent)
    window.addEventListener('keydown', handleKeydown)
  }
})

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener(PROFILE_PHOTO_PREVIEW_EVENT, handleOpenEvent)
    window.removeEventListener('keydown', handleKeydown)
  }
})
</script>

<template>
  <Teleport to="body">
    <Transition name="fade-slide">
      <div
        v-if="open"
        class="fixed inset-0 z-[75] flex items-center justify-center bg-black/35 p-3 backdrop-blur-[2px] sm:p-6"
        @click.self="close"
        @keydown.esc.stop.prevent="close"
      >
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="public-profile-title"
          class="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[24px] border border-border/65 bg-card text-foreground shadow-2xl"
        >
          <header class="flex items-center justify-between border-b border-border/40 px-5 py-3.5">
            <p class="text-xs font-semibold text-muted-foreground">Profil</p>
            <button type="button" class="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Kapat" @click="close">
              <X class="h-4 w-4" />
            </button>
          </header>

          <div v-if="loading" class="flex min-h-64 items-center justify-center">
            <Loader2 class="h-5 w-5 animate-spin text-muted-foreground" />
          </div>

          <div v-else-if="error || !profile" class="flex min-h-64 flex-col items-center justify-center gap-2 p-8 text-center">
            <p class="text-sm font-semibold">Bu profil görüntülenemiyor.</p>
            <p class="text-xs text-muted-foreground">Profil gizli olabilir veya kullanıcıyla aranızda bir engelleme bulunabilir.</p>
          </div>

          <div v-else class="overflow-y-auto">
            <div class="px-5 pb-5 pt-4 sm:px-6">
              <div class="flex items-start gap-4">
                <button
                  type="button"
                  class="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl text-lg font-bold ring-1 ring-border/55"
                  :class="profile.avatar_url ? 'bg-muted cursor-zoom-in' : avatarClasses[profile.avatar_tone]"
                  @click="previewAvatar"
                >
                  <img v-if="profile.avatar_url" :src="profile.avatar_url" :alt="profile.display_name" class="h-full w-full object-cover" />
                  <span v-else>{{ accountInitials(profile.display_name) }}</span>
                </button>
                <div class="min-w-0 flex-1 pt-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <h2 id="public-profile-title" class="truncate text-xl font-bold tracking-tight">{{ profile.display_name }}</h2>
                    <span v-if="profile.is_owner" class="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">Sen</span>
                  </div>
                  <p v-if="profile.username" class="mt-0.5 font-mono text-xs text-muted-foreground">@{{ profile.username }}</p>
                  <p class="mt-3 max-w-xl whitespace-pre-line text-sm leading-relaxed" :class="profile.bio ? 'text-foreground/85' : 'text-muted-foreground'">
                    {{ profile.bio || (profile.is_owner ? 'Kendini birkaç cümleyle tanıtabilirsin.' : 'Henüz bir tanıtım yazısı eklenmemiş.') }}
                  </p>
                </div>
              </div>
            </div>

            <section v-if="profile.photos.length" class="border-t border-border/40 px-5 py-5 sm:px-6">
              <div class="mb-3 flex items-center justify-between">
                <h3 class="text-sm font-semibold">Fotoğraflar</h3>
                <span class="text-[11px] text-muted-foreground">{{ profile.photos.length }}/6</span>
              </div>
              <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <button
                  v-for="photo in profile.photos"
                  :key="photo.id"
                  type="button"
                  class="group relative aspect-[4/3] overflow-hidden rounded-xl bg-muted"
                  @click="openPhoto(photo.url, photo.caption)"
                >
                  <img :src="photo.url" :alt="photo.caption || profile.display_name" class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" :style="{ objectPosition: `${photo.focal_x}% ${photo.focal_y}%` }" />
                  <span v-if="photo.caption" class="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-2.5 pb-2 pt-6 text-left text-[11px] text-white">{{ photo.caption }}</span>
                </button>
              </div>
            </section>

            <section class="border-t border-border/40 px-5 py-5 sm:px-6">
              <div class="flex items-center justify-between gap-3">
                <div>
                  <h3 class="text-sm font-semibold">Referanslar</h3>
                  <p class="mt-0.5 text-[11px] text-muted-foreground">Birlikte çalışmış veya odalarda tanışmış kullanıcıların notları.</p>
                </div>
                <button
                  v-if="!profile.is_owner"
                  type="button"
                  class="rounded-lg border border-border/60 bg-background/40 px-3 py-2 text-xs font-semibold hover:bg-muted/60"
                  @click="referenceEditorOpen = !referenceEditorOpen"
                >
                  {{ myReference ? 'Referansımı düzenle' : 'Referans bırak' }}
                </button>
              </div>

              <form v-if="referenceEditorOpen && !profile.is_owner" class="mt-3 rounded-xl border border-border/55 bg-background/35 p-3" @submit.prevent="saveReference">
                <textarea v-model="referenceDraft" rows="3" maxlength="500" class="w-full resize-y bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted-foreground/60" placeholder="Bu kullanıcıyla deneyimini samimi ve faydalı bir şekilde paylaş…" />
                <p v-if="actionError" class="mt-2 text-xs text-destructive">{{ actionError }}</p>
                <div class="mt-2 flex items-center justify-between gap-3">
                  <span class="text-[10px] text-muted-foreground">En az 20 karakter · {{ referenceDraft.trim().length }}/500</span>
                  <button type="submit" :disabled="saving || referenceDraft.trim().length < 20" class="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-45">
                    {{ saving ? 'Kaydediliyor…' : 'Kaydet' }}
                  </button>
                </div>
              </form>

              <div v-if="profile.references.length" class="mt-4 space-y-3">
                <article v-for="reference in profile.references" :key="reference.id" class="rounded-xl border border-border/45 bg-background/25 p-3.5">
                  <div class="flex items-start gap-3">
                    <button type="button" class="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-[11px] font-bold" :class="reference.author.avatar_url ? 'bg-muted' : avatarClasses[reference.author.avatar_tone]" @click="openAuthor(reference.author_id)">
                      <img v-if="reference.author.avatar_url" :src="reference.author.avatar_url" :alt="reference.author.display_name" class="h-full w-full object-cover" />
                      <span v-else>{{ accountInitials(reference.author.display_name) }}</span>
                    </button>
                    <div class="min-w-0 flex-1">
                      <div class="flex items-center justify-between gap-2">
                        <button type="button" class="truncate text-left text-xs font-semibold hover:text-primary" @click="openAuthor(reference.author_id)">{{ reference.author.display_name }}</button>
                        <button v-if="canDelete(reference)" type="button" class="text-[11px] text-muted-foreground hover:text-destructive" @click="removeReference(reference.id)">Kaldır</button>
                      </div>
                      <p v-if="reference.author.username" class="font-mono text-[10px] text-muted-foreground">@{{ reference.author.username }}</p>
                      <p class="mt-2 whitespace-pre-line text-sm leading-relaxed text-foreground/85">{{ reference.body }}</p>
                    </div>
                  </div>
                </article>
              </div>
              <p v-else class="mt-4 rounded-xl border border-dashed border-border/55 px-4 py-7 text-center text-xs text-muted-foreground">Henüz referans bırakılmamış.</p>
            </section>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Loader2, X } from 'lucide-vue-next'
import { useAuthStore } from '@/stores/auth'
import { useProfileStore, type ProfileReference, type PublicProfile } from '@/stores/profile'
import { accountInitials, avatarClasses, openProfilePhotoPreview } from '@/lib/accountProfile'
import { PUBLIC_PROFILE_EVENT, type PublicProfileRequest } from '@/lib/publicProfile'

const auth = useAuthStore()
const profileStore = useProfileStore()
const open = ref(false)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const actionError = ref('')
const profile = ref<PublicProfile | null>(null)
const referenceEditorOpen = ref(false)
const referenceDraft = ref('')
let requestGeneration = 0

const myReference = computed(() => profile.value?.references.find((item) => item.author_id === auth.user?.id) || null)

async function loadProfile(userId: string) {
  const generation = ++requestGeneration
  open.value = true
  loading.value = true
  error.value = ''
  actionError.value = ''
  profile.value = null
  referenceEditorOpen.value = false
  const result = await profileStore.getPublicProfile(userId)
  if (generation !== requestGeneration) return
  profile.value = result.profile
  error.value = result.error
  referenceDraft.value = result.profile?.references.find((item) => item.author_id === auth.user?.id)?.body || ''
  loading.value = false
}

function handleOpen(event: Event) {
  const detail = (event as CustomEvent<PublicProfileRequest>).detail
  if (detail?.userId) void loadProfile(detail.userId)
}

function close() {
  requestGeneration++
  open.value = false
  profile.value = null
  error.value = ''
  actionError.value = ''
}

function previewAvatar() {
  if (!profile.value?.avatar_url) return
  openProfilePhotoPreview({ url: profile.value.avatar_url, name: profile.value.display_name, subtitle: profile.value.username ? `@${profile.value.username}` : '' })
}

function openPhoto(url: string, caption: string) {
  if (!profile.value) return
  openProfilePhotoPreview({ url, name: profile.value.display_name, subtitle: caption, fit: 'contain' })
}

function openAuthor(userId: string) {
  if (userId === profile.value?.id) return
  void loadProfile(userId)
}

function canDelete(reference: ProfileReference) {
  return profile.value?.is_owner || reference.author_id === auth.user?.id
}

async function saveReference() {
  if (!profile.value || profile.value.is_owner || saving.value || referenceDraft.value.trim().length < 20) return
  actionError.value = ''
  saving.value = true
  const result = await profileStore.saveProfileReference(profile.value.id, referenceDraft.value)
  saving.value = false
  if (result.success) await loadProfile(profile.value.id)
  else actionError.value = result.error
}

async function removeReference(referenceId: string) {
  if (!profile.value || saving.value) return
  actionError.value = ''
  saving.value = true
  const result = await profileStore.deleteProfileReference(referenceId)
  saving.value = false
  if (result.success) await loadProfile(profile.value.id)
  else actionError.value = result.error
}

onMounted(() => window.addEventListener(PUBLIC_PROFILE_EVENT, handleOpen))
onBeforeUnmount(() => window.removeEventListener(PUBLIC_PROFILE_EVENT, handleOpen))
</script>

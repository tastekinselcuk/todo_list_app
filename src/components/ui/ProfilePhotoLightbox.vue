<template>
  <Teleport to="body">
    <Transition name="fade-slide">
      <div
        v-if="preview"
        data-profile-photo-lightbox
        class="fixed inset-0 z-[115] flex flex-col bg-black/88 text-white backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        :aria-label="preview.name || 'Profil Fotoğrafı'"
        @keydown.esc.stop.prevent="close"
      >
        <!-- Top WhatsApp-Style Header Bar -->
        <header class="flex h-14 shrink-0 items-center justify-between px-4 sm:px-6">
          <div class="flex min-w-0 items-center gap-3">
            <img
              :src="preview.url"
              :alt="preview.name"
              referrerpolicy="no-referrer"
              class="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-white/25"
            />
            <div class="min-w-0">
              <p class="truncate text-sm font-semibold text-white">{{ preview.name || 'Profil Fotoğrafı' }}</p>
              <p v-if="preview.subtitle" class="truncate font-mono text-[11px] text-white/65">
                {{ preview.subtitle }}
              </p>
            </div>
          </div>

          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="inline-flex h-10 w-10 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white"
              :title="zoomed ? 'Uzaklaştır' : 'Yakınlaştır'"
              :aria-label="zoomed ? 'Uzaklaştır' : 'Yakınlaştır'"
              @click="zoomed = !zoomed"
            >
              <component :is="zoomed ? ZoomOut : ZoomIn" class="h-5 w-5" />
            </button>
            <button
              type="button"
              data-close-photo-lightbox
              class="inline-flex h-10 w-10 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white"
              title="Kapat"
              aria-label="Kapat"
              @click="close"
            >
              <X class="h-5 w-5" />
            </button>
          </div>
        </header>

        <!-- Centered full image stage. Gallery photos retain their original aspect ratio. -->
        <div
          class="flex flex-1 items-center justify-center overflow-hidden p-4 sm:p-8"
          @click.self="close"
        >
          <img
            :src="preview.url"
            :alt="preview.name"
            referrerpolicy="no-referrer"
            class="max-h-[78dvh] max-w-[90vw] select-none rounded-sm shadow-2xl transition-transform duration-200"
            :class="[
              preview.fit === 'contain' ? 'h-auto w-auto object-contain' : 'aspect-square w-full max-w-[min(88vw,520px)] object-cover',
              zoomed ? 'scale-135 cursor-zoom-out' : 'scale-100 cursor-zoom-in',
            ]"
            @click="zoomed = !zoomed"
          />
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { X, ZoomIn, ZoomOut } from 'lucide-vue-next'
import {
  PROFILE_PHOTO_PREVIEW_EVENT,
  type ProfilePhotoPreviewPayload,
} from '@/lib/accountProfile'

const preview = ref<ProfilePhotoPreviewPayload | null>(null)
const zoomed = ref(false)

function handleOpenEvent(event: Event) {
  const detail = (event as CustomEvent<ProfilePhotoPreviewPayload>)?.detail
  if (!detail?.url) return
  zoomed.value = false
  preview.value = detail
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && preview.value) {
    close()
  }
}

function close() {
  preview.value = null
  zoomed.value = false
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

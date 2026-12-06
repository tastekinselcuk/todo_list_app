<template>
  <Teleport to="body">
    <Transition name="fade-slide">
      <div
        v-if="open && photo"
        class="fixed inset-0 z-[105] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gallery-position-title"
        @click.self="emit('cancel')"
        @keydown.esc.stop.prevent="emit('cancel')"
      >
        <section class="w-full max-w-lg overflow-hidden rounded-[24px] border border-border/65 bg-card text-foreground shadow-2xl">
          <header class="flex items-start justify-between gap-4 border-b border-border/40 px-5 py-4">
            <div>
              <h2 id="gallery-position-title" class="text-sm font-bold">{{ title || 'Fotoğraf görünümünü ayarla' }}</h2>
              <p class="mt-0.5 text-[11px] text-muted-foreground">{{ subtitle || 'Fotoğrafı sürükleyerek profil kartında görünecek alanı seç.' }}</p>
            </div>
            <button type="button" class="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Kapat" @click="emit('cancel')">
              <X class="h-4 w-4" />
            </button>
          </header>

          <div class="space-y-4 p-5">
            <div
              ref="stage"
              class="relative touch-none select-none overflow-hidden rounded-2xl bg-muted shadow-inner"
              :class="[aspectClass, dragging ? 'cursor-grabbing' : 'cursor-grab']"
              @pointerdown="startDrag"
              @pointermove="moveDrag"
              @pointerup="endDrag"
              @pointercancel="endDrag"
            >
              <img
                :src="photo.url"
                :alt="photo.caption || 'Profil fotoğrafı'"
                draggable="false"
                class="pointer-events-none h-full w-full select-none object-cover"
                :style="{ objectPosition: `${focalX}% ${focalY}%` }"
              />
              <div class="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-0 transition-opacity" :class="dragging ? 'opacity-40' : ''">
                <span v-for="cell in 9" :key="cell" class="border border-white/45" />
              </div>
            </div>

            <div class="space-y-3 rounded-xl border border-border/45 bg-background/30 p-3.5">
              <label class="grid grid-cols-[4.5rem_1fr] items-center gap-3 text-[11px] text-muted-foreground">
                <span>Yatay odak</span>
                <input v-model.number="focalX" type="range" min="0" max="100" step="1" class="w-full accent-primary" />
              </label>
              <label class="grid grid-cols-[4.5rem_1fr] items-center gap-3 text-[11px] text-muted-foreground">
                <span>Dikey odak</span>
                <input v-model.number="focalY" type="range" min="0" max="100" step="1" class="w-full accent-primary" />
              </label>
            </div>
            <p class="text-[11px] leading-relaxed text-muted-foreground">Bu ayar yalnızca kart kadrajını değiştirir. Fotoğrafın tamamı korunur ve tıklandığında tam boyutuyla açılır.</p>
          </div>

          <footer class="flex items-center justify-between gap-3 border-t border-border/40 bg-muted/15 px-5 py-3.5">
            <button type="button" class="text-xs font-medium text-muted-foreground hover:text-foreground" @click="reset">Ortala</button>
            <div class="flex items-center gap-2">
              <button type="button" class="rounded-xl border border-border/60 px-4 py-2 text-xs font-medium text-muted-foreground hover:bg-muted" @click="emit('cancel')">Vazgeç</button>
              <button type="button" class="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-45" :disabled="saving" @click="emit('save', focalX, focalY)">
                {{ saving ? 'Kaydediliyor…' : 'Kaydet' }}
              </button>
            </div>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import type { ProfilePhoto } from '@/stores/profile'

const props = withDefaults(defineProps<{
  open: boolean
  photo: Pick<ProfilePhoto, 'id' | 'url' | 'caption' | 'focal_x' | 'focal_y'> | null
  saving?: boolean
  aspectClass?: string
  title?: string
  subtitle?: string
}>(), { aspectClass: 'aspect-[4/3]' })
const emit = defineEmits<{ save: [focalX: number, focalY: number]; cancel: [] }>()
const stage = ref<HTMLElement | null>(null)
const focalX = ref(50)
const focalY = ref(50)
const dragging = ref(false)
let startClientX = 0
let startClientY = 0
let startFocalX = 50
let startFocalY = 50

function clamp(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)))
}

function resetFromPhoto() {
  focalX.value = clamp(props.photo?.focal_x ?? 50)
  focalY.value = clamp(props.photo?.focal_y ?? 50)
  dragging.value = false
}

function reset() {
  focalX.value = 50
  focalY.value = 50
}

function startDrag(event: PointerEvent) {
  if (!stage.value) return
  dragging.value = true
  startClientX = event.clientX
  startClientY = event.clientY
  startFocalX = focalX.value
  startFocalY = focalY.value
  stage.value.setPointerCapture?.(event.pointerId)
}

function moveDrag(event: PointerEvent) {
  if (!dragging.value || !stage.value) return
  const rect = stage.value.getBoundingClientRect()
  focalX.value = clamp(startFocalX - ((event.clientX - startClientX) / Math.max(1, rect.width)) * 100)
  focalY.value = clamp(startFocalY - ((event.clientY - startClientY) / Math.max(1, rect.height)) * 100)
}

function endDrag(event: PointerEvent) {
  if (!dragging.value) return
  dragging.value = false
  stage.value?.releasePointerCapture?.(event.pointerId)
}

watch(() => [props.open, props.photo?.id] as const, resetFromPhoto, { immediate: true })
</script>

<template>
  <Teleport to="body">
    <Transition name="fade-slide">
      <div
        v-if="open && imageSrc"
        data-avatar-crop-modal
        class="fixed inset-0 z-[105] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        role="dialog"
        aria-modal="true"
        :aria-label="title || 'Profil Fotoğrafını Ayarla'"
        @click.self="emit('cancel')"
        @keydown.esc.stop.prevent="emit('cancel')"
      >
        <div class="w-full max-w-md overflow-hidden rounded-3xl border border-border/70 bg-card text-foreground shadow-2xl">
          <!-- Modal Header -->
          <header class="flex items-center justify-between border-b border-border/40 px-5 py-4">
            <div>
              <h2 class="text-sm font-bold text-foreground">{{ title || 'Profil Fotoğrafını Ayarla' }}</h2>
              <p class="text-[11px] text-muted-foreground">Fotoğrafı sürükleyerek ve yakınlaştırarak yuvarlak çerçeveye yerleştir</p>
            </div>
            <button
              type="button"
              class="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Kapat"
              @click="emit('cancel')"
            >
              <X class="h-4 w-4" />
            </button>
          </header>

          <!-- Interactive Circular Crop Stage -->
          <div class="flex flex-col items-center gap-4 p-5">
            <div
              ref="stageEl"
              data-avatar-crop-stage
              class="relative flex h-[264px] w-[264px] touch-none select-none items-center justify-center overflow-hidden rounded-2xl bg-zinc-950 shadow-inner"
              :class="dragging ? 'cursor-grabbing' : 'cursor-grab'"
              @pointerdown="onPointerDown"
              @pointermove="onPointerMove"
              @pointerup="onPointerUp"
              @pointercancel="onPointerUp"
              @wheel.prevent="onWheel"
            >
              <img
                v-if="imageLoaded"
                :src="imageSrc"
                alt="Kırpılacak fotoğraf"
                draggable="false"
                class="pointer-events-none max-w-none select-none will-change-transform"
                :style="imageTransformStyle"
              />

              <!-- Circular Cutout Mask & Framing Ring -->
              <div
                class="pointer-events-none absolute h-[224px] w-[224px] rounded-full ring-2 ring-white/90 shadow-[0_0_0_999px_rgba(0,0,0,0.58)]"
              >
                <!-- Subtle Center Alignment Grid while dragging -->
                <div
                  v-if="dragging"
                  class="grid h-full w-full grid-cols-3 grid-rows-3 rounded-full overflow-hidden opacity-45"
                >
                  <div v-for="n in 9" :key="n" class="border border-white/25" />
                </div>
              </div>
            </div>

            <!-- Zoom, Rotate, and Live Badge Mini-Preview Row -->
            <div class="w-full space-y-3">
              <div class="flex items-center gap-2.5">
                <button
                  type="button"
                  class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                  title="Uzaklaştır"
                  aria-label="Uzaklaştır"
                  @click="setZoom(zoom - 0.15)"
                >
                  <ZoomOut class="h-3.5 w-3.5" />
                </button>

                <input
                  type="range"
                  min="1"
                  max="3"
                  step="0.02"
                  :value="zoom"
                  aria-label="Yakınlaştırma seviyesi"
                  class="h-1.5 flex-1 cursor-pointer accent-primary"
                  @input="setZoom(Number(($event.target as HTMLInputElement).value))"
                />

                <button
                  type="button"
                  class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                  title="Yakınlaştır"
                  aria-label="Yakınlaştır"
                  @click="setZoom(zoom + 0.15)"
                >
                  <ZoomIn class="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background/60 text-muted-foreground hover:bg-muted hover:text-foreground"
                  title="90° Döndür"
                  aria-label="90° Döndür"
                  @click="rotate90"
                >
                  <RotateCw class="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  class="inline-flex h-8 items-center rounded-xl border border-border/60 bg-background/60 px-2.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                  @click="resetTransform"
                >
                  Sıfırla
                </button>
              </div>
            </div>
          </div>

          <!-- Footer Actions -->
          <footer class="flex items-center justify-end gap-2 border-t border-border/40 bg-muted/20 px-5 py-3.5">
            <button
              type="button"
              class="inline-flex h-9 items-center rounded-xl border border-border/60 bg-card px-4 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              @click="emit('cancel')"
            >
              Vazgeç
            </button>
            <button
              type="button"
              data-avatar-crop-apply
              class="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-2xs transition-opacity hover:opacity-90 disabled:opacity-50"
              :disabled="!imageLoaded || applying"
              @click="applyCrop"
            >
              <Check class="h-3.5 w-3.5" />
              <span>{{ applying ? 'Kaydediliyor…' : 'Uygula ve Kaydet' }}</span>
            </button>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, RotateCw, X, ZoomIn, ZoomOut } from 'lucide-vue-next'
import { renderCroppedAvatarFromImage } from '@/lib/accountProfile'

const VIEWPORT_SIZE = 224

const props = defineProps<{
  open: boolean
  imageSrc: string
  title?: string
}>()

const emit = defineEmits<{
  apply: [croppedDataUrl: string]
  cancel: []
}>()

const stageEl = ref<HTMLElement | null>(null)
const zoom = ref(1)
const offsetX = ref(0)
const offsetY = ref(0)
const rotation = ref(0)
const naturalW = ref(1)
const naturalH = ref(1)
const imageLoaded = ref(false)
const dragging = ref(false)
const applying = ref(false)

let loadedImg: HTMLImageElement | null = null
let dragStartX = 0
let dragStartY = 0
let startOffsetX = 0
let startOffsetY = 0

const rotatedDimensions = computed(() => {
  const isQuarter = Math.abs(rotation.value % 180) === 90
  return {
    w: isQuarter ? naturalH.value : naturalW.value,
    h: isQuarter ? naturalW.value : naturalH.value,
  }
})

const baseScale = computed(() => {
  const minSide = Math.max(1, Math.min(naturalW.value, naturalH.value))
  return VIEWPORT_SIZE / minSide
})

const imageTransformStyle = computed(() => {
  const scale = baseScale.value * zoom.value
  return {
    width: `${naturalW.value}px`,
    height: `${naturalH.value}px`,
    transform: `translate3d(${offsetX.value}px, ${offsetY.value}px, 0) rotate(${rotation.value}deg) scale(${scale})`,
  }
})

function clampOffsets(nx: number, ny: number, currentZoom = zoom.value) {
  const scale = baseScale.value * currentZoom
  const dispW = rotatedDimensions.value.w * scale
  const dispH = rotatedDimensions.value.h * scale
  const maxX = Math.max(0, (dispW - VIEWPORT_SIZE) / 2)
  const maxY = Math.max(0, (dispH - VIEWPORT_SIZE) / 2)
  offsetX.value = Math.max(-maxX, Math.min(maxX, nx))
  offsetY.value = Math.max(-maxY, Math.min(maxY, ny))
}

function setZoom(nextZoom: number) {
  zoom.value = Math.max(1, Math.min(3, Number(nextZoom.toFixed(2))))
  clampOffsets(offsetX.value, offsetY.value, zoom.value)
}

function rotate90() {
  rotation.value = (rotation.value + 90) % 360
  clampOffsets(offsetX.value, offsetY.value, zoom.value)
}

function resetTransform() {
  zoom.value = 1
  offsetX.value = 0
  offsetY.value = 0
  rotation.value = 0
}

function onPointerDown(event: PointerEvent) {
  if (!imageLoaded.value) return
  dragging.value = true
  dragStartX = event.clientX
  dragStartY = event.clientY
  startOffsetX = offsetX.value
  startOffsetY = offsetY.value
  stageEl.value?.setPointerCapture?.(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  if (!dragging.value) return
  const dx = event.clientX - dragStartX
  const dy = event.clientY - dragStartY
  clampOffsets(startOffsetX + dx, startOffsetY + dy)
}

function onPointerUp(event: PointerEvent) {
  if (!dragging.value) return
  dragging.value = false
  stageEl.value?.releasePointerCapture?.(event.pointerId)
}

function onWheel(event: WheelEvent) {
  if (!imageLoaded.value) return
  const delta = event.deltaY < 0 ? 0.1 : -0.1
  setZoom(zoom.value + delta)
}

function applyCrop() {
  if (!loadedImg || !imageLoaded.value || applying.value) return
  applying.value = true
  try {
    const dataUrl = renderCroppedAvatarFromImage(
      loadedImg,
      {
        zoom: zoom.value,
        offsetX: offsetX.value,
        offsetY: offsetY.value,
        rotation: rotation.value,
        viewportSize: VIEWPORT_SIZE,
      },
      360,
    )
    emit('apply', dataUrl)
  } finally {
    applying.value = false
  }
}

watch(
  () => [props.open, props.imageSrc] as const,
  ([isOpen, src]) => {
    imageLoaded.value = false
    loadedImg = null
    resetTransform()
    if (!isOpen || !src || typeof Image === 'undefined') return
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      naturalW.value = Math.max(1, img.naturalWidth)
      naturalH.value = Math.max(1, img.naturalHeight)
      loadedImg = img
      imageLoaded.value = true
    }
    img.src = src
  },
  { immediate: true },
)
</script>

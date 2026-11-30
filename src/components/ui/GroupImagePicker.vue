<template>
  <div class="space-y-2.5">
    <div class="flex flex-wrap items-center gap-3">
      <GroupAvatar :name="previewName || 'GR'" :tone="tone" :url="modelValue" size="lg" />

      <div class="flex flex-wrap items-center gap-1.5">
        <label
          class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-border/60 bg-background/60 px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
        >
          <ImagePlus class="h-3.5 w-3.5" />
          <span>{{ busy ? '...' : t('community.uploadImage') }}</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            class="sr-only"
            :disabled="busy"
            @change="handleFileSelect"
          />
        </label>

        <button
          v-if="modelValue"
          type="button"
          class="inline-flex h-8 items-center gap-1 rounded-xl border border-border/60 px-2.5 text-xs text-muted-foreground transition-colors hover:border-destructive/40 hover:text-destructive"
          @click="$emit('update:modelValue', '')"
        >
          <X class="h-3 w-3" />
          {{ t('community.removeImage') }}
        </button>
      </div>
    </div>

    <input
      :value="modelValue.startsWith('data:') ? '' : modelValue"
      type="url"
      maxlength="2000"
      class="h-8 w-full rounded-xl border border-border/60 bg-background/60 px-3 text-xs outline-none focus:border-primary/50"
      :placeholder="t('community.imageUrlPlaceholder')"
      @input="onUrlInput"
    />

    <div class="space-y-1.5">
      <div class="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{{ t('community.presetImagesLabel') }}</span>
        <div class="flex items-center gap-1">
          <button
            v-for="tOpt in tones"
            :key="tOpt"
            type="button"
            class="h-4 w-4 rounded-full border transition-transform"
            :class="[
              avatarClasses[tOpt],
              tone === tOpt ? 'scale-110 ring-2 ring-primary/60' : 'border-border/50 opacity-75 hover:opacity-100',
            ]"
            :aria-label="tOpt"
            @click="$emit('update:tone', tOpt)"
          />
        </div>
      </div>

      <div class="flex flex-wrap gap-1.5">
        <button
          v-for="preset in COMMUNITY_PRESET_COVERS"
          :key="preset.id"
          type="button"
          class="h-9 w-9 overflow-hidden rounded-xl border transition-all"
          :class="modelValue === preset.url ? 'border-primary ring-2 ring-primary/35 scale-105' : 'border-border/50 opacity-85 hover:opacity-100'"
          :title="preset.label"
          :aria-label="preset.label"
          @click="$emit('update:modelValue', preset.url)"
        >
          <img :src="preset.url" :alt="preset.label" class="h-full w-full object-cover" />
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { ImagePlus, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { avatarClasses, type AvatarTone } from '@/lib/accountProfile'
import { COMMUNITY_PRESET_COVERS, compressGroupAvatarImage } from '@/lib/communityCovers'
import { useUIStore } from '@/stores/ui'
import GroupAvatar from './GroupAvatar.vue'

defineProps<{
  modelValue: string
  tone: AvatarTone
  previewName: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'update:tone': [value: AvatarTone]
}>()

const { t } = useI18n()
const ui = useUIStore()
const busy = ref(false)
const tones: AvatarTone[] = ['indigo', 'emerald', 'amber', 'rose', 'slate']

function onUrlInput(event: Event) {
  const value = (event.target as HTMLInputElement).value.trim()
  emit('update:modelValue', value)
}

async function handleFileSelect(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  busy.value = true
  try {
    const dataUrl = await compressGroupAvatarImage(file)
    emit('update:modelValue', dataUrl)
  } catch {
    ui.addToast(t('community.errors.INVALID_AVATAR_URL'), 'error')
  } finally {
    busy.value = false
  }
}
</script>

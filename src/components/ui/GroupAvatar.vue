<template>
  <span
    class="inline-flex shrink-0 items-center justify-center overflow-hidden font-semibold select-none"
    :class="[sizeClass, showImage ? 'bg-muted/40' : avatarClasses[tone]]"
  >
    <img
      v-if="showImage"
      :src="url"
      :alt="name"
      loading="lazy"
      class="h-full w-full object-cover"
      @error="failed = true"
    />
    <span v-else>{{ accountInitials(name) }}</span>
  </span>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { accountInitials, avatarClasses, type AvatarTone } from '@/lib/accountProfile'

const props = withDefaults(
  defineProps<{
    name: string
    tone?: AvatarTone
    url?: string
    size?: 'sm' | 'md' | 'lg' | 'xl'
  }>(),
  {
    tone: 'indigo',
    url: '',
    size: 'md',
  },
)

const failed = ref(false)
watch(
  () => props.url,
  () => {
    failed.value = false
  },
)

const showImage = computed(() => Boolean(props.url?.trim()) && !failed.value)

const sizeClass = computed(() => {
  switch (props.size) {
    case 'sm':
      return 'h-8 w-8 rounded-lg text-[10px]'
    case 'lg':
      return 'h-12 w-12 rounded-2xl text-sm'
    case 'xl':
      return 'h-16 w-16 rounded-2xl text-base'
    default:
      return 'h-10 w-10 rounded-xl text-xs'
  }
})
</script>

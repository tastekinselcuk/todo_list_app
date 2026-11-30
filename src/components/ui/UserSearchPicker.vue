<template>
  <div ref="root" class="user-search-picker relative min-w-0">
    <div class="relative flex items-center">
      <AtSign class="pointer-events-none absolute left-3 h-3.5 w-3.5 text-muted-foreground" />
      <input
        ref="inputEl"
        v-model="query"
        type="text"
        class="h-10 w-full rounded-xl border border-border/50 bg-background/50 pl-8 pr-9 text-xs outline-none transition-colors focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
        :placeholder="placeholder || t('profile.searchPlaceholder')"
        :aria-label="placeholder || t('profile.searchPlaceholder')"
        :aria-expanded="dropdownOpen"
        aria-autocomplete="list"
        role="combobox"
        autocomplete="off"
        spellcheck="false"
        :disabled="disabled"
        @focus="focused = true"
        @keydown.down.prevent="moveSelection(1)"
        @keydown.up.prevent="moveSelection(-1)"
        @keydown.enter.prevent="selectHighlighted"
        @keydown.esc.stop.prevent="closeDropdown"
      />
      <Loader2 v-if="searching" class="pointer-events-none absolute right-3 h-3.5 w-3.5 animate-spin text-muted-foreground" />
      <button
        v-else-if="query"
        type="button"
        class="absolute right-2 rounded-md p-1 text-muted-foreground hover:text-foreground"
        :aria-label="t('common.close')"
        @click="clear"
      >
        <X class="h-3.5 w-3.5" />
      </button>
    </div>

    <div
      v-if="dropdownOpen"
      role="listbox"
      class="absolute left-0 right-0 top-full z-40 mt-1.5 overflow-hidden rounded-xl border border-border/60 bg-card p-1 shadow-[0_12px_32px_rgb(0,0,0,0.12)]"
    >
      <p v-if="searchError" class="px-3 py-2.5 text-xs text-destructive">
        {{ t('profile.errors.' + searchError, t('profile.errors.PROFILE_SAVE_FAILED')) }}
      </p>
      <p v-else-if="normalizedQuery.length < 2" class="px-3 py-2.5 text-xs text-muted-foreground">
        {{ t('profile.searchMinChars') }}
      </p>
      <p v-else-if="!searching && filteredHits.length === 0" class="px-3 py-2.5 text-xs text-muted-foreground">
        {{ t('profile.searchEmpty') }}
      </p>
      <button
        v-for="(hit, idx) in filteredHits"
        :key="hit.id"
        type="button"
        role="option"
        :aria-selected="idx === activeIndex"
        class="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors"
        :class="idx === activeIndex ? 'bg-muted/80' : 'hover:bg-muted/50'"
        @mouseenter="activeIndex = idx"
        @mousedown.prevent="choose(hit)"
      >
        <span
          class="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full text-[11px] font-semibold"
          :class="hit.avatar_url ? 'bg-muted' : avatarClasses[hit.avatar_tone]"
        >
          <img v-if="hit.avatar_url" :src="hit.avatar_url" :alt="hit.display_name || hit.username" class="h-full w-full object-cover" />
          <template v-else>{{ accountInitials(hit.display_name || hit.username) }}</template>
        </span>
        <span class="min-w-0 flex-1">
          <span class="block truncate text-xs font-medium text-foreground">
            {{ hit.display_name || `@${hit.username}` }}
          </span>
          <span class="block truncate font-mono text-[11px] text-muted-foreground">
            @{{ hit.username }}
          </span>
        </span>
        <span v-if="actionLabel" class="shrink-0 rounded-md border border-border/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          {{ actionLabel }}
        </span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { AtSign, Loader2, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useProfileStore, type ProfileSearchHit } from '@/stores/profile'
import { accountInitials, avatarClasses } from '@/lib/accountProfile'
import { normalizeUsername } from '@/lib/username'

const props = withDefaults(
  defineProps<{
    placeholder?: string
    actionLabel?: string
    excludeIds?: string[]
    disabled?: boolean
    limit?: number
  }>(),
  {
    placeholder: '',
    actionLabel: '',
    excludeIds: () => [],
    disabled: false,
    limit: 8,
  },
)

const emit = defineEmits<{
  select: [user: ProfileSearchHit]
}>()

const { t } = useI18n()
const profileStore = useProfileStore()

const root = ref<HTMLElement>()
const inputEl = ref<HTMLInputElement>()
const query = ref('')
const focused = ref(false)
const searching = ref(false)
const hits = ref<ProfileSearchHit[]>([])
const searchError = ref('')
const activeIndex = ref(0)

let debounceTimer: ReturnType<typeof setTimeout> | undefined
let requestSeq = 0

const normalizedQuery = computed(() => normalizeUsername(query.value))
const filteredHits = computed(() => {
  const excluded = new Set(props.excludeIds)
  return hits.value.filter((item) => !excluded.has(item.id))
})
const dropdownOpen = computed(() => focused.value && query.value.trim().length > 0)

watch(query, () => {
  clearTimeout(debounceTimer)
  searchError.value = ''
  activeIndex.value = 0
  const norm = normalizedQuery.value
  if (norm.length < 2) {
    hits.value = []
    searching.value = false
    return
  }
  searching.value = true
  const seq = ++requestSeq
  debounceTimer = setTimeout(async () => {
    const res = await profileStore.searchProfiles(norm, props.limit)
    if (seq !== requestSeq) return
    hits.value = res.hits
    searchError.value = res.error
    searching.value = false
  }, 240)
})

function moveSelection(delta: number) {
  if (!filteredHits.value.length) return
  activeIndex.value = (activeIndex.value + delta + filteredHits.value.length) % filteredHits.value.length
}

function choose(hit: ProfileSearchHit) {
  emit('select', hit)
  query.value = ''
  hits.value = []
  focused.value = false
}

function selectHighlighted() {
  const target = filteredHits.value[activeIndex.value]
  if (target) choose(target)
}

function closeDropdown() {
  focused.value = false
}

function clear() {
  query.value = ''
  hits.value = []
  searchError.value = ''
  inputEl.value?.focus()
}

function handleOutsideClick(event: MouseEvent) {
  if (root.value && !root.value.contains(event.target as Node)) {
    focused.value = false
  }
}

onMounted(() => document.addEventListener('mousedown', handleOutsideClick))
onBeforeUnmount(() => {
  clearTimeout(debounceTimer)
  document.removeEventListener('mousedown', handleOutsideClick)
})
</script>

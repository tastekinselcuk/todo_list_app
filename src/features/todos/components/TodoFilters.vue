<template>
  <div class="filter-row flex flex-wrap items-center gap-1.5">
    <div class="category-field w-36 shrink-0">
      <button
        ref="categoryTrigger"
        type="button"
        :popovertarget="supportsPopover ? categoryMenuId : undefined"
        @click="toggleCategoryFallback"
        :aria-label="`${t('todo.category')}: ${categoryLabel}`"
        :aria-expanded="categoryOpen"
        :aria-controls="categoryMenuId"
        aria-haspopup="menu"
        :title="categoryLabel"
        class="filter-button w-full text-foreground"
        @keydown.down.prevent="openCategoryMenu"
        @keydown.up.prevent="openCategoryMenu"
      >
        <FolderTree class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span class="min-w-0 flex-1 truncate text-left">{{ categoryLabel }}</span>
        <span v-if="selectedCategories.length > 1" class="rounded-md bg-muted/70 px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">{{ selectedCategories.length }}</span>
        <ChevronDown class="h-3 w-3 shrink-0 text-muted-foreground transition-transform duration-150" :class="{ 'rotate-180': categoryOpen }" />
      </button>
      <Teleport to="body" :disabled="supportsPopover || !categoryOpen">
      <div
        :id="categoryMenuId"
        ref="categoryMenu"
        :popover="supportsPopover ? 'auto' : undefined"
        :data-mobile-popover-open="!supportsPopover && categoryOpen ? 'true' : undefined" @pomodolist:mobile-popover-back="handleMobileBack"
        :class="{ 'is-fallback': !supportsPopover, 'is-open': categoryOpen }"
        role="menu"
        :aria-label="t('todo.category')"
        :style="categoryMenuStyle"
        class="category-menu rounded-xl border border-border/60 bg-card p-1 text-card-foreground shadow-xl shadow-black/10"
        @beforetoggle="handleCategoryMenuToggle"
        @keydown="handleCategoryMenuKeydown"
      >
        <button type="button" role="menuitemcheckbox" data-category-option autofocus :aria-checked="allSelected" class="category-option shrink-0" :class="{ 'category-option-selected': allSelected }" @click="clearCategorySelection">
          <span class="category-checkbox" :class="{ 'is-checked': allSelected }"><Check v-if="allSelected" class="h-2.5 w-2.5" /></span>
          <span class="flex-1 text-left">{{ t('todo.all') }}</span>
        </button>
        <div role="separator" class="my-1 h-px shrink-0 bg-border/60" />
        <div class="category-options" role="none">
          <button type="button" role="menuitemcheckbox" data-category-option :aria-checked="archived" class="category-option" :class="{ 'category-option-selected': archived }" @click="showArchive">
            <span class="category-checkbox" :class="{ 'is-checked': archived }"><Check v-if="archived" class="h-2.5 w-2.5" /></span>
            {{ t('notesPlus.archived') }}
          </button>
          <div v-for="category in filterCategories" :key="category.id" role="none" class="group/category flex items-center rounded-lg" :class="{ 'bg-muted/50': selectedCategories.includes(category.id) }">
            <button type="button" role="menuitemcheckbox" data-category-option :aria-checked="selectedCategories.includes(category.id)" class="category-option min-w-0 flex-1" @click="handleCategoryToggle(category.id)">
              <span class="category-checkbox" :class="{ 'is-checked': selectedCategories.includes(category.id) }"><Check v-if="selectedCategories.includes(category.id)" class="h-2.5 w-2.5" /></span>
              <span class="h-1 w-1 shrink-0 rounded-full opacity-70" :style="{ backgroundColor: category.color }" />
              <span class="truncate text-left" :title="category.name">{{ category.name }}</span>
            </button>
            <button v-if="canWrite && category.id !== 'uncategorized' && todoStore.categories.length > 1" type="button" role="menuitem" @click="handleDeleteCategory(category.id)" :disabled="deleting" :aria-label="`${t('todo.deleteCategory')}: ${category.name}`" :title="t('todo.deleteCategory')" class="category-delete mr-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:opacity-40"><Trash2 class="h-3 w-3" /></button>
          </div>
        </div>
      </div>
      </Teleport>
    </div>
    <button type="button" @click="$emit('update:showCompleted', !showCompleted)" :aria-pressed="showCompleted" :aria-label="t('todo.showCompleted')" :title="t('todo.showCompleted')" class="filter-button compact-action" :class="showCompleted ? 'filter-active' : 'filter-idle'"><Check class="h-3.5 w-3.5 shrink-0" /><span>{{ t('todo.showCompleted') }}</span></button>
    <button type="button" @click="$emit('update:isGrouped', !isGrouped)" :aria-pressed="isGrouped" :aria-label="t('todo.groupNotes')" :title="t('todo.groupNotes')" class="filter-button compact-action" :class="isGrouped ? 'filter-active' : 'filter-idle'"><FolderTree class="h-3.5 w-3.5 shrink-0" /><span>{{ t('todo.groupNotes') }}</span></button>
    <button type="button" :aria-label="t('notesPlus.transfer')" :title="t('notesPlus.transfer')" :aria-expanded="transfer"
      class="filter-button compact-action" :class="transfer ? 'filter-active' : 'filter-idle'" @click="$emit('update:transfer', !transfer)">
      <ArrowRightLeft class="h-3.5 w-3.5 shrink-0" /><span>{{ t('notesPlus.transfer') }}</span>
    </button>
    <button v-if="hasActiveFilters" type="button" @click="clearAllFilters" :aria-label="t('todo.clearFilters')" :title="t('todo.clearFilters')" class="filter-button filter-idle w-8 !justify-center !px-0"><X class="h-3.5 w-3.5" /></button>
    <slot />
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, getCurrentInstance, onMounted, onBeforeUnmount, onDeactivated } from 'vue'
import { ArrowRightLeft, Trash2, Check, FolderTree, ChevronDown, X } from 'lucide-vue-next'
import { useModuleAccess } from '@/lib/workspaceScope'
import { useTodoStore } from '@/features/todos/stores/todo'
import { useUIStore } from '@/stores/ui'
import { useI18n } from 'vue-i18n'

const props = withDefaults(defineProps<{ selectedCategories: string[]; showCompleted: boolean; isGrouped: boolean; archived?: boolean; transfer?: boolean }>(), {
  archived: false,
  transfer: false,
})
const emit = defineEmits<{
  'update:selectedCategories': [value: string[]]
  'update:showCompleted': [value: boolean]
  'update:archived': [value: boolean]
  'update:transfer': [value: boolean]
  'update:isGrouped': [value: boolean]
}>()
const { canWrite } = useModuleAccess('detailed')
const todoStore = useTodoStore(), uiStore = useUIStore()
const { t } = useI18n()
const deleting = ref(false)
const categoryTrigger = ref<HTMLButtonElement | null>(null)
const categoryMenu = ref<HTMLElement | null>(null)
const categoryOpen = ref(false)
const supportsPopover=ref(true)
const categoryMenuId = `todo-category-filter-${getCurrentInstance()?.uid ?? 0}`
const categoryMenuStyle = ref<Record<string, string>>({})
const filterCategories = computed(() => [{ id: 'uncategorized', name: t('todo.uncategorized'), color: '#94A3B8' }, ...todoStore.categories])
const allSelected = computed(() => !props.archived && !props.selectedCategories.length)
const categoryLabel = computed(() => props.archived ? t('notesPlus.archived') : allSelected.value
  ? t('todo.all')
  : filterCategories.value.filter(category => props.selectedCategories.includes(category.id)).map(category => category.name).join(', ') || t('todo.category'))

function updateCategoryMenuPosition() {
  if (!categoryTrigger.value || typeof window === 'undefined') return
  const rect = categoryTrigger.value.getBoundingClientRect()
  const gap=6,edge=8,viewport=window.visualViewport
  const x=viewport?.offsetLeft||0,y=viewport?.offsetTop||0,w=viewport?.width||window.innerWidth,h=viewport?.height||window.innerHeight
  const width=Math.max(1,Math.min(Math.max(rect.width,240),w-edge*2))
  const below=Math.max(0,y+h-rect.bottom-gap-edge),above=Math.max(0,rect.top-y-gap-edge)
  const desiredHeight=Math.min(310,46+9+(filterCategories.value.length+1)*44)
  const openAbove=below<desiredHeight&&above>below
  const available=openAbove?above:below,enough=available>=96
  const height=Math.min(desiredHeight,enough?available:Math.max(1,h-edge*2))
  categoryMenuStyle.value={
    left:`${Math.max(x+edge,Math.min(rect.left,x+w-width-edge))}px`,
    top:`${enough?(openAbove?rect.top-gap-height:rect.bottom+gap):y+edge}px`,
    width:`${width}px`,maxHeight:`${height}px`,
  }
}
function removeCategoryMenuListeners(){
  if(typeof window==='undefined')return
  window.removeEventListener('resize',updateCategoryMenuPosition)
  window.removeEventListener('scroll',updateCategoryMenuPosition,true)
  window.visualViewport?.removeEventListener('resize',updateCategoryMenuPosition)
  window.visualViewport?.removeEventListener('scroll',updateCategoryMenuPosition)
  window.removeEventListener('pomodolist:mobile-back',handleMobileBack)
  document.removeEventListener('focusin',handleCategoryFocus)
  document.removeEventListener('pointerdown',handleCategoryOutside,true)
}
function setCategoryMenuOpen(open:boolean){
  categoryOpen.value=open
  removeCategoryMenuListeners()
  if(!open||typeof window==='undefined')return
  updateCategoryMenuPosition()
  window.addEventListener('resize',updateCategoryMenuPosition)
  window.addEventListener('scroll',updateCategoryMenuPosition,true)
  window.visualViewport?.addEventListener('resize',updateCategoryMenuPosition)
  window.visualViewport?.addEventListener('scroll',updateCategoryMenuPosition)
  window.addEventListener('pomodolist:mobile-back',handleMobileBack)
  document.addEventListener('focusin',handleCategoryFocus)
  document.addEventListener('pointerdown',handleCategoryOutside,true)
}
function handleCategoryMenuToggle(event:Event){setCategoryMenuOpen((event as Event&{newState:string}).newState==='open')}
function closeCategoryMenu(restoreFocus=false){
  if(supportsPopover.value&&typeof categoryMenu.value?.hidePopover==='function'){
    try{categoryMenu.value.hidePopover()}catch{/* Detached or already closed. */}
  }
  setCategoryMenuOpen(false)
  if(restoreFocus)categoryTrigger.value?.focus()
}
function handleCategoryOutside(event:Event){
  if(!categoryMenu.value?.contains(event.target as Node)&&!categoryTrigger.value?.contains(event.target as Node))closeCategoryMenu()
}
function handleCategoryFocus(event:FocusEvent){handleCategoryOutside(event)}
function handleMobileBack(event:Event){if(categoryOpen.value&&!event.defaultPrevented){event.preventDefault();closeCategoryMenu(true)}}
function openCategoryMenu(){
  if(!categoryOpen.value){
    if(supportsPopover.value&&typeof categoryMenu.value?.showPopover==='function'){
      try{categoryMenu.value.showPopover()}catch{supportsPopover.value=false;setCategoryMenuOpen(true)}
    }else setCategoryMenuOpen(true)
  }
  void nextTick(()=>categoryMenu.value?.querySelector<HTMLElement>('[data-category-option]')?.focus())
}
function toggleCategoryFallback(){if(supportsPopover.value)return;if(categoryOpen.value)closeCategoryMenu(true);else openCategoryMenu()}

function handleCategoryMenuKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeCategoryMenu(true); return }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  const options = Array.from(categoryMenu.value?.querySelectorAll<HTMLElement>('[data-category-option]') || [])
  if (!options.length) return
  event.preventDefault()
  const index = options.indexOf(document.activeElement as HTMLElement)
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
  options[next]?.focus()
}
function closeMenus() {
  closeCategoryMenu()
}
onMounted(()=>{supportsPopover.value=typeof categoryMenu.value?.showPopover==='function'})
onDeactivated(closeMenus)
onBeforeUnmount(closeMenus)
const hasActiveFilters = computed(() => !allSelected.value || !props.showCompleted || props.isGrouped)
function clearAllFilters() {
  clearCategorySelection()
  emit('update:showCompleted', true)
  emit('update:isGrouped', false)
}
function showArchive() {
  emit('update:selectedCategories', [])
  emit('update:showCompleted', true)
  emit('update:archived', !props.archived)
  closeCategoryMenu(true)
}
function clearCategorySelection() {
  if (props.archived) emit('update:archived', false)
  emit('update:selectedCategories', [])
}
function handleCategoryToggle(id: string) {
  if (props.archived) emit('update:archived', false)
  emit('update:selectedCategories', props.selectedCategories.includes(id) ? props.selectedCategories.filter(value => value !== id) : [...props.selectedCategories, id])
}
async function handleDeleteCategory(id: string) {
  if (!canWrite.value || deleting.value || id === 'uncategorized') return
  closeCategoryMenu()
  deleting.value = true
  try {
    const result = await todoStore.deleteCategory(id)
    if (!result.success) {
      const message=result.message || ''
      uiStore.addToast(t(/PGRST202|42883|Could not find the function/.test(message)?'integrity.categoryDeleteSetup':/SHARING_CONFLICT/.test(message)?'sharing.conflict':'todo.cannotDelete'),'error');return
    }
    uiStore.addToast(t('todo.categoryDeleted'), 'deleted')
    emit('update:selectedCategories', props.selectedCategories.filter(value => value !== id))
  } finally { deleting.value = false }
}
</script>

<style scoped>
.filter-row { container-type: inline-size; }
@container (max-width: 565px) {
  .compact-action.filter-button { width: 2rem; padding: 0; justify-content: center; }
  .compact-action span { display: none; }
  .category-field { flex: 1; min-width: 5rem; }
}
.category-menu {
  position: fixed;
  inset: auto;
  margin: 0;
  overflow: hidden;
  opacity: 0;
  transform: translateY(4px);
  transition: opacity 150ms ease, transform 150ms ease, display 150ms allow-discrete, overlay 150ms allow-discrete;
}
.category-menu.is-fallback {display:none;z-index:9999}
.category-menu.is-fallback.is-open {display:flex;flex-direction:column;opacity:1;transform:translateY(0)}
.category-menu:popover-open { display: flex; flex-direction: column; opacity: 1; transform: translateY(0); }
@starting-style { .category-menu:popover-open { opacity: 0; transform: translateY(4px); } }
.category-options { min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
.category-option { @apply flex h-8 w-full items-center gap-2 rounded-lg px-2 text-xs font-medium text-foreground transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none; }
.category-option-selected { @apply bg-muted/50; }
.category-checkbox { @apply inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border border-muted-foreground/50; }
.category-checkbox.is-checked { @apply border-primary bg-primary text-primary-foreground; }
.filter-button { @apply inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-border/60 bg-card/70 px-2.5 text-xs font-medium transition-colors hover:border-border hover:bg-muted/40 focus-visible:outline-none; }
.filter-button:focus-visible,.filter-button[aria-expanded=true] { border-color:hsl(var(--primary)/.35);box-shadow:inset 0 0 0 1px hsl(var(--primary)/.12); }
.filter-active { @apply border-border text-foreground; }
.filter-idle { @apply text-muted-foreground hover:text-foreground; }
@media (hover: hover) {
  .category-delete { opacity: 0; }
  .group\/category:hover .category-delete, .group\/category:focus-within .category-delete { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
</style>

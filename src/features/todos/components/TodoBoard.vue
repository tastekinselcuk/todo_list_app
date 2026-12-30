<template>
  <div class="workspace-content mx-auto space-y-4">
    <div v-if="!loadFailed && !loading" class="workspace-toolbar space-y-2.5">
      <div v-if="canWrite">
        <TodoQuickAdd />
      </div>

      <TodoFilters
        v-model:selectedCategories="selectedCategories" v-model:showCompleted="showCompleted"
        v-model:isGrouped="isGrouped" v-model:archived="archived" v-model:transfer="transfer"
      >
        <div class="card-layout-selector" role="group" :aria-label="t('workspace.cardLayout')">
  <button type="button" :aria-pressed="layout==='list'" :aria-label="t('workspace.cardLayoutList')" :title="t('workspace.cardLayoutList')" @click="layout='list'"><span aria-hidden="true" class="card-layout-icon is-list" /></button>
  <button type="button" :aria-pressed="layout==='grid'" :aria-label="t('workspace.cardLayoutGrid')" :title="t('workspace.cardLayoutGrid')" @click="layout='grid'"><span aria-hidden="true" class="card-layout-icon is-grid" /></button>
  <button type="button" :aria-pressed="layout==='compact'" :aria-label="t('workspace.cardLayoutCompact')" :title="t('workspace.cardLayoutCompact')" @click="layout='compact'"><span aria-hidden="true" class="card-layout-icon is-compact" /></button>
</div>
        <slot name="sharedStatus" />
      </TodoFilters>
    </div>

    <div v-if="loadFailed" role="alert" class="rounded-2xl border border-border/50 px-5 py-8 text-center text-xs text-muted-foreground">
      <p>{{ t('todo.loadFailed') }}</p>
      <button type="button" class="mt-2 rounded-md px-2 py-1 text-foreground underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30" @click="loadNotes">{{ t('workspace.retryModule') }}</button>
    </div>
    <div v-else-if="loading" role="status" :aria-label="t('app.loading')" class="flex justify-center py-10">
      <Loader2 class="h-5 w-5 animate-spin text-muted-foreground motion-reduce:animate-none" />
    </div>
    <div v-else-if="filteredTodosArray.length" class="relative z-0" :class="isGrouped ? 'space-y-7' : 'space-y-5'">
      <template v-if="isGrouped">
        <section v-for="group in groupedTodos" :key="group.category.id" :data-note-group="group.category.id" class="space-y-2.5">
          <header class="flex min-w-0 items-center gap-2.5 px-0.5">
            <span class="h-2 w-2 shrink-0 rounded-full" :style="{ backgroundColor: group.category.color }" />
            <h3 class="truncate text-xs font-semibold tracking-tight text-foreground">{{ group.category.name }}</h3>
            <span class="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-muted/75 px-1.5 text-[10px] font-semibold tabular-nums text-muted-foreground">{{ group.todos.length }}</span>
            <span class="h-px flex-1 bg-border/55" aria-hidden="true" />
          </header>
          <draggable :model-value="group.todos" @update:model-value="todoStore.reorderTodos($event)" :disabled="!canWrite" item-key="id" class="ml-1 border-l-2 pl-3 note-layout card-layout-collection" :data-card-layout="layout" :style="{ borderLeftColor: `color-mix(in srgb, ${group.category.color} 32%, transparent)` }" handle=".drag-handle" :animation="dragAnimation" ghost-class="note-drag-ghost" :delay="100" :delay-on-touch-only="true">
            <template #item="{ element: todo }">
              <TodoCardItem :todo="todo" :color="group.category.color" :category-name="group.category.name" :disabled="pendingIds.has(todo.id)" @move="moveTodo(todo.id, $event)" @toggle="handleToggleTodo(todo.id)" @delete="handleDeleteTodo(todo.id)" />
            </template>
          </draggable>
        </section>
      </template>
      <draggable v-else v-model="filteredTodosArray" :disabled="!canWrite" item-key="id" class="note-layout card-layout-collection" :data-card-layout="layout" handle=".drag-handle" :animation="dragAnimation" ghost-class="note-drag-ghost" :delay="100" :delay-on-touch-only="true">
        <template #item="{ element: todo }">
          <TodoCardItem :todo="todo" :color="getCategoryColor(todo.categoryId)" :category-name="getCategoryName(todo.categoryId)" :disabled="pendingIds.has(todo.id)" @move="moveTodo(todo.id, $event)" @toggle="handleToggleTodo(todo.id)" @delete="handleDeleteTodo(todo.id)" />
        </template>
      </draggable>
    </div>
    <div v-else class="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/40 bg-muted/[0.04] px-5 py-10 text-center">
      <CheckSquare class="mb-3 h-6 w-6 text-muted-foreground/40" />
      <p class="text-xs font-medium text-muted-foreground">{{ t(todoStore.todos.length ? 'todo.noMatches' : 'todo.noTasks') }}</p>
      <button v-if="hasFilters" type="button" class="mt-2 rounded-lg px-3 py-1.5 text-xs text-foreground/80 transition-colors hover:bg-muted/50" @click="clearFilters">{{ t('todo.clearFilters') }}</button>
    </div>
    <NoteTransfer v-if="transfer" v-model:open="transfer" :notes="filteredTodosArray" />
  </div>
</template>

<script setup lang="ts">
import { useModuleLoad } from '@/lib/workspaceScope'
import { useSearchReveal } from '@/lib/searchNavigation'
import { useModuleAccess, useWorkspaceDraft } from '@/lib/workspaceScope'
import { ref, computed, onDeactivated, onBeforeUnmount, defineAsyncComponent } from 'vue'
import { CheckSquare, Loader2 } from 'lucide-vue-next'
import { useTodoStore, type Todo, type Category } from '@/features/todos/stores/todo'
import { useUIStore } from '@/stores/ui'
import { useI18n } from 'vue-i18n'
import draggable from 'vuedraggable'
import TodoQuickAdd from './TodoQuickAdd.vue'
import TodoFilters from './TodoFilters.vue'
import TodoCardItem from './TodoCard.vue'

const { canWrite } = useModuleAccess('detailed')
const todoStore = useTodoStore(), uiStore = useUIStore()
const { t } = useI18n()
const motionQuery = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-reduced-motion: reduce)') : undefined
const reducedMotion = ref(!!motionQuery?.matches)
function onMotionChange(event: MediaQueryListEvent) { reducedMotion.value = event.matches }
motionQuery?.addEventListener?.('change',onMotionChange)
onBeforeUnmount(()=>motionQuery?.removeEventListener?.('change',onMotionChange))
const dragAnimation = computed(()=>reducedMotion.value?0:180)
const layoutDraft = useWorkspaceDraft('todo-card-layout', 'list')
const layout = computed({get:()=>['grid','compact'].includes(layoutDraft.value)?layoutDraft.value:'list',set:(value:string)=>{if(['list','grid','compact'].includes(value))layoutDraft.value=value}})
const selectedCategories = ref<string[]>([])
const showCompleted = ref(true)
const isGrouped = ref(false)
const NoteTransfer=defineAsyncComponent(()=>import('./NoteTransfer.vue'))
const transfer=ref(false),archived=ref(false)
const loading = ref(true), loadFailed = ref(false)
const pendingIds = ref(new Set<string>())

let loadEpoch=0
async function loadNotes() {
  const epoch=++loadEpoch
  loading.value = true
  loadFailed.value = false
  try {
    const results = await Promise.all([todoStore.fetchCategories(), todoStore.fetchTodos(undefined, true)])
    if(epoch===loadEpoch)loadFailed.value = results.some(result => !result)
  } catch { if(epoch===loadEpoch)loadFailed.value=true } finally { if(epoch===loadEpoch)loading.value = false }
}
useModuleLoad(loadNotes)

const scopedTodos = computed(() => {
  const categoryIds=new Set(todoStore.categories.map(category=>category.id))
  return todoStore.todos.filter(todo => {
    if(!!todo.archived!==archived.value)return false
    const categoryId=todo.categoryId && categoryIds.has(todo.categoryId)?todo.categoryId:'uncategorized'
    return !selectedCategories.value.length || selectedCategories.value.includes(categoryId)
  }).sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned))
})
const filteredTodosArray = computed({
  get:()=>scopedTodos.value.filter(todo=>showCompleted.value || !todo.completed),
  set:(newValue:Todo[])=>{todoStore.reorderTodos(newValue)},
})
const hasFilters = computed(() => Boolean(archived.value || selectedCategories.value.length || !showCompleted.value))
const groupedTodos = computed(() => {
  const groups: { category: Category; todos: Todo[] }[] = []
  for (const category of todoStore.categories) {
    const todos = filteredTodosArray.value.filter(todo => todo.categoryId === category.id)
    if (todos.length) groups.push({ category, todos })
  }
  const uncategorized = filteredTodosArray.value.filter(todo => !todoStore.categories.some(category => category.id === todo.categoryId))
  if (uncategorized.length) groups.push({ category: { id: 'uncategorized', name: t('todo.uncategorized'), color: '#94A3B8', icon: 'folder' }, todos: uncategorized })
  return groups
})
const getCategoryColor = (id: string | null) => todoStore.categories.find(category => category.id === id)?.color || '#94A3B8'
const getCategoryName = (id: string | null) => todoStore.categories.find(category => category.id === id)?.name || t('todo.uncategorized')
function clearFilters() {
  archived.value = false; selectedCategories.value = []; showCompleted.value = true
}
onDeactivated(() => { clearFilters(); isGrouped.value = false })
function moveTodo(id: string, direction: number) {
  if (!canWrite.value || pendingIds.value.has(id)) return
  const rows = isGrouped.value ? groupedTodos.value.find(group => group.todos.some(todo => todo.id === id))?.todos : filteredTodosArray.value
  if (!rows) return
  const index = rows.findIndex(todo => todo.id === id), destination = index + direction
  if (index < 0 || destination < 0 || destination >= rows.length || pendingIds.value.has(rows[destination].id)) return
  const reordered = [...rows]
  reordered.splice(destination, 0, reordered.splice(index, 1)[0])
  todoStore.reorderTodos(reordered)
}
async function handleToggleTodo(id: string) {
  if (!canWrite.value || pendingIds.value.has(id)) return
  pendingIds.value.add(id)
  try {
    if (!await todoStore.toggleTodo(id)) uiStore.addToast(t('todo.saveFailed'), 'error')
  } finally { pendingIds.value.delete(id) }
}
async function handleDeleteTodo(id: string) {
  if (!canWrite.value || pendingIds.value.has(id)) return
  pendingIds.value.add(id)
  try {
    const saved = await todoStore.deleteTodo(id)
    if (!saved) uiStore.addToast(t('todo.saveFailed'), 'error')
  } finally { pendingIds.value.delete(id) }
}
useSearchReveal('detailed', async (hit, isCurrent) => { await todoStore.fetchTodos(hit.record_id);if(!isCurrent())return;clearFilters();archived.value=!!todoStore.todos.find(n=>n.id===hit.record_id)?.archived })
</script>

<style scoped>
.note-drag-ghost { opacity: 0.3; }
.note-layout { display:grid; grid-template-columns:minmax(0,1fr); gap:6px; }
.note-layout[data-card-layout="grid"] { grid-template-columns:repeat(auto-fill,minmax(min(100%,22rem),1fr)); gap:10px; }
.note-layout[data-card-layout="compact"] { gap:3px; }
.note-layout[data-card-layout="grid"] :deep(.note-summary) { align-items:flex-start; flex-wrap:wrap; min-height:88px; }
.note-layout[data-card-layout="grid"] :deep(.note-content) { flex-basis:calc(100% - 2.5rem); }
.note-layout[data-card-layout="grid"] :deep(.note-actions) { margin-left:auto; }
.note-layout[data-card-layout="grid"] :deep(.note-preview) { white-space:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
.note-layout[data-card-layout="compact"] :deep(.note-card) { padding-block:5px; }
.note-layout[data-card-layout="compact"] :deep(.note-summary) { min-height:36px; }
.note-layout[data-card-layout="compact"] :deep(.note-preview) { display:none; }
</style>

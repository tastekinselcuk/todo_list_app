<template>
  <article ref="itemRef" :data-search-record="todo.id" :data-shared-editing="isEditing && canWrite" class="workspace-card note-card group/item relative w-full" :class="{ 'is-complete': todo.completed }" @click="onCardClick">
    <div class="note-summary">
      <button v-if="canWrite" type="button" class="note-drag-handle" :class="{ 'drag-handle':!mobileBuild && !disabled && !saving && !mediaBusy && !isOpen }" :disabled="disabled || saving || mediaBusy || isOpen" :aria-label="`${t('todo.dragToReorder')}: ${todo.title}`" :title="t('todo.reorderHint')" aria-keyshortcuts="ArrowUp ArrowDown" :aria-expanded="mobileBuild ? mobileReorderOpen : undefined" @click.stop="mobileBuild && (mobileReorderOpen = !mobileReorderOpen)" @keydown.up.stop.prevent="$emit('move', -1)" @keydown.down.stop.prevent="$emit('move', 1)"><GripVertical class="h-4 w-4" /></button>
      <div class="note-content">
        <button ref="openButtonRef" type="button" class="note-heading" :class="{ 'line-through':todo.completed }" :aria-label="`${t('todo.viewNote')}: ${todo.title}`" aria-haspopup="dialog" :aria-expanded="isOpen" :disabled="disabled || saving || mediaBusy" :title="todo.title" @click.stop="onCardClick()">{{ todo.title }}</button>
        <span v-if="todo.pinned" class="ml-2 text-[10px] text-primary">{{ t('notesPlus.pinned') }}</span>
        <p v-if="descriptionPreview" class="note-preview">{{ descriptionPreview }}</p>
      </div>
      <div class="note-actions" @click.stop>
        <button type="button" class="note-icon" :aria-label="t('common.copy')" :title="t('common.copy')" @click="copyNote"><Copy class="h-[15px] w-[15px]" /></button>
        <button v-if="canWrite && !isOpen" type="button" :disabled="disabled || saving" class="note-icon" :aria-label="t('todo.editTask')" :title="t('todo.editTask')" @click="startEdit"><Pencil class="h-[15px] w-[15px]" /></button>
        <button v-if="canWrite" type="button" :disabled="disabled || saving || mediaBusy" class="note-icon delete-action" :aria-label="t('todo.deleteTask')" :title="t('todo.deleteTask')" @click="$emit('delete')"><Trash2 class="h-[15px] w-[15px]" /></button>
      </div>
    </div>
    <div v-if="mobileBuild && mobileReorderOpen && canWrite && !isOpen" class="mobile-note-order" role="group" :aria-label="t('todo.dragToReorder')" @click.stop>
      <button type="button" :disabled="disabled || saving || mediaBusy" :aria-label="locale==='tr'?'Yukarı taşı':'Move up'" @click="$emit('move', -1)"><ChevronUp :size="19" />{{ locale==='tr'?'Yukarı':'Up' }}</button>
      <button type="button" :disabled="disabled || saving || mediaBusy" :aria-label="locale==='tr'?'Aşağı taşı':'Move down'" @click="$emit('move', 1)"><ChevronDown :size="19" />{{ locale==='tr'?'Aşağı':'Down' }}</button>
      <button type="button" :aria-label="t('common.close')" @click="mobileReorderOpen=false"><X :size="19" /></button>
    </div>
    <Teleport to="body">
      <dialog ref="editDialogRef" class="note-edit-dialog" :closedby="saving || mediaBusy || categorySaving ? 'none' : 'closerequest'" :aria-label="isEditing ? t('todo.editTask') : todo.title" @dblclick="event=>{if(isDialogBackdropDoubleClick(event))leaveEditing()}" @keydown.esc.stop.prevent="leaveEditing" @cancel.prevent="leaveEditing" @close="onEditDialogClosed">
            <form v-if="isOpen" class="note-edit-form" @submit.prevent="saveEdit">
              <div class="flex shrink-0 items-center justify-between gap-3">
                <span class="min-w-0 truncate text-xs font-medium" :class="isEditing ? 'text-muted-foreground' : 'text-foreground'" :title="isEditing ? undefined : todo.title">{{ isEditing ? t('todo.editTask') : todo.title }}</span>
                <button type="button" class="note-icon" :disabled="saving || mediaBusy || categorySaving" :aria-label="t('common.close')" @click="leaveEditing"><X class="h-4 w-4" /></button>
              </div>
              <template v-if="!isEditing">
                <div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 text-[11px] text-muted-foreground">
                  <span class="inline-flex min-w-0 max-w-full items-center gap-1.5"><span class="h-1.5 w-1.5 shrink-0 rounded-full" :style="{backgroundColor:color}" /><span class="truncate">{{ categoryName }}</span></span>
                  <time v-if="todo.createdAt" :datetime="todo.createdAt">{{ t('todo.createdOn',{date:formatDate(todo.createdAt)}) }}</time>
                </div>
                <div ref="readerRef" class="note-focused-reader" tabindex="0" role="region" :aria-label="todo.title">
                  <RichTextEditor key="reader" :checkable="canWrite && !saving && !disabled" @check-task="checkTask" :model-value="todo.description || ''" :disabled="true" />
                </div>
                <div v-if="canWrite" class="flex flex-wrap gap-3 text-xs text-muted-foreground">
                  <button type="button" :disabled="saving || disabled" @click="changeFlag('pinned')">{{ t(todo.pinned?'notesPlus.unpin':'notesPlus.pin') }}</button>
                  <button type="button" :disabled="saving || disabled" @click="changeFlag('archived')">{{ t(todo.archived?'notesPlus.unarchive':'notesPlus.archive') }}</button>
                  <button type="button" :disabled="saving || disabled" @click="loadHistory">{{ t('notesPlus.history') }}</button>
                </div>
                <div v-if="historyOpen && canWrite" class="max-h-32 overflow-auto text-xs">
                  <p v-if="!versions.length">{{ t('notesPlus.emptyHistory') }}</p>
                  <button v-for="v in versions" :key="v.version" type="button" class="flex gap-3 py-2 w-full hover:bg-muted" @click="restoreVersion(v)">
                    <time>{{ new Date(v.saved_at).toLocaleString(locale) }}</time><span class="flex-1 truncate text-left">{{ v.title }}</span><span>{{ t('notesPlus.restoreDraft') }}</span>
                  </button>
                </div>
                <footer class="flex flex-wrap shrink-0 justify-end gap-1.5 border-t border-border/30 pt-3">
                  <button v-if="canWrite" type="button" :disabled="disabled" class="mr-auto inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground disabled:opacity-40" :aria-label="t('todo.toggleCompletion')" :aria-pressed="todo.completed" @click="$emit('toggle')"><Check class="h-3.5 w-3.5" />{{ t(todo.completed ? 'todo.markIncomplete' : 'todo.markComplete') }}</button>
                  <button type="button" class="h-8 rounded-lg px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground" @click="copyNote"><Copy class="mr-1.5 inline h-3.5 w-3.5" />{{ t('common.copy') }}</button>
                  <button v-if="canWrite" type="button" :disabled="disabled" class="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-40" @click="startEdit"><Pencil class="h-3.5 w-3.5" />{{ t('common.edit') }}</button>
                </footer>
              </template>
              <template v-else>
               <div class="flex shrink-0 flex-wrap items-center gap-2">
                <input ref="titleInputRef" v-model="editForm.title" type="text" required :maxlength="TODO_TITLE_MAX_LENGTH" :disabled="saving || categorySaving || !!pendingDraft" :aria-label="t('todo.title')" class="note-input h-9 min-w-36 flex-1" />
                <CustomSelect :model-value="editForm.categoryId ?? ''" @update:model-value="editForm.categoryId=$event || null" :options="categoryOptions" :disabled="saving || mediaBusy || categorySaving" :action-label="t('todo.addNewCategory')" @action="categoryOpen=true" popover :aria-label="t('todo.category')" size="sm" class="w-40 min-w-0" />
              </div>
              <CategoryModal :open="categoryOpen" @update:open="categoryOpen=$event" @created="editForm.categoryId=$event" @busy-change="categorySaving=$event" />
              <div class="flex gap-2 items-center text-xs flex-wrap">
                <span role="status" class="text-muted-foreground">{{ draftStatus && t('notesPlus.'+draftStatus) }}</span>
                <button v-if="pendingDraft" type="button" class="text-primary" @click="recover">{{ t('notesPlus.recover') }}</button>
                <button v-if="pendingDraft" type="button" @click="discard">{{ t('notesPlus.discard') }}</button>
              </div>
              <RichTextEditor :fit-height="true" key="writer" @source-change="sourceMode=$event" v-model="editForm.description" :disabled="saving || categorySaving || !!pendingDraft" :placeholder="t('todo.descriptionPlaceholder')" @busy-change="mediaBusy=$event" />
              <div v-if="editConflict" role="alert" class="shrink-0 rounded-xl border border-border/50 bg-muted/30 p-3 text-xs">
                <p class="text-muted-foreground">{{ t('sharing.conflict') }}</p>
                <details v-if="draftRefreshed" class="mt-2">
                  <summary>{{ t('notesPlus.current') }} · {{ todo.title }}</summary>
                  <p class="max-h-28 overflow-auto whitespace-pre-wrap">{{ descriptionText(todo.description || '') }}</p>
                </details>
                <button type="button" :disabled="saving" class="mt-2 font-medium text-primary" @click="refreshDraftVersion">{{ t('sharing.refreshDraft') }}</button>
              </div>
              <div v-show="!sourceMode" class="flex shrink-0 justify-end gap-1.5 border-t border-border/30 pt-3">
                <button type="button" :disabled="saving || mediaBusy || categorySaving" class="h-8 rounded-lg px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground disabled:opacity-40" @click="cancelEdit">{{ t('common.cancel') }}</button>
                <button type="submit" :disabled="saving || mediaBusy || categorySaving || !isFormChanged || !!pendingDraft || (editConflict && !draftRefreshed) || !editForm.title.trim()" class="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-40"><Loader2 v-if="saving" class="h-3 w-3 animate-spin motion-reduce:animate-none" />{{ t('todo.saveChanges') }}</button>
               </div>
              </template>
            </form>
      </dialog>
    </Teleport>
  </article>
</template>
<script setup lang="ts">
import { useModuleAccess } from '@/lib/workspaceScope'
import { ref, watch, computed, nextTick, defineAsyncComponent, onBeforeUnmount, onActivated, onDeactivated } from 'vue'
import { Check, GripVertical, Trash2, Pencil, Copy, Loader2, X, ChevronUp, ChevronDown } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import type { Todo } from '@/features/todos/stores/todo'
import { useTodoStore, TODO_TITLE_MAX_LENGTH } from '@/features/todos/stores/todo'
import { useUIStore } from '@/stores/ui'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import CategoryModal from './CategoryModal.vue'
import { isDialogBackdropDoubleClick } from '@/lib/utils'
const RichTextEditor = defineAsyncComponent(() => import('./RichTextEditor.vue'))

const { canWrite } = useModuleAccess('detailed')

const PREVIEW_MAX_CHARS = 160

const props = defineProps<{
  todo: Todo
  color: string
  categoryName: string
  disabled?: boolean
}>()

defineEmits<{
  toggle: []
  delete: []
  move: [direction: number]
}>()

const { t, locale } = useI18n()
const todoStore = useTodoStore()
const uiStore = useUIStore()

const itemRef = ref<HTMLElement | null>(null)
const openButtonRef = ref<HTMLButtonElement | null>(null), readerRef = ref<HTMLElement | null>(null)
const titleInputRef = ref<HTMLInputElement | null>(null)
const editDialogRef=ref<HTMLDialogElement|null>(null)
let dialogEpoch=0,dialogDisposed=false,moduleActive=true
let scrollLock:{body:string;root:string;gutter:string}|null=null
function releaseEditorScroll(){
  if(!scrollLock)return
  document.body.style.overflow=scrollLock.body
  document.documentElement.style.overflow=scrollLock.root
  document.documentElement.style.scrollbarGutter=scrollLock.gutter
  scrollLock=null
}
function closeEditorDialog(){editDialogRef.value?.close();releaseEditorScroll()}
function leaveEditing(){closeEdit()}
function onEditDialogClosed(){if(!editDialogRef.value?.open){releaseEditorScroll();isOpen.value=false;isEditing.value=false;categoryOpen.value=false;categorySaving.value=false}}
onBeforeUnmount(()=>{dialogDisposed=true;dialogEpoch++;closeEditorDialog()})
onActivated(()=>{moduleActive=true})
onDeactivated(()=>{editForm.value={...props.todo};editConflict.value=false;draftRefreshed.value=false;moduleActive=false;dialogEpoch++;isEditing.value=false;isOpen.value=false;categoryOpen.value=false;categorySaving.value=false;closeEditorDialog()})

const isOpen = ref(false), isEditing = ref(false)
const mobileBuild = import.meta.env.MODE === 'mobile', mobileReorderOpen = ref(false)
const categoryOpen=ref(false),categorySaving=ref(false)
const editConflict = ref(false), draftRefreshed = ref(false), saving = ref(false), mediaBusy = ref(false)
const editForm = ref<Todo>({ ...props.todo })

type Revision={title:string;description:string;category_id:string|null;note_tags:string[];version:number;saved_at:string}
const historyOpen=ref(false),versions=ref<Revision[]>([])
async function loadHistory(){
 if(!canWrite.value || saving.value)return
 if(historyOpen.value){historyOpen.value=false;return}
 try{
  versions.value=await todoStore.history(props.todo.id)
  historyOpen.value=true
 }catch{uiStore.addToast(t('notesPlus.historyError'),'error')}
}
function restoreVersion(v:Revision){
 if(!canWrite.value || saving.value)return
 startEdit()
 if(!isEditing.value || pendingDraft.value)return
 editForm.value={...props.todo,title:v.title,description:v.description,
  categoryId:todoStore.categories.some(c=>c.id===v.category_id)?v.category_id:null}
 historyOpen.value=false
}
async function saveQuickChange(changes:Partial<Todo>){
 if(!canWrite.value || saving.value || props.disabled || isEditing.value || !isOpen.value)return
 saving.value=true
 try{
   const ok=await todoStore.updateTodo({...props.todo,...changes})
   if(!ok){
     const conflict=todoStore.error?.includes('SHARING_CONFLICT')
     uiStore.addToast(t(conflict?'sharing.conflict':'todo.saveFailed'),'error')
     if(conflict)await todoStore.fetchTodos()
   }
 }finally{saving.value=false}
}
function checkTask(description:string){return saveQuickChange({description})}
function changeFlag(key:'pinned'|'archived'){return saveQuickChange({[key]:!props.todo[key]})}

const sourceMode=ref(false)
const pendingDraft=ref<Partial<Todo>|null>(),draftStatus=ref('')
function discard(){
 todoStore.draftStore?.clear(props.todo.id)
 pendingDraft.value=null;draftStatus.value=''
}
function recover(){
 const d=pendingDraft.value
 if(!d || !canWrite.value)return
 pendingDraft.value=null
 editForm.value={...props.todo,title:d.title!,description:d.description!,categoryId:d.categoryId??null,version:d.version}
 editConflict.value=d.version!==props.todo.version
 draftRefreshed.value=false
}
watch(editForm,draft=>{
 if(!isEditing.value || !canWrite.value || saving.value || pendingDraft.value || !todoStore.draftStore)return
 draftStatus.value='saving'
 const ok=todoStore.draftStore.save(props.todo.id,draft)
 void nextTick(()=>{draftStatus.value=ok?'saved':'draftError'})
},{deep:true,flush:'sync'})
const isFormChanged = computed(() => JSON.stringify(editForm.value) !== JSON.stringify(props.todo))

/** Text-only preview: strip images/media; empty when description is image-only. */
const descriptionPreview = computed(() => {
  const html = props.todo.description
  if (!html?.trim()) return ''

  try {
    const text = descriptionText(html)
    if (!text) return ''
    if (text.length <= PREVIEW_MAX_CHARS) return text
    return `${text.slice(0, PREVIEW_MAX_CHARS).trimEnd()}…`
  } catch {
    const stripped = html
      .replace(/<img[\s\S]*?>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (!stripped) return ''
    if (stripped.length <= PREVIEW_MAX_CHARS) return stripped
    return `${stripped.slice(0, PREVIEW_MAX_CHARS).trimEnd()}…`
  }
})

const categoryOptions = computed(() => [{ value: '', label: t('todo.uncategorized') }, ...todoStore.categories.map(cat => ({ value: cat.id, label: cat.name }))])

watch([isOpen,isEditing], async ([open]) => {
  const epoch=++dialogEpoch
  if(!open){
    closeEditorDialog();await nextTick()
    if(!dialogDisposed && moduleActive && !isOpen.value && openButtonRef.value?.isConnected)openButtonRef.value.focus({preventScroll:true})
    return
  }
  await nextTick()
  if(dialogDisposed || !moduleActive || epoch!==dialogEpoch || !isOpen.value || !editDialogRef.value)return
  if(!editDialogRef.value.open){
    scrollLock={body:document.body.style.overflow,root:document.documentElement.style.overflow,gutter:document.documentElement.style.scrollbarGutter}
    document.body.style.overflow='hidden';document.documentElement.style.overflow='hidden'
    document.documentElement.style.scrollbarGutter='stable'
    try{editDialogRef.value.showModal()}catch{releaseEditorScroll();isOpen.value=false;isEditing.value=false;return}
  }
  ;(isEditing.value?titleInputRef.value:readerRef.value)?.focus({preventScroll:true})
})
watch(canWrite,writable=>{if(!writable){isEditing.value=false;categoryOpen.value=false;categorySaving.value=false}})
watch(isEditing,editing=>{if(!editing){categoryOpen.value=false;sourceMode.value=false;mediaBusy.value=false}})

watch(() => props.todo, (newTodo) => {
  if (!isEditing.value) {
    editForm.value = { ...newTodo }
  } else if (newTodo.version !== editForm.value.version) {
    editConflict.value = true
    draftRefreshed.value = false
  }
}, { deep: true })

const onCardClick = (event?: MouseEvent) => {
  if (props.disabled || saving.value || mediaBusy.value || isOpen.value) return
  if (event) {
    const target = event.target as HTMLElement | null
    if (target?.closest?.('button,a,input,textarea,select,label,summary,dialog,img,.note-image-node,[role="button"],[role="checkbox"],[role="switch"],[contenteditable="true"]')) return
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && (itemRef.value?.contains(selection.anchorNode) || itemRef.value?.contains(selection.focusNode))) return
  }
  isOpen.value = true
}

const startEdit = () => {
  if(!canWrite.value || props.disabled || saving.value || mediaBusy.value)return
  editForm.value={...props.todo}
  editConflict.value=false;draftRefreshed.value=false
  pendingDraft.value=todoStore.draftStore?.read(props.todo.id)
  isOpen.value=true;isEditing.value=true
  draftStatus.value=''
}

const closeEdit = () => {
  if (saving.value || mediaBusy.value || categorySaving.value) return
  isEditing.value=false;isOpen.value = false
}

const cancelEdit = () => {
  if (saving.value || mediaBusy.value || categorySaving.value) return
  isEditing.value=false;discard()
  editForm.value = { ...props.todo }
  editConflict.value = false; draftRefreshed.value = false
}

const saveEdit = async () => {
  if (!canWrite.value || !isEditing.value || pendingDraft.value || (editConflict.value && !draftRefreshed.value)) return
  if (saving.value || mediaBusy.value || categorySaving.value || !editForm.value.title.trim()) return
  if(editForm.value.title.trim().length>TODO_TITLE_MAX_LENGTH && editForm.value.title.trim()!==props.todo.title.trim()){
    uiStore.addToast(t('todo.titleTooLong',{count:TODO_TITLE_MAX_LENGTH}), 'error');return
  }
  saving.value = true
  let saved = false
  try { saved = await todoStore.updateTodo({ ...editForm.value, title: editForm.value.title.trim(), completed: props.todo.completed }) } finally { saving.value = false }
  if (!saved) {
    draftRefreshed.value=false
    editConflict.value = Boolean(todoStore.error?.includes('SHARING_CONFLICT'))
    if (!editConflict.value) uiStore.addToast(t('todo.saveFailed'), 'error')
    return
  }
  editConflict.value = false; draftRefreshed.value = false
  uiStore.addToast(t('todo.taskUpdated') || 'Görev güncellendi', 'info')
  isEditing.value=false;discard()
  editForm.value={...(todoStore.todos.find(note=>note.id===props.todo.id) || props.todo)}
}
const refreshDraftVersion = async () => {
  if (!await todoStore.fetchTodos()) return
  const latest = todoStore.todos.find(todo => todo.id === props.todo.id)
  if (!latest) return
  editForm.value={...latest,title:editForm.value.title,description:editForm.value.description,categoryId:editForm.value.categoryId}
  draftRefreshed.value = true
  uiStore.addToast(t('sharing.draftReady'), 'info')
}

async function copyNote(){
  try{
    await (typeof window!=='undefined'&&(window as Window&{Capacitor?:{isNativePlatform?:()=>boolean}}).Capacitor?.isNativePlatform?.()===true?(await import('@/lib/mobileTransfer')).copyText([props.todo.title,descriptionText(props.todo.description)].filter(Boolean).join('\n\n')):navigator.clipboard.writeText([props.todo.title,descriptionText(props.todo.description)].filter(Boolean).join('\n\n')))
    uiStore.addToast(t('todo.noteCopied'),'success')
  }catch{uiStore.addToast(t('todo.copyFailed'),'error')}
}
function descriptionText(html:string){
  const doc=new DOMParser().parseFromString(html,'text/html')
  doc.querySelectorAll('img,svg,script,style').forEach(el=>el.remove())
  doc.querySelectorAll('p,li,h1,h2,h3,tr,summary').forEach(el=>el.append(doc.createTextNode(' ')))
  return (doc.body.textContent || '').replace(/\s+/g,' ').trim()
}

// Utils
const formatDate = (date: string | null) => date ? new Date(date).toLocaleDateString(locale.value, { day: 'numeric', month: 'short', ...(new Date(date).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }) : ''
</script>

<style scoped>

.note-card {
  --note-surface: hsl(var(--card));
  padding:10px 12px; background:var(--workspace-surface); cursor:pointer;
}
.note-card.is-complete {
  --note-surface: color-mix(in srgb, hsl(var(--card)) 70%, hsl(var(--muted)));
  background:var(--note-surface);
}
/* Mix from the card surface instead of revealing the canvas through a translucent
   muted background. This keeps the highlight consistent across theme palettes. */
.note-card:hover,.note-card:focus-within {
  background:color-mix(in srgb, var(--note-surface) 95%, hsl(var(--foreground)));
  border-color:color-mix(in srgb, hsl(var(--border)) 80%, hsl(var(--foreground)));
}
.note-card.is-complete .note-heading { color:color-mix(in srgb, hsl(var(--foreground)) 80%, hsl(var(--muted-foreground))); }
.note-summary { display:flex; align-items:center; gap:13px; min-height:44px; }
.note-drag-handle { display:inline-flex; flex-shrink:0; align-items:center; justify-content:center; width:1.25rem; height:2.25rem; margin-inline:-.25rem; border-radius:.375rem; color:hsl(var(--muted-foreground)/.45); cursor:grab; touch-action:none; }
.note-drag-handle:hover:not(:disabled) { color:hsl(var(--foreground)); background:hsl(var(--muted)/.6); }
.note-drag-handle:active:not(:disabled) { cursor:grabbing; }
.note-drag-handle:disabled { cursor:default; opacity:.4; }
.note-content { flex:1; min-width:0; }
.note-heading { display:block; width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-align:left; font-size:13px; font-weight:400; line-height:20px; }
.note-preview { margin-top:3px; font-size:12px; line-height:17px; color:color-mix(in srgb, hsl(var(--muted-foreground)) 60%, hsl(var(--foreground))); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.note-actions { display:flex; align-items:center; gap:2px; flex-shrink:0; }
.note-icon { @apply inline-flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:opacity-40; }
.delete-action:hover { @apply bg-destructive/10 text-destructive; }
.note-edit-button { @apply inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:opacity-40; }
.note-focused-reader { flex:1; min-height:0; min-width:0; overflow:auto; overscroll-behavior:contain; border:1px solid hsl(var(--border)/.5); border-radius:12px; padding:14px; }
.note-focused-reader:focus-visible { outline:2px solid hsl(var(--primary)/.3); outline-offset:2px; }
.note-input { @apply rounded-xl border border-border/60 bg-background/60 px-3 text-xs text-foreground transition-colors placeholder:text-muted-foreground/60 focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/10 disabled:opacity-50; }
.note-card button:focus-visible { outline:2px solid hsl(var(--primary)/.3); outline-offset:2px; }
@media(max-width:639px){.note-summary{gap:10px}.note-icon{width:26px;height:28px}}
@media(prefers-reduced-motion:reduce){.note-card,.note-icon{transition:none}}
</style>

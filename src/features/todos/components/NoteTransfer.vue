<template>
  <Teleport to="body">
    <dialog
      ref="dialogRef"
      class="transfer-dialog fixed inset-0 m-auto max-h-[86dvh] w-[calc(100%-2rem)] max-w-2xl overflow-hidden rounded-[22px] border border-border/70 bg-card p-0 text-foreground shadow-2xl"
      :aria-labelledby="titleId"
      :closedby="busy ? 'none' : 'closerequest'"
      @cancel.prevent="close"
      @click="onBackdropClick"
      @close="onDialogClosed"
    >
      <div class="flex max-h-[86dvh] flex-col">
        <!-- Header -->
        <header class="flex shrink-0 items-start justify-between gap-3 border-b border-border/45 px-5 py-4">
          <div class="flex min-w-0 items-center gap-3">
            <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-primary/15 bg-primary/10 text-primary">
              <ArrowRightLeft class="h-4 w-4" />
            </div>
            <div class="min-w-0">
              <h2 :id="titleId" class="truncate text-sm font-semibold text-foreground">{{ t('notesPlus.transfer') }}</h2>
              <p class="mt-0.5 truncate text-xs text-muted-foreground">{{ t('notesPlus.transferSubtitle', { count: notes.length }) }}</p>
            </div>
          </div>
          <button
            type="button"
            :disabled="busy"
            class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground disabled:opacity-40"
            :aria-label="t('common.close')"
            @click="close"
          >
            <X class="h-4 w-4" />
          </button>
        </header>

        <!-- Segmented Tabs -->
        <div v-if="canWrite" class="shrink-0 px-5 pt-4">
          <div role="tablist" class="grid grid-cols-2 gap-1 rounded-xl border border-border/55 bg-muted/40 p-1">
            <button
              type="button"
              role="tab"
              :aria-selected="activeTab === 'export'"
              :disabled="busy"
              class="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-all"
              :class="activeTab === 'export'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'"
              @click="activeTab = 'export'"
            >
              <Download class="h-3.5 w-3.5" />
              <span>{{ t('notesPlus.exportTab') }}</span>
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="activeTab === 'import'"
              :disabled="busy"
              class="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-all"
              :class="activeTab === 'import'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'"
              @click="activeTab = 'import'"
            >
              <Upload class="h-3.5 w-3.5" />
              <span>{{ t('notesPlus.importTab') }}</span>
            </button>
          </div>
        </div>

        <!-- Scrollable Body -->
        <div class="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <!-- EXPORT TAB -->
          <div v-if="activeTab === 'export' || !canWrite" role="tabpanel" class="space-y-2.5">
            <p v-if="!notes.length" class="rounded-xl border border-dashed border-border/60 bg-muted/20 px-4 py-6 text-center text-xs text-muted-foreground">
              {{ t('notesPlus.noNotesToExport') }}
            </p>

            <button
              type="button"
              :disabled="!notes.length || busy"
              class="group flex w-full items-center gap-3.5 rounded-2xl border border-border/60 bg-background/60 p-3.5 text-left transition-all hover:border-primary/35 hover:bg-muted/35 disabled:cursor-not-allowed disabled:opacity-50"
              @click="download('html')"
            >
              <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <FileJson class="h-5 w-5" />
              </div>
              <div class="min-w-0 flex-1">
                <p class="text-xs font-semibold text-foreground">{{ t('notesPlus.exportHtmlJsonTitle') }}</p>
                <p class="mt-0.5 text-[11px] text-muted-foreground">{{ t('notesPlus.exportHtmlJsonDesc') }}</p>
              </div>
              <Download class="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-y-0.5 group-hover:text-primary" />
            </button>

            <button
              type="button"
              :disabled="!notes.length || busy"
              class="group flex w-full items-center gap-3.5 rounded-2xl border border-border/60 bg-background/60 p-3.5 text-left transition-all hover:border-primary/35 hover:bg-muted/35 disabled:cursor-not-allowed disabled:opacity-50"
              @click="download('json')"
            >
              <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground/80">
                <Braces class="h-5 w-5" />
              </div>
              <div class="min-w-0 flex-1">
                <p class="text-xs font-semibold text-foreground">{{ t('notesPlus.exportJsonTitle') }}</p>
                <p class="mt-0.5 text-[11px] text-muted-foreground">{{ t('notesPlus.exportJsonDesc') }}</p>
              </div>
              <Download class="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-y-0.5 group-hover:text-primary" />
            </button>

            <button
              type="button"
              :disabled="!notes.length || busy"
              class="group flex w-full items-center gap-3.5 rounded-2xl border border-border/60 bg-background/60 p-3.5 text-left transition-all hover:border-primary/35 hover:bg-muted/35 disabled:cursor-not-allowed disabled:opacity-50"
              @click="download('page')"
            >
              <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground/80">
                <FileCode2 class="h-5 w-5" />
              </div>
              <div class="min-w-0 flex-1">
                <p class="text-xs font-semibold text-foreground">{{ t('notesPlus.exportPageTitle') }}</p>
                <p class="mt-0.5 text-[11px] text-muted-foreground">{{ t('notesPlus.exportPageDesc') }}</p>
              </div>
              <Download class="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-y-0.5 group-hover:text-primary" />
            </button>
            <p v-if="exportError" role="alert" class="text-xs text-destructive">{{ t('common.exportFailed') }}</p>
          </div>

          <!-- IMPORT TAB -->
          <div v-else role="tabpanel" class="space-y-4">
            <!-- Drag & Drop Zone -->
            <label
              class="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed px-4 py-5 text-center transition-colors"
              :class="[
                isDragging ? 'border-primary bg-primary/10 text-primary' : 'border-border/70 bg-muted/20 hover:border-primary/40 hover:bg-muted/35',
                busy ? 'pointer-events-none opacity-60' : '',
              ]"
              @dragover.prevent="isDragging = true"
              @dragleave.prevent="isDragging = false"
              @drop.prevent="onDropFile"
            >
              <input
                type="file"
                accept=".json,application/json"
                :aria-label="t('notesPlus.openFile')"
                :disabled="busy"
                class="sr-only"
                @change="readFile"
              />
              <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-card text-muted-foreground shadow-xs border border-border/50">
                <Upload class="h-4 w-4" />
              </div>
              <p class="text-xs font-medium text-foreground">{{ t('notesPlus.dropJsonTitle') }}</p>
              <p class="text-[11px] text-muted-foreground">{{ t('notesPlus.dropJsonHint') }}</p>
            </label>

            <!-- JSON Paste Area -->
            <div class="space-y-1.5">
              <div class="flex items-center justify-between gap-2 text-xs">
                <span class="font-medium text-muted-foreground">{{ t('notesPlus.pasteJson') }}</span>
                <button
                  type="button"
                  :disabled="busy"
                  class="text-[11px] font-medium text-primary hover:underline disabled:opacity-50"
                  @click="fillExample"
                >
                  {{ t('notesPlus.loadExample') }}
                </button>
              </div>
              <textarea
                v-model="source"
                :disabled="busy"
                rows="4"
                :aria-label="t('notesPlus.import')"
                :placeholder="example"
                class="w-full resize-y rounded-xl border border-border/60 bg-background/70 p-3 font-mono text-[11px] leading-relaxed text-foreground outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-primary/50 focus:ring-2 focus:ring-primary/15 disabled:opacity-50"
                @input="rows = []"
              />
              <div class="flex justify-end">
                <button
                  type="button"
                  :disabled="busy || !source.trim()"
                  class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border/70 bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted/60 disabled:opacity-45"
                  @click="preview"
                >
                  <span>{{ t('noteSource.preview') }}</span>
                </button>
              </div>
            </div>

            <!-- Preview Summary & Rows -->
            <div v-if="rows.length" class="space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/50 bg-muted/25 px-3 py-2 text-[11px]">
                <div class="flex flex-wrap items-center gap-2">
                  <span v-if="validCount" class="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300 tabular-nums">
                    <span class="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    {{ validCount }} {{ t('notesPlus.valid') }}
                  </span>
                  <span v-if="duplicateCount" class="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-300 tabular-nums">
                    <span class="h-1.5 w-1.5 rounded-full bg-amber-500" />
                    {{ duplicateCount }} {{ t('notesPlus.duplicate') }}
                  </span>
                  <span v-if="invalidCount" class="inline-flex items-center gap-1 font-medium text-rose-600 dark:text-rose-400 tabular-nums">
                    <span class="h-1.5 w-1.5 rounded-full bg-rose-500" />
                    {{ invalidCount }} {{ t('notesPlus.invalidRow') }}
                  </span>
                </div>
                <label v-if="selectableRows.length" class="inline-flex cursor-pointer items-center gap-1.5 font-medium text-foreground">
                  <input
                    type="checkbox"
                    :checked="allSelected"
                    :disabled="busy"
                    class="rounded border-border accent-primary"
                    @change="toggleSelectAll(($event.target as HTMLInputElement).checked)"
                  />
                  <span>{{ t('notesPlus.selectAll') }}</span>
                </label>
              </div>

              <div class="max-h-60 space-y-2 overflow-y-auto pr-0.5">
                <fieldset
                  v-for="(row, i) in rows"
                  :key="i"
                  :disabled="busy || row.done || !row.valid"
                  class="space-y-2 rounded-xl border border-border/55 bg-background/60 p-3 text-xs disabled:opacity-70"
                >
                  <div class="flex flex-wrap items-start justify-between gap-2">
                    <label class="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                      <input
                        v-model="row.selected"
                        type="checkbox"
                        class="mt-0.5 shrink-0 rounded border-border accent-primary"
                      />
                      <span class="min-w-0 space-y-1">
                        <span class="block truncate font-semibold text-foreground">{{ row.title }}</span>
                        <span class="flex flex-wrap items-center gap-1.5">
                          <span class="rounded-md bg-muted/75 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            {{ row.category || t('todo.uncategorized') }}
                          </span>
                        </span>
                      </span>
                    </label>

                    <div class="flex shrink-0 items-center gap-2">
                      <span
                        role="status"
                        class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        :class="statusBadgeClass(row.status)"
                      >
                        {{ t('notesPlus.' + row.status) }}
                      </span>
                      <select
                        v-if="row.target"
                        v-model="row.mode"
                        :aria-label="row.title"
                        class="h-7 rounded-lg border border-border/70 bg-card px-2 text-[11px] text-foreground outline-none focus:border-primary/50"
                        @change="row.confirmed = false; row.selected = row.mode !== 'skip'"
                      >
                        <option v-for="mode in ['skip', 'merge', 'replace']" :key="mode" :value="mode">{{ t('notesPlus.' + mode) }}</option>
                      </select>
                    </div>
                  </div>

                  <div v-if="(row.mode === 'replace') || (row.valid && row.changes)" class="flex flex-wrap items-center gap-3 pl-6 text-[11px] text-muted-foreground">
                    <label v-if="row.mode === 'replace'" class="inline-flex cursor-pointer items-center gap-1.5 text-amber-700 dark:text-amber-300">
                      <input v-model="row.confirmed" type="checkbox" class="rounded border-border accent-amber-600" />
                      <span>{{ t('notesPlus.confirm') }}</span>
                    </label>
                    <label v-if="row.valid && row.changes" class="inline-flex cursor-pointer items-center gap-1.5">
                      <input v-model="row.reviewed" type="checkbox" class="rounded border-border accent-primary" />
                      <span>{{ t('noteSource.accept') }}</span>
                    </label>
                  </div>

                  <details v-if="row.html" class="pl-6 text-[11px] text-muted-foreground">
                    <summary class="cursor-pointer select-none hover:text-foreground">{{ t('noteSource.preview') }}</summary>
                    <pre class="mt-1.5 max-h-28 overflow-auto whitespace-pre-wrap rounded-lg border border-border/50 bg-muted/30 p-2 font-mono text-[10px] text-foreground/85">{{ row.html }}</pre>
                  </details>
                </fieldset>
              </div>
            </div>
          </div>

          <p v-if="message" role="alert" class="rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {{ t('notesPlus.' + message) }}
          </p>
        </div>

        <!-- Sticky Footer -->
        <footer class="flex shrink-0 items-center justify-end gap-2 border-t border-border/45 bg-muted/15 px-5 py-3">
          <button
            type="button"
            :disabled="busy"
            class="h-9 rounded-xl px-4 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground disabled:opacity-45"
            @click="close"
          >
            {{ activeTab === 'import' && canWrite ? t('common.cancel') : t('common.close') }}
          </button>
          <button
            v-if="activeTab === 'import' && canWrite && rows.length"
            type="button"
            :disabled="busy || !readyToImportCount"
            class="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-2xs transition-opacity hover:opacity-90 disabled:opacity-45"
            @click="commit"
          >
            <Loader2 v-if="busy" class="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
            <span>{{ t('notesPlus.import') }}<template v-if="readyToImportCount"> ({{ readyToImportCount }})</template></span>
          </button>
        </footer>
      </div>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, getCurrentInstance, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowRightLeft, Braces, Download, FileCode2, FileJson, Loader2, Upload, X } from 'lucide-vue-next'
import { getSchema } from '@tiptap/core'
import { DOMParser } from '@tiptap/pm/model'
import { createNoteExtensions } from '@/lib/noteEditor'
import { sanitizeNoteHtml } from '@/lib/noteContent'
import { inspectSource, exportSource, type Format } from '@/lib/noteSource'
import { useModuleAccess } from '@/lib/workspaceScope'
import { useTodoStore, TODO_TITLE_MAX_LENGTH, type Todo } from '../stores/todo'

const props = withDefaults(defineProps<{ notes: Todo[]; open?: boolean }>(), { open: true })
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const store = useTodoStore()
const { canWrite } = useModuleAccess('detailed')
const { t } = useI18n()
const titleId = `note-transfer-title-${getCurrentInstance()?.uid ?? 0}`
const schema = getSchema(createNoteExtensions())

const dialogRef = ref<HTMLDialogElement | null>(null)
const activeTab = ref<'export' | 'import'>(!canWrite.value || props.notes.length ? 'export' : 'import')
const isDragging = ref(false)
const example = JSON.stringify([{ title: 'Note', category: 'Work', document: '<p>…</p>' }], null, 2)
const source = ref('')
const busy = ref(false)
const message = ref('')
const exportError = ref(false)
let transferEpoch=0

interface Row {
  changes?: boolean
  reviewed?: boolean
  title: string
  category: string
  tags: string[]
  html: string
  target?: Todo
  selected: boolean
  valid: boolean
  done: boolean
  confirmed: boolean
  mode: string
  status: string
}
const rows = ref<Row[]>([])
const key = (title: string) => title.trim().normalize().toLowerCase()

let scrollLock: { body: string; root: string } | null = null
function releaseScrollLock() {
  if (!scrollLock || typeof document === 'undefined') return
  document.body.style.overflow = scrollLock.body
  document.documentElement.style.overflow = scrollLock.root
  scrollLock = null
}

function showDialog() {
  const el = dialogRef.value
  if (!el || el.open) return
  if (typeof document !== 'undefined' && !scrollLock) {
    scrollLock = { body: document.body.style.overflow, root: document.documentElement.style.overflow }
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
  }
  try {
    el.showModal()
  } catch {
    releaseScrollLock()
  }
}

watch(
  () => props.open,
  async (isOpen) => {
    await nextTick()
    if (isOpen) showDialog()
    else {
      transferEpoch++
      dialogRef.value?.close()
      releaseScrollLock()
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  transferEpoch++
  dialogRef.value?.close()
  releaseScrollLock()
})

function close() {
  if (busy.value) return
  dialogRef.value?.close()
  releaseScrollLock()
  emit('update:open', false)
}

function onDialogClosed() {
  releaseScrollLock()
  emit('update:open', false)
}

function onBackdropClick(event: MouseEvent) {
  if (event.target === dialogRef.value && !busy.value) close()
}

const selectableRows = computed(() => rows.value.filter((row) => row.valid && !row.done && row.mode !== 'skip'))
const allSelected = computed(() => selectableRows.value.length > 0 && selectableRows.value.every((row) => row.selected))
const validCount = computed(() => rows.value.filter((row) => row.valid && !row.target).length)
const duplicateCount = computed(() => rows.value.filter((row) => Boolean(row.target)).length)
const invalidCount = computed(() => rows.value.filter((row) => !row.valid).length)
const readyToImportCount = computed(() => rows.value.filter((row) => row.selected && !row.done && row.valid && row.mode !== 'skip').length)

function toggleSelectAll(checked: boolean) {
  for (const row of selectableRows.value) row.selected = checked
}

function fillExample() {
  source.value = example
  rows.value = []
  message.value = ''
}

function statusBadgeClass(status: string) {
  if (status === 'valid' || status === 'imported') return 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
  if (status === 'duplicate' || status === 'reviewSource' || status === 'confirm' || status === 'stale') {
    return 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
  }
  if (status === 'already') return 'bg-muted text-muted-foreground'
  return 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
}

async function download(format: Format | 'page') {
  if(busy.value)return
  const epoch=transferEpoch
  busy.value=true;exportError.value=false
  try{
  const items = props.notes.map((note) => {
    const div = document.implementation.createHTMLDocument().createElement('div')
    div.innerHTML = sanitizeNoteHtml(note.description)
    const doc = DOMParser.fromSchema(schema).parse(div)
    return {
      title: note.title,
      category: store.categories.find((c) => c.id === note.categoryId)?.name || '',
      tags: note.tags || [],
      document: format === 'json' ? doc.toJSON() : exportSource(doc, 'html'),
    }
  })
  const save=(blob:Blob,filename:string):Promise<void>|void=>{
    if(epoch!==transferEpoch||!props.open)return
    if(typeof window!=='undefined'&&(window as Window&{Capacitor?:{isNativePlatform?:()=>boolean}}).Capacitor?.isNativePlatform?.()===true)return import('@/lib/mobileTransfer').then(({downloadBlob})=>downloadBlob(blob,filename,{isCurrent:()=>epoch===transferEpoch&&props.open}))
    const anchor=document.createElement('a');anchor.href=URL.createObjectURL(blob);anchor.download=filename;anchor.click();setTimeout(()=>URL.revokeObjectURL(anchor.href),1000)
    return
  }
  if (format === 'page') {
    const page = document.implementation.createHTMLDocument('Notes')
    const charset = page.createElement('meta')
    charset.setAttribute('charset', 'utf-8')
    page.head.prepend(charset)
    for (const item of items) {
      const article = page.createElement('article')
      const title = page.createElement('h1')
      const metadata = page.createElement('p')
      title.textContent = item.title
      metadata.textContent = [item.category, ...item.tags].filter(Boolean).join(' · ')
      article.append(title, metadata)
      const body = page.createElement('div')
      body.innerHTML = String(item.document)
      article.append(body)
      page.body.append(article)
    }
    await save(new Blob(['<!doctype html>', page.documentElement.outerHTML], { type: 'text/html' }), 'notes.html')
  } else {
    await save(new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' }), 'notes-' + format + '.json')
  }
  }catch{if(epoch===transferEpoch)exportError.value=true}
  finally{busy.value=false}
}

async function ingestFile(file: File) {
  rows.value = []
  source.value = ''
  message.value = ''
  try {
    if (file.size > 5 * 1024 * 1024) throw Error()
    source.value = await file.text()
    preview()
  } catch {
    message.value = 'importError'
  }
}

async function readFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  await ingestFile(file)
  input.value = ''
}

async function onDropFile(event: DragEvent) {
  isDragging.value = false
  if (busy.value) return
  const file = event.dataTransfer?.files?.[0]
  if (!file) return
  await ingestFile(file)
}

function preview() {
  if (busy.value || !canWrite.value) return
  message.value = ''
  rows.value = []
  try {
    if (source.value.length > 5242880) throw Error()
    const items = JSON.parse(source.value)
    if (!Array.isArray(items) || !items.length || items.length > 100) throw Error()
    const seen = new Set<string>()
    for (const item of items) {
      const title = typeof item?.title === 'string' ? item.title.trim() : ''
      const row: Row = {
        title: title || '—',
        category: '',
        tags: [],
        html: '',
        selected: false,
        valid: false,
        done: false,
        confirmed: false,
        mode: 'skip',
        status: 'invalidRow',
      }
      try {
        if (!title || title.length > TODO_TITLE_MAX_LENGTH || typeof (item.category ?? '') !== 'string') throw Error()
        row.category = (item.category ?? '').trim()
        if (item.tags !== undefined && (!Array.isArray(item.tags) || item.tags.length > 40 || item.tags.some((v: unknown) => typeof v !== 'string'))) throw Error()
        row.tags = [...new Set<string>((item.tags || []).map((v: string) => v.trim()).filter(Boolean))]
        const html = typeof item.document === 'string'
        const checked = inspectSource(schema, html ? item.document : JSON.stringify(item.document), html ? 'html' : 'json')
        row.html = exportSource(checked.doc, 'html')
        row.changes = checked.changed || !!checked.report.length
        if (checked.report.length) {
          row.status = 'reviewSource'
          throw Error()
        }
        const existing = store.todos.filter((n) => key(n.title) === key(title))
        if (seen.has(key(title)) || existing.length > 1) {
          row.status = 'ambiguous'
          throw Error()
        }
        seen.add(key(title))
        row.target = existing[0] ? { ...existing[0] } : undefined
        row.status = row.target ? 'duplicate' : row.changes ? 'reviewSource' : 'valid'
        row.selected = !row.target && !row.changes
        row.mode = row.target ? 'skip' : 'create'
        row.valid = true
      } catch {
        /* Invalid rows remain visible and disabled. */
      }
      rows.value.push(row)
    }
  } catch {
    message.value = 'importError'
  }
}

async function commit() {
  if (!canWrite.value || busy.value) return
  message.value = ''
  busy.value = true
  try {
    for (const row of rows.value) {
      if (!canWrite.value || !row.valid || row.done || !row.selected || row.mode === 'skip') continue
      if (row.changes && !row.reviewed) {
        row.status = 'reviewSource'
        continue
      }
      if (row.mode === 'replace' && !row.confirmed) {
        row.status = 'confirm'
        continue
      }
      const target = row.target
      const existing = store.todos.filter((n) => key(n.title) === key(row.title))
      if (existing.length !== (target ? 1 : 0) || existing[0]?.id !== target?.id || existing[0]?.version !== target?.version) {
        row.status = 'stale'
        continue
      }
      const bytes = new TextEncoder().encode(JSON.stringify([key(row.title), key(row.category), row.tags, row.html]))
      const token = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) => n.toString(16).padStart(2, '0')).join('')
      let categoryId = store.categories.find((c) => key(c.name) === key(row.category))?.id || null
      if (row.mode !== 'merge' && row.category && !categoryId) {
        if (!(await store.addCategory({ name: row.category, color: '#64748b', icon: 'folder' })).success) throw Error()
        categoryId = store.categories.find((c) => key(c.name) === key(row.category))?.id || null
        if (!categoryId) throw Error()
      }
      const merge = row.mode === 'merge' && target
      const changes = {
        title: row.title,
        categoryId: merge ? target.categoryId : categoryId,
        description: merge ? target.description + row.html : row.html,
        tags: merge ? [...new Set([...(target.tags || []), ...row.tags])] : row.tags,
      }
      const ok = target
        ? await store.updateTodo({ ...target, ...changes }, token)
        : (await store.addTodo({ ...changes, completed: false, dueDate: null, priority: 'low' }, token)).success
      if (!ok && !store.error?.includes('NOTE_ALREADY_IMPORTED')) {
        row.status = 'failed'
        throw Error()
      }
      row.done = true
      row.selected = false
      row.status = ok ? 'imported' : 'already'
    }
  } catch {
    message.value = 'failed'
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.transfer-dialog::backdrop {
  background: rgb(0 0 0 / 0.4);
  backdrop-filter: blur(2px);
}
</style>

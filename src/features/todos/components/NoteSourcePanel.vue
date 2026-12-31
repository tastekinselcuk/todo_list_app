<template>
  <div ref="dialog" role="region" class="source-panel" :aria-label="t('noteSource.title')" @keydown.stop="handleKey" @dblclick.stop>

    <section>
      <div class="flex flex-wrap items-center gap-1">
        <button type="button" :aria-pressed="visual" @click="preview">{{ t('noteSource.visual') }}</button>
        <button v-for="f in formats" :key="f" type="button" :aria-pressed="!visual && format===f" @click="switchFormat(f)">{{ f.toUpperCase() }}</button>
        <button type="button" class="ml-auto" @click="copy"><Copy :size="14"/>{{ t('noteSource.copy') }}</button>
      </div>
      <div class="flex flex-wrap gap-4 mt-3">
        <label v-for="mode in modes" :key="mode"><input type="radio" name="source-action" :checked="action===mode" @change="setAction(mode)" />{{ t('noteSource.'+mode) }}</label>
      </div>
    </section>
    <p v-if="status" role="status" class="px-4 pb-2" :class="status!=='copied' && 'text-destructive'">{{ t('noteSource.'+status) }}</p>
    <div class="source-body">
      <div v-if="visual && result" class="preview">
        <div v-if="warnings" class="report">
          <strong>{{ t('noteSource.changes') }}</strong>
          <ul><li v-for="entry in result.report" :key="entry">{{ entry }}</li></ul>
          <details><summary>{{ t('noteSource.compare') }}</summary>
            <div class="comparison">
              <pre v-for="(part,i) in comparison" :key="i">{{ part.before }}<mark>{{ part.delta }}</mark>{{ part.after }}</pre>
            </div>
          </details>
          <label><input v-model="accepted" type="checkbox" />{{ t('noteSource.accept') }}</label>
        </div>
        <EditorContent :editor="viewer" />
      </div>
      <Codemirror v-else :key="format" :model-value="draft" :extensions="extensions" :indent-with-tab="false"
        :style="{height:'100%',fontSize:'13px'}" @update:model-value="edit" />
    </div>
    <footer>
      <span class="mr-auto text-muted-foreground">{{ t('noteSource.draft') }}</span>
      <button type="button" @click="dismiss">{{ t('noteSource.cancel') }}</button>
      <button v-if="!visual" type="button" class="primary" @click="preview">{{ t('noteSource.preview') }}</button>
      <button v-else type="button" class="primary" :disabled="!result || (warnings && !accepted)" @click="apply">{{ t('noteSource.apply') }}</button>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { Copy } from 'lucide-vue-next'
import { Codemirror } from 'vue-codemirror'
import { EditorView } from '@codemirror/view'
import { oneDark } from '@codemirror/theme-one-dark'
import { html } from '@codemirror/lang-html'
import { json } from '@codemirror/lang-json'
import { EditorContent, useEditor, type Editor } from '@tiptap/vue-3'
import { skipTrailingNodeMeta } from '@tiptap/extensions'
import { createNoteExtensions } from '@/lib/noteEditor'
import { resolveNoteImage } from '@/lib/noteImages'
import { applySource, exportSource, inspectSource, type Format, type SourceAction } from '@/lib/noteSource'

const props = defineProps<{editor:Editor}>()
const emit = defineEmits<{close:[]}>()
const {t} = useI18n()
const dialog = ref<HTMLElement>()
const base = props.editor.state.doc
const formats = ['html','json'] as const
const modes = ['append','replace'] as const
const format = ref<Format>('html')
const action = ref<SourceAction>('replace')
const draft = ref(exportSource(base,'html'))
const result = shallowRef<ReturnType<typeof inspectSource>>()
const visual = ref(false)
const accepted = ref(false)
const status = ref('')
const warnings = computed(()=>!!result.value && (result.value.changed || result.value.report.length>0))
const comparison = computed(()=>{
  const a=draft.value, b=result.value?.normalized ?? ''
  let start=0, end=0
  const limit=Math.min(a.length,b.length)
  while (start<limit && a[start]===b[start]) start++
  while (end<limit-start && a[a.length-1-end]===b[b.length-1-end]) end++
  return [a,b].map(value=>({
    before:value.slice(0,start), delta:value.slice(start,value.length-end), after:value.slice(value.length-end),
  }))
})
const extensions = computed(()=>[
  ...(document.documentElement.classList.contains('dark')?[oneDark]:[]),
  format.value==='html'?html():json(), EditorView.lineWrapping,
  EditorView.contentAttributes.of({'aria-label':format.value.toUpperCase()}),
])
const viewer = useEditor({
  editable:false, extensions:createNoteExtensions({resolveImage:resolveNoteImage}),
  editorProps:{attributes:{class:'note-prose',role:'document'}},
})
onMounted(()=>dialog.value?.querySelector<HTMLElement>('.cm-content')?.focus())
function handleKey(event:KeyboardEvent) {
  if(event.key==='Escape' && !event.defaultPrevented){event.preventDefault();dismiss()}
}
function dismiss(){
  emit('close')
}
function edit(value:string){
  if (draft.value===value) return
  draft.value=value
  status.value=''
  result.value=undefined
  accepted.value=false
}
function setAction(mode:SourceAction){
  if (mode===action.value) return
  if (mode==='append' && draft.value===exportSource(base,format.value)) edit('')
  else if (!draft.value) edit(exportSource(base,format.value))
  action.value=mode
  visual.value=false
  accepted.value=false
}
function preview(){
  if (!viewer.value || visual.value) return
  status.value=''
  try {
    if (!draft.value.trim()) throw Error('invalid')
    const checked=inspectSource(base.type.schema,draft.value,format.value)
    const content=action.value==='append'?base.copy(base.content.append(checked.doc.content)):checked.doc
    viewer.value.chain().setMeta(skipTrailingNodeMeta,true).setContent(content.toJSON(),{emitUpdate:false,errorOnInvalidContent:true}).run()
    result.value=checked
    visual.value=true
  } catch (e) {
    status.value=e instanceof Error && e.message==='unsafe'?'unsafe':'invalid'
  }
}
function switchFormat(next:Format){
  if (next!==format.value && draft.value.trim()){
    preview()
    if (!visual.value || !result.value || (warnings.value && !accepted.value)) return
    edit(exportSource(result.value.doc,next))
  }
  visual.value=false
  format.value=next
}
async function copy(){
  try {await (typeof window!=='undefined'&&(window as Window&{Capacitor?:{isNativePlatform?:()=>boolean}}).Capacitor?.isNativePlatform?.()===true?(await import('@/lib/mobileTransfer')).copyText(draft.value):navigator.clipboard.writeText(draft.value));status.value='copied'}
  catch {status.value='copyFailed'}
}
function apply(){
  if (!visual.value || !result.value || (warnings.value && !accepted.value)) return
  try {
    applySource(props.editor,base,result.value.doc,action.value)
    dismiss()
  } catch {status.value='stale'}
}
</script>

<style scoped>
.source-panel { display:flex;flex:1;min-height:0;flex-direction:column;overflow:auto;font-size:13px }
footer,section { padding:12px 16px }
footer,button,label { display:flex;align-items:center;gap:7px;flex-wrap:wrap }
button { padding:7px 10px;border-radius:9px;font-weight:500 }
button:hover,button[aria-pressed=true],.report { background:hsl(var(--muted)) }
button.primary { background:hsl(var(--primary));color:hsl(var(--primary-foreground)) }
button:disabled { opacity:.5 }
label,summary { cursor:pointer }
.source-body { flex:1;min-height:150px;border-block:1px solid hsl(var(--border));overflow:auto;background:hsl(var(--background)) }
.preview { padding:12px }
.report { padding:12px;border-radius:10px;overflow-wrap:anywhere }
.report details,.report label { margin-top:10px }
.comparison { display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:8px }
pre { white-space:pre-wrap;max-height:200px;overflow:auto;background:hsl(var(--card));padding:8px }
mark { color:inherit;background:hsl(var(--primary)/.18) }
pre:first-child mark { background:hsl(var(--destructive)/.16) }
.source-body :deep(.cm-editor) { height:100%;color:hsl(var(--foreground)) }
.source-body :deep(.cm-gutters) { background:hsl(var(--muted));color:hsl(var(--muted-foreground)) }
.source-body :deep(.cm-content) { caret-color:hsl(var(--foreground)) }
</style>

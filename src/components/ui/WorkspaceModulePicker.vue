<script setup lang="ts">
import { computed,nextTick,onBeforeUnmount,onMounted,ref,watch,type Component } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowLeftRight,BookOpen,CalendarDays,CheckSquare,Clapperboard,Code2,Columns3,Dumbbell,Layers,List,ListTodo,NotebookPen,Repeat,ShieldCheck,Timer,TrendingUp,Zap } from 'lucide-vue-next'
import { promotedSectionTabs, type WorkspaceModuleOption } from '@/lib/workspaceSections'
import { useWorkspaceTabsStore, workspaceTab, type TabSection } from '@/stores/workspaceTabs'
import draggable from 'vuedraggable'

const props=withDefaults(defineProps<{modelValue:string;enabled:string[];activeView?:string}>(),{activeView:''})
const emit=defineEmits<{'update:modelValue':[module:string];navigate:[module:string,view:string]}>()
const {t}=useI18n()
const icons:Record<string,Component>={ArrowLeftRight,BookOpen,CalendarDays,CheckSquare,Clapperboard,Code2,Columns3,Dumbbell,Layers,List,ListTodo,NotebookPen,Repeat,ShieldCheck,Timer,TrendingUp,Zap}
const layout = useWorkspaceTabsStore()
const sections = computed(() => layout.sections(props.enabled))
const selected = computed(() => workspaceTab(props.modelValue, props.activeView))
const source = computed(() => sections.value.find(section => section.id === layout.sectionOf(selected.value?.value)))
const choices = computed(() => source.value?.tabs ?? [])
const promoted = computed(() => source.value ? promotedSectionTabs(source.value.tabs) : null)
const displayChoices = computed(() => promoted.value ?? choices.value)
const activeTabValue = computed(() => {
  if (promoted.value) {
    const view = props.activeView && promoted.value.some(item => item.view === props.activeView)
      ? props.activeView
      : promoted.value[promoted.value.length - 1]!.view
    return `${props.modelValue}:${view}`
  }
  return selected.value?.value
})
const preview = computed(() => sections.value.find(section => section.id === layout.preview))
const reorderHint = computed(() => t('workspaceNav.reorderTabs'))
const label = computed(() => t('workspaceNav.moduleOptions', {section:t('workspaceNav.sections.' + (preview.value ?? source.value)?.id)}))
const reducedMotion = ref(false), announcement = ref('')
const dropStrip = ref<HTMLElement>(), insertion = ref<number>()
const context = computed(() => JSON.stringify([layout.scope, source.value?.id, props.enabled]))
let clickBlockedUntil = 0
let dragged: WorkspaceModuleOption | undefined
let pendingOrder: string[] | undefined
let hoverTimer: ReturnType<typeof setTimeout> | undefined
type DropEvent = { oldIndex?: number; originalEvent?: MouseEvent | TouchEvent }

function activate(item: WorkspaceModuleOption) {
  if (item.view) emit('navigate',item.module,item.view)
  else emit('update:modelValue',item.module)
}
function saveOrder(next: string[]) {
  if (source.value && layout.reorder(source.value, next)) announcement.value = t('workspaceNav.tabOrderSaved')
}
function transfer(item: WorkspaceModuleOption, target: TabSection, index: number) {
  if (!layout.move(item.value, target, index)) return
  announcement.value = t('workspaceNav.tabMoved',{tab:t(item.label),section:t('workspaceNav.sections.' + target.id)})
  if (selected.value?.value !== item.value) activate(item)
}
function reorder(items: WorkspaceModuleOption[]) {
  if (layout.dragging && !preview.value && !promoted.value) pendingOrder = items.map(item => item.value)
}
function startDrag(event: DropEvent) {
  dragged = promoted.value ? choices.value[0] : choices.value[event.oldIndex ?? 0]
  if (!dragged) return
  layout.dragging = true
  document.addEventListener('pointermove', track, true)
  document.addEventListener('touchmove', track, {passive:true, capture:true})
  document.addEventListener('keydown', escapeDrag, true)
  window.addEventListener('blur', cancelDrag)
}
function cancelDrag() {
  clearTimeout(hoverTimer)
  document.removeEventListener('pointermove', track, true)
  document.removeEventListener('touchmove', track, true)
  document.removeEventListener('keydown', escapeDrag, true)
  window.removeEventListener('blur', cancelDrag)
  if (dragged) clickBlockedUntil = Date.now()+200
  dragged = pendingOrder = insertion.value = undefined
  layout.resetDrag()
}
watch(context, cancelDrag, {flush:'sync'})
function escapeDrag(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  cancelDrag()
}
function point(event: MouseEvent | TouchEvent) {
  return 'changedTouches' in event ? event.changedTouches[0] : event
}
function railAt(x:number, y:number) {
  const id = document.elementFromPoint(x,y)?.closest<HTMLElement>('[data-workspace-rail] [data-section], [data-tab-destinations] [data-section]')?.dataset.section
  return sections.value.find(section => section.id === id)
}
// Use the closest visible row first, so wrapped tabs accept drops at either end.
function gapAt(x:number,y:number) {
  const strip = dropStrip.value
  if (!strip || !preview.value) return
  const bounds = strip.getBoundingClientRect()
  if (x<bounds.left-5 || x>bounds.right+5 || y<bounds.top-8 || y>bounds.bottom+8) return
  const boxes = Array.from(strip.querySelectorAll<HTMLElement>('[data-tab-value]'), tab => tab.getBoundingClientRect())
  if (!boxes.length) return 0
  const distance = (rect:DOMRect) => Math.abs(y - (rect.top + rect.bottom)/2)
  const row = boxes.reduce((best,box) => distance(box)<distance(best)?box:best)
  let index = 0
  for (const [i,box] of boxes.entries()) {
    if (Math.abs(box.top-row.top)>2) continue
    if (x < (box.left + box.right)/2) return i
    index=i+1
  }
  return index
}
function track(event: MouseEvent | TouchEvent) {
  const p = point(event)
  if (!p || !layout.dragging) return
  const id = railAt(p.clientX,p.clientY)?.id
  if (id !== layout.hovered) {
    layout.hovered = id
    clearTimeout(hoverTimer)
    if (id) hoverTimer = setTimeout(() => {
      layout.preview = id === source.value?.id ? undefined : id
      insertion.value = undefined
      announcement.value = t('workspaceNav.sections.' + id)
    }, 280)
  }
  insertion.value = id ? undefined : gapAt(p.clientX,p.clientY)
}
function endDrag(event: DropEvent) {
  const item = dragged, order = pendingOrder, original = event?.originalEvent
  const p = original && point(original)
  const rail = p && railAt(p.clientX,p.clientY)
  const target = rail ?? preview.value
  const index = rail ? rail.tabs.length : p && gapAt(p.clientX,p.clientY)
  const overSource = !p || document.elementFromPoint(p.clientX,p.clientY)?.closest('.workspace-module-tabs')
  if (!item || original?.type.endsWith('cancel')) return cancelDrag()
  function commit() {
    if (!item || dragged !== item) return
    cancelDrag()
    if (target && index !== undefined) transfer(item, target, index)
    else if (!target && overSource && order) saveOrder(order)
  }
  // Keep the release target mounted through the click suppressed by Sortable.
  if (preview.value) setTimeout(commit, 0)
  else commit()
}

let motion:MediaQueryList|undefined
function updateMotion(){reducedMotion.value=Boolean(motion?.matches)}
onMounted(()=>{motion=window.matchMedia?.('(prefers-reduced-motion: reduce)');updateMotion();motion?.addEventListener('change',updateMotion)})
onBeforeUnmount(()=>{cancelDrag();motion?.removeEventListener('change',updateMotion)})
function select(value:string){
  if(layout.dragging||Date.now()<clickBlockedUntil)return
  const item=displayChoices.value.find(choice=>choice.value===value)
  if(!item)return
  activate(item)
}
function navigateTabs(event:KeyboardEvent){
  if (layout.dragging) return
  if (event.altKey && ['ArrowUp','ArrowDown'].includes(event.key) && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
    event.preventDefault()
    const root = event.currentTarget as HTMLElement
    const item = promoted.value ? choices.value[0] : choices.value.find(tab => tab.value === (event.target as HTMLElement).dataset.tabValue)
    const current = sections.value.findIndex(section => section.id === source.value?.id)
    const target = sections.value[current + (event.key === 'ArrowUp' ? -1 : 1)]
    if (!item || !target) return
    transfer(item,target,target.tabs.length)
    void nextTick(()=>root.querySelector<HTMLButtonElement>('[data-tab-value="'+item.value+'"]')?.focus())
    return
  }
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return
  const buttons=Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role=tab]'))
  if(!buttons.length)return
  if(event.ctrlKey||event.metaKey||event.shiftKey)return
  if(event.altKey){
    if(promoted.value || !['ArrowLeft','ArrowRight'].includes(event.key))return
    event.preventDefault()
    const index=buttons.indexOf(document.activeElement as HTMLButtonElement),destination=index+(event.key==='ArrowRight'?1:-1)
    if(index<0||destination<0||destination>=buttons.length)return
    const id=choices.value[index]!.value,ids=choices.value.map(item=>item.value),root=event.currentTarget as HTMLElement
    ids.splice(destination,0,ids.splice(index,1)[0]!);saveOrder(ids)
    void nextTick(()=>Array.from(root.querySelectorAll<HTMLButtonElement>('[role=tab]')).find(button=>button.dataset.tabValue===id)?.focus())
    return
  }
  event.preventDefault()
  const index=buttons.indexOf(document.activeElement as HTMLButtonElement)
  const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length
  select(displayChoices.value[next]!.value);buttons[next]?.focus()
}
</script>

<template>
  <draggable v-if="displayChoices.length" :model-value="displayChoices" item-key="value" tag="div" role="tablist" :aria-label="label" :aria-description="reorderHint" class="workspace-module-tabs" :class="{ 'is-previewing': preview }" :animation="reducedMotion?0:180" :delay="180" :delay-on-touch-only="true" :touch-start-threshold="5" :fallback-tolerance="5" :force-fallback="true" :fallback-on-body="true" ghost-class="workspace-tab-ghost" fallback-class="workspace-tab-dragging" @start="startDrag" @update:model-value="reorder" @end="endDrag" @keydown="navigateTabs">
    <template #item="{element:item}"><button :key="item.value" :data-tab-value="item.value" type="button" role="tab" :aria-selected="activeTabValue===item.value" :tabindex="activeTabValue===item.value?0:-1" :title="`${t(item.label)} · ${reorderHint}`" :aria-label="t(item.label)" aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown" class="workspace-module-tab" @click="select(item.value)"><component :is="icons[item.icon]" class="h-3.5 w-3.5 shrink-0" :stroke-width="1.65" /><span>{{ t(item.label) }}</span></button></template>
  </draggable>
  <div v-if="preview" ref="dropStrip" class="workspace-module-tabs tab-destination" :aria-label="label" role="group">
    <span v-for="(item,i) in preview.tabs" :key="item.value" :data-tab-value="item.value"
      class="workspace-module-tab" :class="{'insert-before':insertion===i,'insert-after':i===preview.tabs.length-1 && insertion===i+1}">
      <component :is="icons[item.icon]" class="h-3.5 w-3.5 shrink-0" :stroke-width="1.65" /><span>{{ t(item.label) }}</span>
    </span>
    <span v-if="!preview.tabs.length" class="empty-destination" :class="{'is-over':insertion===0}">
      {{ t('workspaceNav.dropTab',{section:t('workspaceNav.sections.'+preview.id)}) }}
    </span>
  </div>
  <div v-if="layout.dragging" data-tab-destinations aria-hidden="true">
    <span v-for="section in sections" :key="section.id" :data-section="section.id"
      :class="{'is-over':section.id===layout.hovered || section.id===layout.preview}">{{ t('workspaceNav.sections.'+section.id) }}</span>
  </div>
  <span class="sr-only" role="status" aria-live="polite">{{ announcement }}</span>
</template>

<style scoped>
.workspace-module-tabs{display:flex;flex-wrap:wrap;align-items:center;gap:4px;max-width:100%;min-width:0}
.workspace-module-tab{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:34px;padding:7px 11px;border:1px solid transparent;border-radius:8px;white-space:nowrap;font-size:12px;font-weight:550;color:hsl(var(--muted-foreground));transition:background 150ms,color 150ms,border-color 150ms}
.workspace-module-tab:hover{background:hsl(var(--primary)/.06);color:hsl(var(--primary))}
.workspace-module-tab[aria-selected='true']{background:hsl(var(--primary)/.1);border-color:hsl(var(--primary)/.12);color:hsl(var(--primary))}
.workspace-module-tab:focus-visible{outline:2px solid hsl(var(--primary));outline-offset:2px}
.workspace-module-tab{cursor:grab;touch-action:pan-y;user-select:none}
.workspace-module-tab:active{cursor:grabbing}
.workspace-module-tabs.is-previewing,[data-tab-destinations]{display:none}
.tab-destination{min-height:36px;cursor:grabbing}
.tab-destination .workspace-module-tab{position:relative;cursor:grabbing}
.insert-before::before,.insert-after::after{content:'';position:absolute;inset-block:2px;width:3px;border-radius:2px;background:hsl(var(--primary))}
.insert-before::before{left:-4px}
.insert-after::after{right:-4px}
.empty-destination,[data-tab-destinations] span{padding:8px;border:1px dashed hsl(var(--border));border-radius:8px;font-size:11px;color:hsl(var(--muted-foreground))}
.empty-destination{width:100%;text-align:center}
.is-over{background:hsl(var(--primary)/.1);color:hsl(var(--primary));border-color:hsl(var(--primary)/.6)}
@media(max-width:1023px){
  [data-tab-destinations]{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
  [data-tab-destinations] span{flex:auto;text-align:center}
}
.workspace-tab-ghost{opacity:.3}
.workspace-tab-dragging{pointer-events:none;translate:0 36px;opacity:1!important;background:hsl(var(--card));border-color:hsl(var(--primary)/.2);border-radius:8px;box-shadow:0 6px 18px rgb(0 0 0/.1);cursor:grabbing}
@container (max-width: 825px){.workspace-module-tab{padding-inline:7px;gap:5px}}
@container (min-width: 691px) and (max-width: 770px) {
  .workspace-module-tab[aria-selected=false]>svg { display:none }
}
@container (max-width: 510px), (min-width: 561px) and (max-width: 690px) {
  .workspace-module-tabs{gap:3px}
  .workspace-module-tab{min-width:38px;min-height:36px;padding-inline:9px}
  .workspace-module-tab[aria-selected=false]>span{display:none}
  .workspace-module-tab>svg{width:16px;height:16px}
}
@media(prefers-reduced-motion:reduce){.workspace-module-tab{transition:none}}
</style>

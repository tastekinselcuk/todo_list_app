<template>
  <div ref="workspaceStage" class="workspace-stage relative">
    <div
      ref="workspaceShell"
      class="workspace-shell text-card-foreground rounded-[22px] border border-border/60"
      :data-module="activeTab"
      :style="{ '--workspace-content-max': settingsStore.isFullScreen ? 'none' : undefined }"
    >
      <div ref="workspaceNavigation" class="workspace-navigation">
        <div class="workspace-tabs">
          <WorkspaceModulePicker :model-value="activeTab" :active-view="activeModuleView" :enabled="activeModules.map(tab=>tab.id)" @update:model-value="selectModule" @navigate="selectModuleView" />
        </div>

        <button
          type="button"
          class="workspace-width-button inline-flex shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/50 focus-visible:outline-primary"
          :title="widthToggleLabel"
          :aria-label="widthToggleLabel"
          :aria-pressed="settingsStore.isFullScreen"
          @click="settingsStore.isFullScreen = !settingsStore.isFullScreen"
        >
          <Shrink v-if="settingsStore.isFullScreen" class="w-4 h-4" />
          <Expand v-else class="w-4 h-4" />
        </button>
        <div ref="actionsHost" class="workspace-actions" />
      </div>

      <div ref="moduleViewport" class="workspace-viewport relative z-10">
        <div ref="moduleContent" class="workspace-module-content">
          <Transition name="module-switch" mode="out-in" appear @after-enter="workspaceScroll?.settle()">
            <KeepAlive :max="moduleCatalog.length">
              <WorkspaceModulePane v-if="currentComponent" :key="activeTab" :tab-id="activeTab" :module-component="currentComponent" />
            </KeepAlive>
          </Transition>
          <div v-if="!activeModules.length" class="flex min-h-40 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border/50 p-4 text-center">
            <p class="text-sm text-muted-foreground">{{ t('workspace.noEnabledTabs') }}</p>
            <button type="button" class="rounded-xl border border-border/50 px-3 py-2 text-xs hover:bg-muted/50" @click="$emit('manage-workspaces')">{{ t('app.settings') }}</button>
          </div>
        </div>
      </div>

      <WorkspaceTrash v-if="trashOpen" @close="trashOpen = false" />
      <WorkspaceAssistant v-if="assistantOpen" @close="assistantOpen = false" />
      <button
        v-if="!assistantOpen"
        type="button"
        data-open-ai-assistant
        class="fixed bottom-2.5 right-2.5 z-50 inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border/50 bg-card/70 text-muted-foreground/80 shadow-sm backdrop-blur-md transition-all duration-200 hover:border-border hover:bg-card/95 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
        :title="t('ai.openAssistant')"
        :aria-label="t('ai.openAssistant')"
        :aria-pressed="assistantOpen"
        @click="assistantOpen = true"
      >
        <Sparkles class="h-4 w-4" />
      </button>
      <WorkspaceSearch ref="contentSearch" :enabled="activeModules.map(tab => tab.id)" @select="selectSearchHit" />

    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, watch, defineAsyncComponent, defineComponent, h, onMounted, onBeforeUnmount, ref, nextTick, shallowReactive, provide, type Component } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { useI18n } from 'vue-i18n'
import { Expand, Shrink, Sparkles } from 'lucide-vue-next'
import WorkspaceModulePicker from '@/components/ui/WorkspaceModulePicker.vue'
import { workspaceNavigationKey, workspaceActiveViewKey, workspaceOpenItemKey, type WorkspaceNavigationIntent } from '@/lib/workspaceNavigation'
import { useWorkspaceDraft } from '@/lib/workspaceScope'
import WorkspaceSearch from '@/components/ui/WorkspaceSearch.vue'
import { searchDestinationKey, searchRevealErrorKey, searchScrollKey, type SearchDestination } from '@/lib/searchNavigation'
import { useUIStore } from '@/stores/ui'
import type { SearchHit } from '@/lib/workspaceSearch'
import { useWorkspacesStore } from '@/stores/workspaces'
import WorkspaceModulePane from '@/components/ui/WorkspaceModulePane.vue'
import WorkspaceModuleFeedback from '@/components/ui/WorkspaceModuleFeedback.vue'
import { moduleCatalog, navigationModules } from '@/lib/moduleCatalog'
import { openFinanceAnalysisKey } from '@/features/finance/lib/finance'
import { createWorkspaceScroll } from '@/lib/workspaceScroll'
import { changeTrash, onTrashMove, onTrashChange, trashUndoKey, trashError } from '@/lib/workspaceTrash'

// TÜM MODÜLLERİ DİNAMİK (LAZY) OLARAK YÜKLEYELİM
const loaders = {
  plans: () => import('@/features/plans/components/Plans.vue'),
  tasks: () => import('@/features/tasks/components/Tasks.vue'),
  detailed: () => import('@/features/todos/components/TodoBoard.vue'),
  secure: () => import('@/features/secure_notes/components/SecureNotes.vue'),
  code: () => import('@/features/code_snippets/components/CodeSnippets.vue'),
  learning: () => import('@/features/learning/components/LearningTracker.vue'),
  flashcards: () => import('@/features/flashcards/components/Flashcards.vue'),
  workout: () => import('@/features/workout/components/WorkoutTracker.vue'),
  periodic: () => import('@/features/PeriodicTasks/components/PeriodicTasks.vue'),
  activities: () => import('@/features/activity_lists/components/ActivityLists.vue'),
  finance: () => import('@/features/finance/components/FinanceTracker.vue'),
}
function createModule(id: keyof typeof loaders): Component {
  return defineAsyncComponent<Component>({
    loader: async () => (await loaders[id]()).default, delay: 120, timeout: 20_000,
    loadingComponent: WorkspaceModuleFeedback,
    errorComponent: defineComponent({ setup: () => () => h(WorkspaceModuleFeedback, { error: true, onRetry: () => { componentMap[id] = createModule(id) } }) }),
  })
}

const WorkspaceTrash = defineAsyncComponent(() => import('@/components/ui/WorkspaceTrash.vue'))
const WorkspaceAssistant = defineAsyncComponent(() => import('@/features/ai/components/WorkspaceAssistant.vue'))
const trashOpen = ref(false)
const assistantOpen = ref(false)
const settingsStore = useSettingsStore()
const { t } = useI18n()
const widthToggleLabel = computed(() => t(settingsStore.isFullScreen ? 'workspace.collapseWorkspace' : 'workspace.expandWorkspace'))

const props = defineProps<{
  initialTab?: string
  initialView?: string
  navigationRequest?: number
  headerInset?: number
}>()

const emit=defineEmits<{ 'manage-workspaces': []; 'open-finance-analysis': [month?:string]; 'active-module': [module:string]; 'active-view':[module:string,view:string]; 'trash-change': [open: boolean]; pinned: [pinned:boolean]; 'header-offset': [offset:number] }>()
provide(openFinanceAnalysisKey,(month)=>emit('open-finance-analysis',month))
const activeTab = useWorkspaceDraft('last-tab', (['quick','pomodoro'].includes(props.initialTab||'')?'plans':props.initialTab) || 'plans')
if (props.initialTab && !['quick','pomodoro'].includes(props.initialTab) && settingsStore.isModuleActive(props.initialTab)) activeTab.value = props.initialTab
const navigationIntent = ref<WorkspaceNavigationIntent|null>(null)
let navigationSequence = 0
provide(workspaceNavigationKey,navigationIntent)
const moduleViews=shallowReactive<Record<string,string>>({})
const activeModuleView=computed(()=>moduleViews[activeTab.value]||'')
provide(workspaceActiveViewKey,(module,view)=>{moduleViews[module]=view;emit('active-view',module,view)})
function applyInitialView(){
  const allowed:Record<string,string[]>={plans:['timeless','daily','weekly','monthly','yearly'],tasks:['list','board','calendar'],finance:['transaction','position'],learning:['topics','mistakes']}
  if(allowed[activeTab.value]?.includes(props.initialView||'')){moduleViews[activeTab.value]=props.initialView!;navigationIntent.value={module:activeTab.value,view:props.initialView!,sequence:++navigationSequence}}
}
applyInitialView()
function selectModule(module:string) {
  if(!activeModules.value.some(tab=>tab.id===module))return
  activeTab.value=module
  destination.value=null
  const view=({tasks:'calendar',finance:'transaction',learning:'topics'} as Record<string,string>)[module]
  if(view)moduleViews[module]=view
  navigationIntent.value=view?{module,view,sequence:++navigationSequence}:null
}
function selectModuleView(module:string,view:string) {
  if(!activeModules.value.some(tab=>tab.id===module))return
  const allowed:Record<string,string[]>={plans:['timeless','daily','weekly','monthly','yearly'],tasks:['list','board','calendar'],finance:['transaction','position'],learning:['topics','mistakes']}
  if(!allowed[module]?.includes(view))return
  destination.value=null
  activeTab.value=module
  moduleViews[module]=view
  navigationIntent.value={module,view,sequence:++navigationSequence}
}

const componentMap = shallowReactive<Record<string, Component>>(Object.fromEntries(Object.keys(loaders).map(id => [id, createModule(id as keyof typeof loaders)])))

// One stable frame uses document scrolling as its sole navigation range.
const workspaceStage = ref<HTMLElement>()
const workspaceShell = ref<HTMLElement>()
const workspaceNavigation = ref<HTMLElement>()
const actionsHost = ref<HTMLElement>()
const moduleViewport = ref<HTMLElement>()
const moduleContent = ref<HTMLElement>()
let workspaceScroll: ReturnType<typeof createWorkspaceScroll> | undefined
provide(searchScrollKey, (element, behavior) => workspaceScroll?.reveal(element, behavior))
onMounted(() => {
  if (workspaceStage.value && workspaceShell.value && workspaceNavigation.value && moduleViewport.value && moduleContent.value) {
    workspaceScroll = createWorkspaceScroll(workspaceStage.value, workspaceShell.value, workspaceNavigation.value, moduleViewport.value, moduleContent.value, { headerInset: props.headerInset, minTopInset: 10, bottomInset: 10, fillViewport: true, onPinned: pinned => emit('pinned', pinned), onHeaderOffset: offset => emit('header-offset', offset) })
  }
})
onBeforeUnmount(() => workspaceScroll?.dispose())
watch(() => props.headerInset, value => workspaceScroll?.setHeaderInset(value || 0))
watch(activeTab, () => {
  workspaceScroll?.reset()
  void nextTick(() => workspaceScroll?.refresh())
})

const allTabs = navigationModules.map(module => ({id:module.id}))

const activeModules = computed(() => {
  return allTabs.filter(tab => settingsStore.isModuleActive(tab.id))
})

watch(() => [settingsStore.isFullScreen, settingsStore.isPomodoroDocked, activeModules.value.length, assistantOpen.value], () => { void nextTick(() => workspaceScroll?.refresh()) })

const currentComponent = computed(() => {
  return activeModules.value.some(tab => tab.id === activeTab.value) ? componentMap[activeTab.value] : null
})

const contentSearch = ref<InstanceType<typeof WorkspaceSearch>>()
const destination = ref<SearchDestination | null>(null)
provide(searchDestinationKey, destination)
const ui = useUIStore()
provide(searchRevealErrorKey, () => ui.addToast(t('search.unavailable'), 'info'))
let searchSequence = 0
const workspaces = useWorkspacesStore()
const stopTrashMoves=onTrashMove((receipt,change)=>{
  if(change.owner!==workspaces.userId||change.workspace!==workspaces.activeId)return
  ui.addUndoToast(count=>t(count===1?'trash.moved':'trash.movedMany',{count}),t('trash.undo'),async()=>{
    try{await changeTrash(change.workspace,change.module,receipt.id,'restore',receipt.version,change.owner)}
    catch(error){ui.addToast(t('trash.'+trashError(error)),'error');throw error}
  },`trash:${change.owner}:${change.workspace}`,trashUndoKey(change,receipt.version),'deleted')
})
const stopTrashChanges=onTrashChange(change=>{if(change.owner===workspaces.userId&&change.id&&change.version&&change.action!=='move')ui.discardUndo(trashUndoKey(change,change.version-(change.action==='restore'?1:0)))})
onBeforeUnmount(()=>{stopTrashMoves();stopTrashChanges()})
watch(() => workspaces.sessionKey, () => { destination.value = null;contentSearch.value?.close() })
async function openTabSearch() { await contentSearch.value?.open() }
function selectSearchHit(hit: SearchHit) {
  if (['secure','finance'].includes(hit.module) || !activeModules.value.some(tab => tab.id === hit.module)) return
  destination.value = { ...hit, sequence: ++searchSequence }
  activeTab.value = hit.module
}
defineExpose({ actionsHost, openSearch: openTabSearch, openTrash: () => { trashOpen.value = true }, closeTrash: () => { trashOpen.value = false }, openAssistant: () => { assistantOpen.value = true }, selectModule, selectModuleView, openItem: selectSearchHit })
provide(workspaceOpenItemKey,selectSearchHit)
function handleShortcut(event: KeyboardEvent) {
  if (event.defaultPrevented) return
  const key = event.key.toLowerCase()
  if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && key === 'f') {
    if (document.querySelector('dialog[open]') && !document.querySelector('.workspace-search[open]')) return
    event.preventDefault()
    void openTabSearch()
  } else if ((event.ctrlKey || event.metaKey) && !event.altKey && key === 'j') {
    event.preventDefault()
    assistantOpen.value = !assistantOpen.value
  }
}

async function handleAiTransform(event: Event) {
  if (activeTab.value === 'secure') {
    ui.addToast('Güvenli Kasa alanı AI erişimine tamamen kapalıdır.', 'info')
    return
  }
  const detail = (event as CustomEvent<{
    action?: string
    html?: string
    selectedText?: string
    targetFormat?: 'html' | 'markdown' | 'plain'
    apply?: (nextHtml: string) => void
  }>)?.detail
  if (!detail?.action) return

  const [{ useAiAssistantStore }, { notePlainTextPreview }] = await Promise.all([
    import('@/features/ai/stores/aiAssistant'),
    import('@/lib/aiNoteFormat'),
  ])
  const aiStore = useAiAssistantStore()
  const sourceText = (detail.selectedText || notePlainTextPreview(detail.html || '', 2500)).trim()

  if (detail.action === 'to_flashcards') {
    if (!sourceText) {
      ui.addToast('Bilgi kartı oluşturmak için not içeriği boş.', 'info')
      return
    }
    assistantOpen.value = true
    await aiStore.open('chat')
    await aiStore.sendPrompt(`Bilgi kartlarına şu nottan yeni bir deste ve kartlar oluştur:\n${sourceText}`)
    return
  }

  if (detail.action === 'to_task') {
    if (!sourceText) {
      ui.addToast('Göreve dönüştürmek için not içeriği boş.', 'info')
      return
    }
    assistantOpen.value = true
    await aiStore.open('chat')
    await aiStore.sendPrompt(`Görevlere şu nottan alt maddeli yeni bir görev oluştur:\n${sourceText}`)
    return
  }

  const sourceHtml = String(detail.html || '').trim()
  if (!notePlainTextPreview(sourceHtml, 0)) {
    ui.addToast('Dönüştürülecek not içeriği boş.', 'info')
    return
  }

  try {
    const res = await aiStore.transformNote({
      text: sourceHtml,
      instruction: detail.action as 'summarize' | 'expand' | 'action_items' | 'fix_grammar' | 'translate' | 'structure',
      targetFormat: detail.targetFormat || 'html',
      writeMode: 'replace',
    })
    if (res?.text && typeof detail.apply === 'function') {
      detail.apply(res.text)
      ui.addToast(res.reply || 'Not AI ile güncellendi.', 'success')
    } else {
      ui.addToast(aiStore.error || 'Not dönüştürme işlemi tamamlanamadı.', 'error')
    }
  } catch {
    ui.addToast(aiStore.error || 'Not dönüştürme işlemi tamamlanamadı.', 'error')
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleShortcut)
  window.addEventListener('workspace-ai-transform', handleAiTransform as EventListener)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleShortcut)
  window.removeEventListener('workspace-ai-transform', handleAiTransform as EventListener)
})

watch([() => props.initialTab, () => props.navigationRequest, () => props.initialView], ([newVal]) => {
  if (newVal && activeModules.value.find(t => t.id === newVal)) {
    selectModule(newVal)
    applyInitialView()
  }
})

watch(activeModules, (newTabs) => {
  const isCurrentTabStillActive = newTabs.find(t => t.id === activeTab.value)
  if (!isCurrentTabStillActive) {
    activeTab.value = newTabs[0]?.id || ''
  }
}, { immediate: true })
watch(activeTab,module=>emit('active-module',module),{immediate:true})
watch(trashOpen, open => emit('trash-change', open))
</script>

<style scoped>
.workspace-shell {
  padding: 0 clamp(12px, 1.4vw, 24px) 16px;
  gap: 14px;
  container-type: inline-size;
}
.workspace-shell:is([data-module="plans"], [data-module="tasks"]) { padding-bottom: 40px; }
:global(.workspace-layout[data-workspace-wide] .workspace-shell) { padding-inline:clamp(8px,1vw,16px); }
.workspace-navigation {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 58px;
  padding-block: 8px;
  border-bottom: 1px solid hsl(var(--border) / .65);
}
.workspace-tabs { flex: 1; min-width: 0; }
.workspace-actions { flex-shrink: 0; }
.workspace-width-button { width: 34px; height: 34px; }
.workspace-module-content, .workspace-navigation {
  margin-inline: auto;
  width: 100%;
  max-width: var(--workspace-content-max, 64rem);
  transition: max-width 240ms ease;
}
.workspace-shell:is([data-module="plans"], [data-module="tasks"]) :is(.workspace-module-content,.workspace-navigation) {
  max-width: var(--workspace-content-max, max(64rem, 94%));
  --workspace-default-max: none;
}
@media (max-width:1023px) {
  .workspace-navigation { padding-left: 42px; }
}
@container (max-width: 560px) {
  .workspace-navigation { display: grid; grid-template-columns: 1fr auto auto; gap: 6px; padding: 4px 0 7px; }
  .workspace-tabs { grid-area: 2 / 1 / 3 / -1; }
  .workspace-width-button { grid-column: 2; }
  .workspace-actions { grid-column: 3; }
}
@container (max-width: 410px) {
  .workspace-width-button { width: 30px; }
  .workspace-navigation { column-gap: 3px; }
}
@media (max-width: 639px) {
  .workspace-shell { padding-inline: 10px; border-radius: 17px; gap: 10px; }
  .workspace-actions :deep(.profile-host) { gap: 5px; }
}

.module-switch-enter-active { transition: opacity 280ms ease-out, transform 280ms cubic-bezier(.22,1,.36,1); }
.module-switch-enter-from { opacity: 0; transform: translateY(12px); }
.module-switch-enter-to { opacity: 1; transform: translateY(0); }
.module-switch-leave-active { transition: none; }
.module-switch-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .workspace-navigation, .workspace-module-content, .module-switch-enter-active, .module-switch-leave-active { transition: none; }
  .module-switch-enter-from, .module-switch-enter-to { transform: none; }
}
</style>

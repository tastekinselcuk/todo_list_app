<template>
  <nav ref="navigation" data-mobile-navigation class="mobile-navigation" :aria-label="t('app.navigation')">
    <button type="button" :aria-current="active === 'modules' ? 'page' : undefined" :aria-expanded="catalogOpen" aria-controls="mobile-module-sheet" @click="showCatalog">
      <LayoutGrid :size="22" aria-hidden="true" /><span>{{ t('mobile.modules') }}</span>
    </button>
    <button type="button" :disabled="!enabled.includes('tasks')" :aria-current="active === 'calendar' ? 'page' : undefined" @click="emit('module', 'tasks', 'calendar')">
      <CalendarDays :size="22" aria-hidden="true" /><span>{{ t('tasks.calendar') }}</span>
    </button>
    <button type="button" :aria-current="active === 'chat' ? 'page' : undefined" @click="emit('chat')">
      <span class="relative"><MessageCircle :size="22" aria-hidden="true" /><span v-if="unreadCount" class="mobile-unread">{{ unreadCount > 99 ? '99+' : unreadCount }}</span></span>
      <span>{{ t('mobile.messages') }}</span>
    </button>
    <button type="button" :aria-current="active === 'voice' ? 'page' : undefined" @click="emit('voice')">
      <AudioLines :size="22" aria-hidden="true" /><span>{{ t('voiceRooms.title') }}</span>
    </button>
  </nav>
  <Teleport to="body">
    <dialog ref="catalog" id="mobile-module-sheet" class="mobile-sheet" :data-sheet-state="sheetGesture.state.value" :data-sheet-dragging="sheetGesture.dragging.value ? true : undefined" :style="sheetGesture.style.value" @touchstart="sheetGesture.touchStart" @touchmove="sheetGesture.touchMove" @touchend="sheetGesture.touchEnd" @touchcancel="sheetGesture.abort" @click.capture="sheetGesture.captureClick" @cancel.prevent="sheetGesture.cancel" aria-labelledby="mobile-module-title" @click="dismissBackdrop" @close="onSheetClosed">
      <button type="button" data-sheet-grip class="mobile-sheet-grip" :aria-label="sheetGesture.state.value==='expanded' ? t('mobile.collapseSheet') : t('mobile.expandSheet')" :aria-expanded="sheetGesture.state.value==='expanded'" @click="sheetGesture.toggle" @pointerdown="sheetGesture.pointerStart" @pointermove="sheetGesture.pointerMove" @pointerup="sheetGesture.pointerEnd" @pointercancel="sheetGesture.abort"><span class="mobile-sheet-handle" aria-hidden="true" /></button>
      <header class="mobile-sheet-header" data-sheet-drag-header>
        <div><h2 id="mobile-module-title">{{ t('mobile.modules') }}</h2><p>{{ workspaceName }}</p></div>
        <button type="button" class="mobile-icon" :aria-label="t('common.close')" @click="closeCatalog"><X :size="22" /></button>
      </header>
      <div class="mobile-sheet-content">
        <div class="mobile-catalog-actions">
          <button type="button" @click="action('search')"><Search :size="18" />{{ t('mobile.search') }}</button>
          <button type="button" @click="action('trash')"><Trash2 :size="18" />{{ t('mobile.trash') }}</button>
        </div>
        <section v-for="section in sections" :key="section.id" class="mobile-catalog-section">
          <h3>{{ t('mobile.sections.' + section.id) }}</h3>
          <button v-for="tab in section.tabs" :key="tab.value" type="button" class="mobile-module" :aria-current="currentModule === tab.module && (!tab.view || currentView === tab.view) ? 'true' : undefined" @click="selectModule(tab.module,tab.view)">
            <component :is="icons[tab.module]" :size="21" class="mobile-module-icon" />
            <span>{{ t(tab.label) }}</span><ChevronRight :size="17" class="ml-auto text-muted-foreground" aria-hidden="true" />
          </button>
        </section>
        <button type="button" class="mobile-module" @click="closeCatalog(); emit('manage')"><Settings2 :size="21" />{{ t('app.customizeWorkspace') }}<ChevronRight :size="17" class="ml-auto" /></button>
      </div>
    </dialog>
  </Teleport>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMobileSheet } from '../useMobileSheet'
import { LayoutGrid,CalendarDays,MessageCircle,AudioLines,Search,Trash2,X,ChevronRight,Settings2,ListTodo,CheckSquare,ShieldCheck,Code2,Target,Layers,Dumbbell,Repeat,Clapperboard,Wallet } from 'lucide-vue-next'
import { useWorkspaceTabsStore } from '@/stores/workspaceTabs'
import type { ModuleId } from '@/lib/moduleCatalog'
const props = defineProps<{ active:'modules'|'calendar'|'chat'|'voice'|null; currentModule:string; currentView?:string; enabled:string[]; unreadCount:number; workspaceName?:string }>()
const emit = defineEmits<{ module:[id:string,view?:string]; chat:[]; voice:[]; action:[action:'search'|'trash']; manage:[]; height:[value:number] }>()
const {t}=useI18n()
const icons:Partial<Record<ModuleId,unknown>>={plans:ListTodo,tasks:CalendarDays,detailed:CheckSquare,secure:ShieldCheck,code:Code2,learning:Target,flashcards:Layers,workout:Dumbbell,periodic:Repeat,activities:Clapperboard,finance:Wallet}
const tabsStore=useWorkspaceTabsStore()
const sections = computed(()=>tabsStore.sections(props.enabled).filter(section=>section.tabs.length))
const navigation=ref<HTMLElement>()
const catalog=ref<HTMLDialogElement>()
const catalogOpen=ref(false)
const sheetGesture=useMobileSheet(catalog,closeCatalog)
function onSheetClosed(){catalogOpen.value=false;sheetGesture.reset()}
let observer:ResizeObserver|undefined
onMounted(()=>{
  if (!navigation.value) return
  const measure=()=>emit('height',navigation.value?.getBoundingClientRect().height||0)
  if(typeof ResizeObserver!=='undefined'){observer=new ResizeObserver(measure);observer.observe(navigation.value)}measure()
})
onBeforeUnmount(()=>observer?.disconnect())
function showCatalog(){if(!catalog.value?.open){sheetGesture.reset();catalog.value?.showModal();catalogOpen.value=true}}
function closeCatalog(){catalog.value?.close();onSheetClosed()}
function dismissBackdrop(event:MouseEvent){if(event.target===catalog.value)closeCatalog()}
function selectModule(id:string,view?:string){closeCatalog();emit('module',id,view)}
function action(action:'search'|'trash'){closeCatalog();emit('action',action)}
</script>

<style src="../sheet.css"></style>

<template>
  <transition name="teleportLift">
    <div v-if="visible && !isExpanded" key="compact" ref="panel" id="pomodoro-panel" data-teleport="compact"
      class="pomodoro-card text-card-foreground" :class="{ 'is-resizing': resizing }" role="region" aria-label="Pomodoro" :style="panelStyle"
      @keydown.esc.stop.prevent="emit('close')">
      <div v-for="corner in mobileSurface ? [] : resizeCorners" :key="corner" :data-pomodoro-resize="corner" :class="['panel-resize-handle', `is-${corner}`]" aria-hidden="true"
        @pointerdown="beginResize(corner, $event)" @pointermove="resizePanel" @pointerup="endResize" @pointercancel="endResize" @lostpointercapture="endResize" @dblclick.stop="resetPanelSize" />
      <div class="timer-bar">
        <button type="button" class="timer-handle" :title="t('pomodoro.moveHint')" :aria-label="t('pomodoro.movePanel')"
          :aria-description="t('pomodoro.moveHint')" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Home"
          @pointerdown="beginDrag" @pointermove="dragPanel" @lostpointercapture="drag = undefined" @pointercancel="drag = undefined"
          @keydown="moveWithKeys" @click="!$event.detail && centerPanel()">
          <GripVertical :size="17" /><span>Pomodoro</span>
        </button>
        <button type="button" ref="panelOptions" class="timer-options-trigger" :aria-label="t('pomodoro.controls')" :title="t('pomodoro.controls')" aria-haspopup="menu" aria-controls="pomodoro-options" :aria-expanded="menuOpen" @click="toggleOptions" @keydown.down.prevent="toggleOptions"><Settings :size="17" :stroke-width="1.7" /></button>
        <button type="button" class="timer-close" :aria-label="t('pomodoro.hidePanel')" :title="t('pomodoro.hidePanel')" @click="emit('close')"><X :size="17" /></button>
      </div>
      <div class="pomodoro-card-header w-full flex items-center justify-center">
        <div role="group" :aria-label="$t('pomodoro.modeSelect')" class="compact-mode-tabs flex min-w-0 gap-0.5 p-1 bg-muted/40 rounded-full items-center justify-center">
          <button v-for="mode in modes" :key="mode.key" type="button" @click="setMode(mode)" :aria-pressed="currentMode.key===mode.key" class="min-w-0 font-medium whitespace-nowrap rounded-full transition-all duration-300 tabular-nums">{{ mode.name }}</button>
        </div>
      </div>
      <div class="pomodoro-card-body flex flex-col items-center justify-center w-full">
        <button v-if="currentTarget" type="button" class="mb-2 max-w-full truncate px-2 text-xs text-muted-foreground hover:text-foreground" :title="currentTarget.title" @click="emit('focus-task',currentTarget.workspace_id)">{{ currentTarget.title || t('pomoNotes.unavailableTask') }}</button>
        <div class="pomodoro-card-time text-foreground select-none" role="timer" aria-live="off" :aria-label="formattedTime"><span>{{ clockParts[0] }}</span><span class="pomodoro-card-colon">:</span><span>{{ clockParts[1] }}</span></div>
      </div>
      <div class="pomodoro-card-actions flex justify-center w-full">
        <button type="button" @click="toggleTimer" :disabled="starting||timer.clearing" class="flex-1 font-semibold transition-all duration-300 shadow-sm flex items-center justify-center gap-2" :class="isRunning?'bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 ring-1 ring-amber-500/30':'bg-primary text-primary-foreground hover:bg-primary/90 hover:shadow-md'">{{ remote?$t('pomoNotes.continueHere'):isRunning?$t('pomodoro.pause'):$t('pomodoro.start') }}</button>
        <button type="button" @click="resetTimer" :disabled="!canReset" class="flex-1 border border-input bg-background/50 text-foreground hover:bg-muted transition-all duration-300 font-medium disabled:opacity-40 disabled:cursor-not-allowed">{{ $t('pomodoro.reset') }}</button>
      </div>
      <p v-if="timer.error&&timer.error!=='REMOTE_ACTIVE'" class="mt-2 text-center text-xs text-muted-foreground" role="status">{{ t(timer.errorMessageKey) }}</p>
    </div>
    <div v-else-if="visible" key="expanded" id="pomodoro-panel" @keydown.esc.stop.prevent="emit('close')" data-teleport="expanded" data-pomodoro-navigation :inert="!navbarVisible" :style="{top:attached?`${(headerOffset??workspaceHeaderHeight)-workspaceHeaderHeight}px`:'14px',height:`${workspaceHeaderHeight}px`}" class="pomodoro-dock fixed z-40" :class="[navbarVisible?'translate-y-0 opacity-100':'-translate-y-full opacity-0 pointer-events-none',{'is-workspace-attached':attached}]">
      <div class="dock-layout" :class="{ 'only-controls': !$slots.profile }">
        <div v-if="$slots.profile" class="dock-balance" aria-hidden="true"></div>
        <div class="dock-session-controls" data-pomodoro-controls>
          <Timer class="dock-timer-icon" :size="17" :stroke-width="1.6" />
          <div class="dock-clock"><span class="dock-time" role="timer" aria-live="off" :aria-label="formattedTime">{{ formattedTime }}</span><button v-if="currentTarget" type="button" class="dock-target" :title="currentTarget.title" @click="emit('focus-task',currentTarget.workspace_id)">{{ currentTarget.title||t('pomoNotes.unavailableTask') }}</button></div>
          <div class="dock-modes" data-pomodoro-modes role="group" :aria-label="$t('pomodoro.modeSelect')"><button v-for="mode in modes" :key="mode.key" type="button" :aria-pressed="currentMode.key===mode.key" @click="setMode(mode)">{{ mode.name }}</button></div>
          <div class="dock-action-group">
            <button type="button" class="dock-toggle" :class="{'is-running':isRunning}" :disabled="starting||timer.clearing" :aria-label="remote?$t('pomoNotes.continueHere'):isRunning?$t('pomodoro.pause'):$t('pomodoro.start')" @click="toggleTimer"><Pause v-if="isRunning&&!remote" :size="14" /><Play v-else :size="14" /><span>{{ remote?$t('pomoNotes.continueHere'):isRunning?$t('pomodoro.pause'):$t('pomodoro.start') }}</span></button>
            <button type="button" class="dock-reset" :disabled="!canReset" :title="$t('pomodoro.reset')" :aria-label="$t('pomodoro.reset')" @click="resetTimer"><RotateCcw :size="15" :stroke-width="1.6" /></button>
            <button type="button" ref="dockOptions" class="timer-options-trigger" :aria-label="$t('pomodoro.controls')" :title="$t('pomodoro.controls')" aria-haspopup="menu" aria-controls="pomodoro-options" :aria-expanded="menuOpen" @click="toggleOptions" @keydown.down.prevent="toggleOptions"><MoreHorizontal :size="18" :stroke-width="1.7" /></button>
          </div>
      <div class="dock-progress absolute bottom-0 left-3 right-3 h-px bg-transparent overflow-hidden"><div class="h-full transition-all duration-1000 ease-linear" :class="isRunning?'bg-primary':'bg-muted-foreground/30'" :style="{width:`${progressPercentage}%`}"></div></div>
        </div>
        <div v-if="$slots.profile" class="dock-profile"><slot name="profile" /></div>
      </div>
    </div>
  </transition>

  <div ref="optionsMenu" id="pomodoro-options" :popover="nativeOptionsPopover ? 'auto' : undefined" :hidden="!nativeOptionsPopover && !menuOpen" :data-mobile-popover-open="!nativeOptionsPopover && menuOpen ? 'true' : undefined" :class="{ 'is-fallback-open': !nativeOptionsPopover && menuOpen }" role="menu" :aria-label="$t('pomodoro.controls')" class="timer-options-menu" tabindex="-1" :style="menuPosition" @toggle="handleMenuToggle" @keydown="menuKeydown">
    <div v-if="isExpanded" v-show="compactDock" class="timer-menu-modes" role="group" :aria-label="$t('pomodoro.modeSelect')"><button v-for="mode in modes" :key="mode.key" type="button" role="menuitemradio" :aria-checked="currentMode.key===mode.key" @click="setMode(mode);closeOptions()"><Timer :size="15" /><span>{{ mode.name }}</span><Check v-if="currentMode.key===mode.key" :size="13" /></button><div class="timer-menu-divider" role="separator"></div></div>
    <button type="button" v-if="!mobileSurface" role="menuitem" :aria-label="$t(isExpanded?'pomodoro.collapse':'pomodoro.expandToNavbar')" @click="setExpanded(!isExpanded)"><ArrowDown v-if="isExpanded" :size="15" /><ArrowUp v-else :size="15" /><span>{{ $t(isExpanded?'pomodoro.collapse':'pomodoro.expandToNavbar') }}</span></button>
    <button type="button" role="menuitem" @click="openFocus"><PomodoroViewIcon class="h-3.5 w-3.5" /><span>{{ $t('pomodoro.fullscreen') }}</span></button>
    <button type="button" role="menuitem" @click="openFocusRooms"><Users :size="15" /><span>{{ $t('focusRooms.menuEntry') }}</span></button>
    <div class="timer-menu-divider" role="separator"></div>
    <button type="button" role="menuitem" :disabled="starting||timer.clearing" @click="openSettingsDialog"><SlidersHorizontal :size="15" /><span>{{ $t('pomodoro.timerSettings') }}</span></button>
    <button v-if="currentTarget" type="button" role="menuitem" :disabled="starting||timer.clearing" @click="openTargetSettings"><Link2 :size="15" /><span>{{ $t('pomodoro.linkedSessionSettings') }}</span></button>
    <button v-if="musicStarted" type="button" role="menuitemcheckbox" class="timer-music-button" :aria-checked="musicPlaying" :aria-label="musicLabel" @click="toggleMusic"><Pause v-if="musicPlaying" :size="15" /><Music2 v-else :size="15" /><span>{{ musicLabel }}</span></button>
  </div>

  <PlanFocusSettings />
  <PomodoroFocus ref="focusView" :time="formattedTime" :mode="currentMode.name" :next-label="nextModeLabel" :durations="timer.durations" :target-duration="Boolean(currentTarget)" :target-title="timer.modeKey === 'focus' ? currentTarget?.title : undefined" :running="isRunning" :remote="remote" :progress="progressPercentage" :busy="starting || timer.clearing" :can-reset="canReset" :error="timer.error && timer.error !== 'REMOTE_ACTIVE' ? t(timer.errorMessageKey) : undefined" @toggle="toggleTimer" @reset="resetTimer" @next="advanceMode" @configure="configureFocusDurations" @target-settings="openTargetSettings" />

  <dialog
    ref="settingsDialog"
    @dblclick="event=>{if(isDialogBackdropDoubleClick(event))closeSettingsDialog()}"
    class="pomodoro-dialog w-[92vw] max-w-sm rounded-3xl border border-border/50 bg-card/95 backdrop-blur-2xl text-card-foreground shadow-2xl overflow-y-auto max-h-[85vh] p-5"
  >
    <PomodoroSettingsPanel
      show-close
      :durations="timer.durations"
      :target-duration="Boolean(currentTarget)"
      :running="isRunning"
      :remote="remote"
      :busy="starting || timer.clearing"
      :can-reset="canReset"
      @configure="configureFocusDurations"
      @target-settings="openTargetSettingsFromDialog"
      @close="closeSettingsDialog"
    />
  </dialog>
</template>

<script setup lang="ts">
import { isDialogBackdropDoubleClick } from '@/lib/utils'
import { ref, computed, nextTick, onMounted, onUnmounted, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { ArrowDown, ArrowUp, GripVertical, Settings, X, Check, MoreHorizontal, Music2, Pause, Play, Timer, Users, RotateCcw, Link2, SlidersHorizontal } from 'lucide-vue-next'
import PomodoroFocus from './PomodoroFocus.vue'
import PlanFocusSettings from './PlanFocusSettings.vue'
import PomodoroSettingsPanel from './PomodoroSettingsPanel.vue'
import PomodoroViewIcon from './PomodoroViewIcon.vue'
import { useI18n } from 'vue-i18n'
import { workspaceHeaderHeight } from '@/lib/navigationScroll'
import { useUIStore } from '@/stores/ui'
import { useFocusRoomsStore } from '@/stores/focusRooms'
import { usePomodoroStore, type TimerDurations, type ModeKey } from '@/features/pomodoro/stores/pomodoro'
interface Props { visible?: boolean; navbarVisible?: boolean; docked?: boolean; attached?: boolean; headerOffset?: number }
interface Emits { close: []; expand: []; collapse: []; 'focus-task': [workspace: string] }
interface TimerMode { key: ModeKey; name: string; label: string; duration: number }
const props = withDefaults(defineProps<Props>(), { visible: true, navbarVisible: true, docked: false })
const emit = defineEmits<Emits>()
const { t } = useI18n()
const timer = usePomodoroStore()
const ui = useUIStore()
const { isRunning, formattedTime, progressPercentage, canReset, currentTarget, remote, starting } = storeToRefs(timer)
const modes = computed<TimerMode[]>(() => [
  { key:'focus',name:t('pomodoro.focus'),label:'Pomodoro',duration:timer.durations.focus*60 },
  { key:'shortBreak',name:t('pomodoro.shortBreak'),label:'Rest',duration:timer.durations.shortBreak*60 },
  { key:'longBreak',name:t('pomodoro.longBreak'),label:'Long Rest',duration:timer.durations.longBreak*60 },
])
const currentMode = computed(() => ({ ...modes.value.find(mode=>mode.key===timer.modeKey)!, duration:timer.sessionSeconds }))
const nextModeLabel=computed(()=>t('pomodoro.nextSession',{mode:t(`pomodoro.${timer.nextMode}`)}))
const DEFAULT_PANEL_WIDTH = 376
const MIN_PANEL_WIDTH = 276
const MAX_PANEL_WIDTH = 540
const PANEL_WIDTH_STORAGE_KEY = 'pomodoro-panel-width-v1'
const resizeCorners = ['nw', 'ne', 'sw', 'se'] as const
type ResizeCorner = (typeof resizeCorners)[number]
function readSavedPanelWidth(): number | null {
  try {
    const raw = localStorage.getItem(PANEL_WIDTH_STORAGE_KEY)
    if (!raw) return null
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) return null
    return Math.round(Math.max(MIN_PANEL_WIDTH, Math.min(MAX_PANEL_WIDTH, parsed)))
  } catch { return null }
}
function savePanelWidth(width: number | null) {
  try {
    if (width === null) localStorage.removeItem(PANEL_WIDTH_STORAGE_KEY)
    else localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(width))
  } catch {}
}
const mobileSurface=ref(false)
const isExpanded = ref(props.docked)
const panel = ref<HTMLElement>()
const panelPosition = ref<{ '--panel-x': string; top: string }>()
const panelWidth = ref<number | null>(readSavedPanelWidth())
const resizing = ref(false)
const panelStyle = computed<Record<string, string>>(() => {
  const style: Record<string, string> = {}
  if(mobileSurface.value)return style
  if (panelPosition.value) {
    style['--panel-x'] = panelPosition.value['--panel-x']
    style.top = panelPosition.value.top
  }
  if (panelWidth.value !== null) {
    style['--panel-width'] = `${panelWidth.value}px`
    style['--panel-scale'] = (panelWidth.value / DEFAULT_PANEL_WIDTH).toFixed(4)
  }
  return style
})
let drag: { id: number; x: number; y: number } | undefined
let resize: { id: number; startX: number; startY: number; left: number; top: number; right: number; bottom: number; width: number; height: number; dirX: number; dirY: number; aspect: number } | undefined
let resizeObserver: ResizeObserver | undefined
function placePanel(x: number, y: number) {
  const card = panel.value
  if (!card) return
  const left = Math.max(8, Math.min(x, document.documentElement.clientWidth - card.offsetWidth - 8))
  const bottom = window.innerHeight - card.offsetHeight - 8
  const top = Math.max(8, Math.min(bottom, Math.max(64, y)))
  panelPosition.value = { '--panel-x': left + 'px', top: top + 'px' }
}
function fitPanel() {
  if (panel.value && panelPosition.value) placePanel(panel.value.offsetLeft, panel.value.offsetTop)
}
function centerPanel() {
  if (panel.value) placePanel((document.documentElement.clientWidth - panel.value.offsetWidth) / 2, (window.innerHeight - panel.value.offsetHeight) / 2)
}
function beginDrag(event: PointerEvent) {
  if (mobileSurface.value || !panel.value || event.button !== 0 || !event.isPrimary) return
  closeOptions()
  const grip = event.currentTarget as HTMLElement
  grip.setPointerCapture?.(event.pointerId)
  drag = { id: event.pointerId, x: event.clientX - panel.value.offsetLeft, y: event.clientY - panel.value.offsetTop }
}
function dragPanel(event: PointerEvent) {
  if (drag?.id === event.pointerId) placePanel(event.clientX - drag.x, event.clientY - drag.y)
}
function beginResize(corner: ResizeCorner, event: PointerEvent) {
  const card = panel.value
  if (!card || event.button !== 0 || !event.isPrimary) return
  event.stopPropagation()
  closeOptions()
  ;(event.currentTarget as HTMLElement)?.setPointerCapture?.(event.pointerId)
  const rect = card.getBoundingClientRect()
  const width = card.offsetWidth || rect.width || DEFAULT_PANEL_WIDTH
  const height = card.offsetHeight || rect.height || 260
  const left = rect.width ? rect.left : card.offsetLeft
  const top = rect.height ? rect.top : card.offsetTop
  resize = {
    id: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    dirX: corner.includes('e') ? 1 : -1,
    dirY: corner.includes('s') ? 1 : -1,
    aspect: height > 0 ? width / height : DEFAULT_PANEL_WIDTH / 260,
  }
  resizing.value = true
}
function resizePanel(event: PointerEvent) {
  if (!resize || resize.id !== event.pointerId) return
  const growX = (event.clientX - resize.startX) * resize.dirX
  const growY = (event.clientY - resize.startY) * resize.dirY * resize.aspect
  const delta = Math.abs(growX) >= Math.abs(growY) ? growX : growY
  const maxByViewportW = Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH, document.documentElement.clientWidth - 16))
  const maxByViewportH = Math.max(MIN_PANEL_WIDTH, Math.floor((window.innerHeight - 16) * resize.aspect))
  const maxW = Math.min(maxByViewportW, maxByViewportH)
  const nextWidth = Math.round(Math.max(MIN_PANEL_WIDTH, Math.min(maxW, resize.width + delta)))
  const nextHeight = Math.round(resize.height * (nextWidth / resize.width))
  const rawLeft = resize.dirX === -1 ? resize.right - nextWidth : resize.left
  const rawTop = resize.dirY === -1 ? resize.bottom - nextHeight : resize.top
  const nextLeft = Math.max(8, Math.min(rawLeft, Math.max(8, document.documentElement.clientWidth - nextWidth - 8)))
  const nextTop = Math.max(8, Math.min(rawTop, Math.max(8, window.innerHeight - nextHeight - 8)))
  panelWidth.value = nextWidth
  panelPosition.value = { '--panel-x': nextLeft + 'px', top: nextTop + 'px' }
}
function endResize(event?: PointerEvent) {
  if (!resize || (event && resize.id !== event.pointerId)) return
  resize = undefined
  resizing.value = false
  savePanelWidth(panelWidth.value)
  void nextTick(fitPanel)
}
function resetPanelSize() {
  panelWidth.value = null
  savePanelWidth(null)
  void nextTick(fitPanel)
}
function moveWithKeys(event: KeyboardEvent) {
  if (!panel.value) return
  if (event.key === 'Home') { event.preventDefault(); centerPanel(); return }
  const step = event.shiftKey ? 48 : 12
  const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
  const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
  if (dx || dy) {
    event.preventDefault()
    placePanel(panel.value.offsetLeft + dx, panel.value.offsetTop + dy)
  }
}
watch(panel, card => {
  drag = undefined
  resize = undefined
  resizing.value = false
  resizeObserver?.disconnect()
  if (card) {
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(fitPanel)
      resizeObserver.observe(card)
    }
    fitPanel()
  }
}, { flush: 'post' })
watch(() => props.visible, visible => { if (!visible) closeOptions() })
const panelOptions = ref<HTMLButtonElement>()
const dockOptions = ref<HTMLButtonElement>()
function focusControls() {
  const target = isExpanded.value ? dockOptions.value : panelOptions.value
  target?.focus({preventScroll:true})
}
defineExpose({ focusControls })
const compactDock = ref(false)
const optionsMenu=ref<HTMLElement>(),menuOpen=ref(false),nativeOptionsPopover=ref(false),menuPosition=ref<Record<string,string>>({left:'0px',top:'0px'})
let optionsTrigger:HTMLButtonElement|undefined,trackingOptions=false
function stopOptionsTracking(){
  if(!trackingOptions)return
  trackingOptions=false
  window.removeEventListener('resize',closeOptions)
  window.removeEventListener('scroll',handleOptionsScroll,true)
  document.removeEventListener('pointerdown',handleOptionsOutside,true)
  document.removeEventListener('focusin',handleOptionsOutside,true)
  optionsMenu.value?.removeEventListener('pomodolist:mobile-popover-back',handleOptionsBack)
}
function closeOptions(){
  if(nativeOptionsPopover.value){try{optionsMenu.value?.hidePopover?.()}catch{/* Already closed. */}}
  menuOpen.value=false;stopOptionsTracking()
}
function handleOptionsBack(event:Event){
  if(nativeOptionsPopover.value||!menuOpen.value)return
  event.preventDefault();closeOptions();optionsTrigger?.focus({preventScroll:true})
}
function handleOptionsOutside(event:Event){
  if(!menuOpen.value||nativeOptionsPopover.value)return
  const target=event.target
  if(target instanceof Node && (optionsMenu.value?.contains(target)||optionsTrigger?.contains(target)))return
  closeOptions()
}
function trackOptions(){
  if(trackingOptions)return
  trackingOptions=true
  window.addEventListener('resize',closeOptions)
  window.addEventListener('scroll',handleOptionsScroll,true)
  if(!nativeOptionsPopover.value){
    document.addEventListener('pointerdown',handleOptionsOutside,true)
    document.addEventListener('focusin',handleOptionsOutside,true)
    optionsMenu.value?.addEventListener('pomodolist:mobile-popover-back',handleOptionsBack)
  }
}
function positionOptions(){
  if(!optionsTrigger||!optionsMenu.value)return
  const rect=optionsTrigger.getBoundingClientRect()
  if(nativeOptionsPopover.value){
    // Retain desktop top-layer placement on browsers with native Popover.
    const width=240,height=optionsMenu.value.offsetHeight||300
    const side = panel.value?.getBoundingClientRect().right
    const x = side && side + width + 16 <= window.innerWidth ? side + 8 : rect.right-width
    menuPosition.value={left:Math.max(8,Math.min(window.innerWidth-width-8,x))+'px',top:Math.max(8,Math.min(window.innerHeight-height-8,rect.bottom+8))+'px'}
  }else{
    const viewport=window.visualViewport,vw=viewport?.width||window.innerWidth,vh=viewport?.height||window.innerHeight
    const leftEdge=viewport?.offsetLeft||0,topEdge=viewport?.offsetTop||0
    const width=Math.min(240,Math.max(0,vw-16)),maxHeight=Math.max(0,vh-16)
    const height=Math.min(maxHeight,optionsMenu.value.offsetHeight||300)
    const below=rect.bottom+8,above=(rect.top||rect.bottom)-height-8
    const targetY=below+height<=topEdge+vh-8?below:above
    menuPosition.value={left:Math.max(leftEdge+8,Math.min(leftEdge+vw-width-8,rect.right-width))+'px',
      top:Math.max(topEdge+8,Math.min(topEdge+vh-height-8,targetY))+'px',width:width+'px',maxHeight:maxHeight+'px'}
  }
  Object.assign(optionsMenu.value.style,menuPosition.value)
}
function visibleMenuItems(){return Array.from(optionsMenu.value?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)')||[]).filter(item=>item.getClientRects().length)}
async function toggleOptions(event:MouseEvent|KeyboardEvent){
  if(menuOpen.value){closeOptions();return}
  optionsTrigger=event.currentTarget as HTMLButtonElement
  compactDock.value = isExpanded.value && !optionsTrigger.closest('.dock-session-controls')?.querySelector('.dock-modes')?.getClientRects().length
  positionOptions()
  if(nativeOptionsPopover.value){
    try{optionsMenu.value?.showPopover?.()}catch{nativeOptionsPopover.value=false}
  }
  menuOpen.value=true
  // In a legacy WebView the fallback must first be rendered before measurement.
  await nextTick()
  if(!menuOpen.value)return
  positionOptions();trackOptions();(visibleMenuItems()[0]||optionsMenu.value)?.focus({preventScroll:true})
}
function handleMenuToggle(event:Event){if(!nativeOptionsPopover.value)return;menuOpen.value=(event as ToggleEvent).newState==='open';if(!menuOpen.value)stopOptionsTracking()}
function menuKeydown(event:KeyboardEvent){
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeOptions();optionsTrigger?.focus();return}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return
  const items=visibleMenuItems()
  if(!items.length)return
  event.preventDefault()
  const index=items.indexOf(document.activeElement as HTMLButtonElement),next=event.key==='Home'?0:event.key==='End'?items.length-1:(index+(event.key==='ArrowDown'?1:-1)+items.length)%items.length
  items[next]?.focus()
}
function handleOptionsScroll(event:Event){if(menuOpen.value&&!(event.target instanceof Node&&optionsMenu.value?.contains(event.target)))closeOptions()}

const settingsDialog = ref<HTMLDialogElement|null>(null)
const focusView=ref<InstanceType<typeof PomodoroFocus>>()
const clockParts=computed(()=>formattedTime.value.split(':'))
const musicStarted=computed(()=>Boolean(focusView.value?.musicStarted))
const musicPlaying=computed(()=>focusView.value?.soundStatus==='playing'||focusView.value?.soundStatus==='loading')
const musicLabel=computed(()=>t(musicPlaying.value?'pomodoro.pauseMusic':'pomodoro.playMusic'))
const focusRooms = useFocusRoomsStore()
function toggleMusic(){focusView.value?.toggleMusic();closeOptions()}
function openFocus(){closeOptions();void focusView.value?.open()}
function openFocusRooms(){closeOptions();focusRooms.dialogOpen=true}
function openSettingsDialog(){closeOptions();settingsDialog.value?.showModal()}
function closeSettingsDialog(){settingsDialog.value?.close()}
function openTargetSettingsFromDialog(){closeSettingsDialog();openTargetSettings()}
function openTargetSettings(){closeOptions();timer.openPlanSettings()}
watch(()=>props.navbarVisible,visible=>{if(!visible)closeOptions()})
watch(()=>props.docked,value=>{closeOptions();isExpanded.value=mobileSurface.value?false:value})
function setExpanded(value:boolean) { closeOptions();if(mobileSurface.value){isExpanded.value=false;return}isExpanded.value=value;if(value)emit('expand');else emit('collapse');void nextTick(focusControls) }
const configureFocusDurations=(value:TimerDurations)=>{if(!starting.value&&!timer.clearing)timer.configure(value)}
const setMode=async(mode:TimerMode)=>{await timer.setMode(mode.key);notifyFailure()}
const notifyFailure=()=>{if(timer.error&&timer.error!=='REMOTE_ACTIVE')ui.addToast(t(timer.errorMessageKey),'error')}
const toggleTimer=async()=>{await timer.toggleTimer();notifyFailure()}
const resetTimer=async()=>{await timer.resetTimer();notifyFailure()}
const advanceMode=async()=>{await timer.advanceMode();notifyFailure()}
watch(()=>timer.completionSequence,()=>{
  if(typeof Audio!=='undefined'){const audio=new Audio('/notification.mp3');void audio.play().catch(()=>{})}
  if('Notification' in window&&Notification.permission==='granted'){
    try{new Notification(t('pomodoro.timerComplete'),{body:t('pomodoro.sessionCompleted',{mode:t(`pomodoro.${timer.lastCompletedMode}`)})})}catch{}
  }
})
onMounted(()=>{nativeOptionsPopover.value=typeof optionsMenu.value?.showPopover==='function'&&typeof optionsMenu.value?.hidePopover==='function';mobileSurface.value=Boolean(document.querySelector?.('[data-mobile-app]'));if(mobileSurface.value)isExpanded.value=false;timer.init();window.addEventListener('resize',fitPanel)})
onUnmounted(()=>{window.removeEventListener('resize',fitPanel);resizeObserver?.disconnect();closeOptions();timer.shutdown()})
</script>

<style scoped>
.pomodoro-card {
  position:fixed;
  z-index:55;
  --card-w:min(var(--panel-width, 376px), calc(100% - 16px));
  --card-pad:clamp(10px, calc(15px * var(--panel-scale, 1)), 22px);
  width:var(--card-w);
  max-height:calc(100dvh - 16px);
  overflow:auto;
  overscroll-behavior:contain;
  --panel-start:var(--workspace-sidebar-inset, 8px);
  --panel-end:max(var(--panel-start),calc(100% - var(--workspace-right-inset, 8px) - var(--card-w)));
  left:clamp(var(--panel-start),var(--panel-x, 51%),var(--panel-end));
  top:clamp(8px,30vh,max(8px,100dvh - 320px));
  padding:0 var(--card-pad) var(--card-pad);
  background:hsl(var(--card));
  border:1px solid hsl(var(--border)/.85);
  border-radius:clamp(16px, calc(20px * var(--panel-scale, 1)), 26px);
  box-shadow:0 10px 30px hsl(var(--foreground)/.12),0 2px 6px hsl(var(--foreground)/.05);
}
.pomodoro-card.is-resizing { user-select:none; }
.panel-resize-handle {
  position:absolute;
  z-index:20;
  touch-action:none;
}
.panel-resize-handle.is-nw { top:0; left:0; width:11px; height:11px; cursor:nwse-resize; }
.panel-resize-handle.is-ne { top:0; right:0; width:11px; height:11px; cursor:nesw-resize; }
.panel-resize-handle.is-sw { bottom:0; left:0; width:16px; height:16px; cursor:nesw-resize; }
.panel-resize-handle.is-se { bottom:0; right:0; width:16px; height:16px; cursor:nwse-resize; }
.panel-resize-handle::after {
  content:'';
  position:absolute;
  width:10px;
  height:10px;
  border-color:hsl(var(--primary)/.55);
  border-style:solid;
  opacity:0;
  transition:opacity 150ms ease;
  pointer-events:none;
}
.panel-resize-handle.is-nw::after { top:3px; left:3px; border-width:2px 0 0 2px; border-top-left-radius:8px; }
.panel-resize-handle.is-ne::after { top:3px; right:3px; border-width:2px 2px 0 0; border-top-right-radius:8px; }
.panel-resize-handle.is-sw::after { bottom:3px; left:3px; border-width:0 0 2px 2px; border-bottom-left-radius:8px; }
.panel-resize-handle.is-se::after { bottom:3px; right:3px; border-width:0 2px 2px 0; border-bottom-right-radius:8px; }
.panel-resize-handle:hover::after,
.pomodoro-card.is-resizing .panel-resize-handle::after { opacity:1; }
.timer-bar { display:flex;align-items:center;gap:3px;margin:0 calc(-1 * var(--card-pad)) clamp(10px, calc(16px * var(--panel-scale, 1)), 22px);padding:clamp(3px, calc(5px * var(--panel-scale, 1)), 8px) clamp(8px, calc(11px * var(--panel-scale, 1)), 14px);border-bottom:1px solid hsl(var(--border)/.6);background:hsl(var(--muted)/.25);border-radius:clamp(15px, calc(19px * var(--panel-scale, 1)), 25px) clamp(15px, calc(19px * var(--panel-scale, 1)), 25px) 0 0 }
.timer-handle { flex:1;display:flex;align-items:center;gap:clamp(6px, calc(10px * var(--panel-scale, 1)), 12px);min-height:clamp(28px, calc(34px * var(--panel-scale, 1)), 42px);padding-inline:6px;cursor:grab;touch-action:none;user-select:none;font-size:clamp(12px, calc(13px * var(--panel-scale, 1)), 16px);font-weight:600 }
.timer-handle svg { color:hsl(var(--muted-foreground)) }
.timer-handle:active { cursor:grabbing }
.pomodoro-card button:focus-visible,.dock-session-controls button:focus-visible { outline:2px solid hsl(var(--primary));outline-offset:-2px }
@media(max-width:639px){.pomodoro-card{left:var(--panel-x, max(8px,calc(50% - var(--card-w) / 2)));top:max(8px,calc(100dvh - 360px))}}
:global([data-mobile-app] .pomodoro-card){left:8px;right:8px;top:auto!important;bottom:calc(var(--mobile-bottom-space,64px) + 8px);width:auto;max-height:calc(100dvh - var(--mobile-bottom-space,64px) - 72px)}
:global([data-mobile-app] .timer-handle){touch-action:manipulation;cursor:default;min-height:44px}
:global([data-mobile-app] .timer-bar :is(.timer-options-trigger,.timer-close)),
:global([data-mobile-app] .compact-mode-tabs button),
:global([data-mobile-app] .pomodoro-card-actions button){min-height:44px}
:global([data-mobile-app] .timer-bar :is(.timer-options-trigger,.timer-close)){min-width:44px}
@media(max-height:420px){.timer-bar{margin-bottom:8px}.pomodoro-card-body{margin-bottom:6px}.pomodoro-card{padding-bottom:10px}}
.compact-mode-tabs{max-width:100%}
.compact-mode-tabs button{padding:clamp(3px, calc(4px * var(--panel-scale, 1)), 6px) clamp(7px, calc(10px * var(--panel-scale, 1)), 16px);font-size:clamp(10px, calc(11px * var(--panel-scale, 1)), 14px)}
.pomodoro-card-body{padding-block:clamp(4px, calc(8px * var(--panel-scale, 1)), 14px);margin-bottom:clamp(10px, calc(16px * var(--panel-scale, 1)), 24px)}
.pomodoro-card-time{display:inline-flex;align-items:baseline;max-width:100%;border-radius:12px;font-family:'Segoe UI Variable Display','SF Pro Display','Helvetica Neue',sans-serif;font-size:clamp(44px, calc(64px * var(--panel-scale, 1)), 96px);font-weight:300;line-height:1.05;letter-spacing:-.055em;font-variant-numeric:tabular-nums;white-space:nowrap}
.pomodoro-card-colon{color:inherit;letter-spacing:0;transform:translateY(-.08em)}
.pomodoro-card-actions{gap:clamp(6px, calc(8px * var(--panel-scale, 1)), 12px)}
.pomodoro-card-actions button{padding-block:clamp(7px, calc(10px * var(--panel-scale, 1)), 14px);font-size:clamp(11px, calc(12px * var(--panel-scale, 1)), 15px);border-radius:clamp(10px, calc(12px * var(--panel-scale, 1)), 16px)}
.timer-options-trigger,.timer-close{display:inline-flex;flex-shrink:0;align-items:center;justify-content:center;width:32px;height:32px;border-radius:10px;color:hsl(var(--muted-foreground));transition:background 160ms,color 160ms}
.timer-options-trigger:hover,.timer-options-trigger[aria-expanded=true],.timer-close:hover{background:hsl(var(--muted)/.8);color:hsl(var(--foreground))}
@media(max-width:400px){.compact-mode-tabs button{padding-inline:5px;font-size:10px}}
.pomodoro-dock{left:76px;right:12px;pointer-events:none;transition:transform 240ms cubic-bezier(.22,1,.36,1),opacity 180ms ease}
.dock-layout{display:grid;grid-template-columns:minmax(48px,1fr) auto minmax(48px,1fr);height:100%;align-items:center;gap:10px;padding:0 12px}
.dock-session-controls{position:relative;display:flex;align-items:center;justify-content:center;min-width:0;height:100%;gap:12px;padding:0 16px;overflow:hidden;pointer-events:auto;border:1px solid hsl(var(--border)/.6);border-radius:18px;background:hsl(var(--card)/.9);backdrop-filter:blur(24px);box-shadow:0 6px 24px rgb(0 0 0/.04)}
.dock-timer-icon{flex-shrink:0;color:hsl(var(--muted-foreground))}
.dock-clock{display:flex;flex-direction:column;align-items:flex-start;min-width:66px;max-width:136px}
.dock-time{font-size:21px;font-weight:500;font-variant-numeric:tabular-nums;letter-spacing:-.035em;line-height:1.15;color:hsl(var(--foreground))}
.dock-target{max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;margin-top:2px;font-size:9px;line-height:1.2;text-align:left;color:hsl(var(--muted-foreground))}
.dock-target:hover{color:hsl(var(--foreground))}
.dock-modes{display:flex;align-items:center;gap:2px;padding:3px;border:1px solid hsl(var(--border)/.4);border-radius:999px;background:hsl(var(--muted)/.3)}
.dock-modes button{padding:5px 10px;border-radius:999px;white-space:nowrap;font-size:10px;color:hsl(var(--muted-foreground));transition:background 160ms,color 160ms}
.compact-mode-tabs button,.dock-modes button{color:hsl(var(--muted-foreground));font-weight:500;transition:background 160ms,color 160ms,box-shadow 160ms}
.compact-mode-tabs button:hover:not([aria-pressed=true]),.dock-modes button:hover:not([aria-pressed=true]){background:hsl(var(--primary)/.055);color:hsl(var(--foreground))}
.compact-mode-tabs button[aria-pressed=true],.dock-modes button[aria-pressed=true]{background:hsl(var(--primary)/.12);color:hsl(var(--foreground));font-weight:600;box-shadow:inset 0 0 0 .5px hsl(var(--primary)/.16),0 1px 2px rgb(0 0 0/.025)}
.dock-action-group{display:flex;align-items:center;gap:4px;padding-left:10px;border-left:1px solid hsl(var(--border)/.5)}
.dock-toggle{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:30px;padding:6px 13px;border-radius:999px;background:hsl(var(--primary));color:hsl(var(--primary-foreground));font-size:11px;font-weight:500;white-space:nowrap}
.dock-toggle.is-running{background:hsl(var(--primary)/.09);color:hsl(var(--foreground))}
.dock-reset{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9px;color:hsl(var(--muted-foreground))}.dock-reset:hover:not(:disabled){background:hsl(var(--muted)/.5);color:hsl(var(--foreground))}
.dock-layout.only-controls{display:flex;justify-content:center;padding:3px 0;container-type:inline-size}
@container(max-width:570px){.dock-modes,.dock-timer-icon{display:none}.dock-session-controls{gap:8px;padding-inline:8px}}
@container(max-width:330px){.dock-toggle>span{display:none}.dock-toggle{padding:6px}.dock-clock{min-width:52px;max-width:90px}.dock-action-group{gap:0;padding-left:3px}}
.dock-profile{pointer-events:auto;display:flex;justify-content:flex-end;align-items:center;min-width:0}
.pomodoro-dock.is-workspace-attached{transform:none;transition:opacity 180ms ease}.dock-progress{opacity:.65}
@media(min-width:640px){.pomodoro-dock{right:24px;left:76px}}
@media(min-width:1024px){.pomodoro-dock{left:var(--workspace-sidebar-inset,24px)}}
@media(max-width:799px){.dock-modes{display:none}.dock-timer-icon{display:none}.dock-session-controls{gap:10px}.dock-clock{max-width:110px}}
@media(max-width:639px){.dock-layout{grid-template-columns:minmax(0,1fr) auto;gap:6px;padding-inline:8px}.dock-balance{display:none}.dock-session-controls{gap:6px;padding-inline:8px}.dock-action-group{gap:0;padding-left:4px}.dock-toggle{width:30px;padding:6px}.dock-toggle>span{display:none}.dock-clock{min-width:48px;max-width:100px}.dock-time{font-size:20px}}
.timer-options-menu{position:fixed;inset:auto;margin:0;width:240px;max-width:calc(100vw - 16px);max-height:calc(100dvh - 16px);overflow:auto;padding:5px;border:1px solid hsl(var(--border)/.65);border-radius:14px;background:hsl(var(--card));color:hsl(var(--foreground));box-shadow:0 12px 36px rgb(0 0 0/.1);opacity:0;transform:translateY(-4px);transition:opacity 140ms,transform 180ms cubic-bezier(.22,1,.36,1),display 180ms allow-discrete,overlay 180ms allow-discrete}
.timer-options-menu:popover-open{opacity:1;transform:none}
/* Separate rule: a Chromium version without :popover-open drops a selector
   list containing it. The fallback must never remain invisibly clickable. */
.timer-options-menu[hidden]{display:none!important}
.timer-options-menu.is-fallback-open{display:block;opacity:1;transform:none;z-index:90}
.timer-options-menu.is-fallback-open button{min-height:44px}
.timer-options-menu button{display:flex;width:100%;align-items:center;gap:10px;padding:10px;border-radius:9px;text-align:left;font-size:12px;color:hsl(var(--muted-foreground));transition:background 150ms,color 150ms}
.timer-options-menu button>svg{flex-shrink:0}.timer-options-menu button>span{flex:1}
.timer-options-menu button:hover:not(:disabled),.timer-options-menu button:focus-visible{background:hsl(var(--primary)/.06);color:hsl(var(--foreground));outline:none}
.timer-menu-divider{height:1px;margin:4px 7px;background:hsl(var(--border)/.45)}
@starting-style{.timer-options-menu:popover-open{opacity:0;transform:translateY(-4px)}}
.teleportLift-enter-active, .teleportLift-leave-active { transition: opacity 180ms ease, transform 220ms cubic-bezier(.22,1,.36,1); }
.teleportLift-enter-from[data-teleport='compact'], .teleportLift-leave-to[data-teleport='compact'] { opacity: 0; transform: translateY(-8px) scale(.98); }
.teleportLift-enter-from[data-teleport='expanded'], .teleportLift-leave-to[data-teleport='expanded'] { opacity: 0; transform: translateY(-100%); }
button:focus-visible { outline: 2px solid hsl(var(--primary) / .45); outline-offset: 3px; }
@media (prefers-reduced-motion: reduce) {
  .pomodoro-dock, .timer-options-menu, .timer-options-trigger, .teleportLift-enter-active, .teleportLift-leave-active, .customPanel-enter-active, .customPanel-leave-active { transition: none !important; }
  .teleportLift-enter-from[data-teleport='compact'], .teleportLift-leave-to[data-teleport='compact'] { transform: none; }
}
.pomodoro-dialog { overflow: hidden; }
.pomodoro-dialog::backdrop { background: rgb(2 6 23 / 0.5); backdrop-filter: blur(8px); }
.preset-radio { width: 1.1rem; height: 1.1rem; border-radius: 9999px; border: 1.5px solid hsl(var(--border)); background: hsl(var(--card)); position: relative; flex-shrink: 0; transition: border-color 160ms ease, box-shadow 160ms ease; }
.preset-radio::after { content: ''; position: absolute; inset: 3px; border-radius: inherit; background: hsl(var(--primary)); transform: scale(0); opacity: 0; transition: transform 160ms ease, opacity 160ms ease; }
.preset-radio[data-selected='true'] { border-color: hsl(var(--primary)); box-shadow: 0 0 0 3px hsl(var(--primary) / 0.1); }
.preset-radio[data-selected='true']::after { transform: scale(1); opacity: 1; }

.modern-range {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 4px;
  border-radius: 9999px;
  background: hsl(var(--muted));
  outline: none;
  cursor: pointer;
  background: linear-gradient(
    to right,
    hsl(var(--primary)) 0%,
    hsl(var(--primary)) var(--range-progress, 0%),
    hsl(var(--muted)) var(--range-progress, 0%),
    hsl(var(--muted)) 100%
  );
}
.modern-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: hsl(var(--card));
  border: 2px solid hsl(var(--primary));
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
  transition: transform 0.2s;
}
.modern-range::-webkit-slider-thumb:hover { transform: scale(1.1); }
.modern-range::-moz-range-thumb {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: hsl(var(--card));
  border: 2px solid hsl(var(--primary));
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
}

.customPanel-enter-active, .customPanel-leave-active { transition: opacity 150ms ease, transform 150ms ease; }
.customPanel-enter-from, .customPanel-leave-to { opacity: 0; transform: translateY(-5px); }
button:disabled { opacity: 0.5; cursor: not-allowed; }
</style>

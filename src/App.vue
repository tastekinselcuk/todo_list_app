<template>
  <div v-if="initializingAuth" class="min-h-screen bg-gradient-to-br from-background to-muted flex items-center justify-center">
    <div class="text-center">
      <div class="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      <p class="text-muted-foreground mt-4 font-medium">{{ $t('app.loading') }}</p>
    </div>
  </div>

  <LoginSignup v-else-if="!authStore.isAuthenticated || authStore.nativeRecoveryPending" />

  <MfaGate v-else @verified="workspaces.load()">
  <div v-if="!workspaces.loaded || workspaces.scopeReady === false" class="min-h-screen bg-gradient-to-br from-background to-muted flex items-center justify-center p-6">
    <div class="max-w-md space-y-4 text-center">
      <p class="text-sm text-muted-foreground">{{ workspaces.error || workspaces.sharingError ? $t('workspaces.loadFailed') : $t('app.loading') }}</p>
      <button v-if="workspaces.error || workspaces.sharingError" type="button" :disabled="workspaces.busy" class="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground" @click="workspaces.loaded ? workspaces.refreshBindings(workspaces.activeId, true) : workspaces.load()">{{ $t('workspaces.retry') }}</button>
      <button v-if="workspaces.error || workspaces.sharingError" type="button" class="ml-3 text-xs text-muted-foreground" @click="authStore.logout()">{{ $t('app.signOut') }}</button>
    </div>
  </div>

  <div v-else :data-app-screen="currentView" :data-mobile-app="mobileBuild ? '' : undefined" :style="mobileBuild ? { '--mobile-bottom-space': mobileBottomSpace + 'px' } : undefined" class="bg-gradient-to-br from-background to-muted relative selection:bg-primary/30" :class="currentView === 'chat' ? 'h-dvh max-h-dvh overflow-hidden' : 'min-h-screen'">
    
    <WorkspaceRail v-if="!mobileBuild" :model-value="currentWorkspaceModule" :active-view="currentWorkspaceView || targetWorkspaceView" :active-page="currentView" :enabled="enabledModules" :workspace-name="workspaces.active?.name" :chat-unread-count="chatStore.totalUnreadCount" @update:model-value="goToWorkspace" @search="openWorkspaceAction('search')" @trash="openWorkspaceAction('trash')" @voice="navigate('voice')" @chat="navigate('chat')" @settings="navigate('settings')" @manage="openWorkspaceSettings" />

    <header v-if="mobileBuild" class="mobile-app-header">
      <div class="mobile-header-title"><WorkspacePicker @manage="openWorkspaceSettings" /><h1>{{ mobileTitle }}</h1></div>
      <MobileAccountMenu @profile="openProfile()" @settings="navigate('settings')" @logout="handleLogout('local')">
        <button v-if="timerAvailable" ref="clockButton" type="button" data-pomodoro-toggle class="mobile-icon mobile-clock" :aria-expanded="controlsVisible" :aria-label="clockLabel + ' · ' + focusTimer.formattedTime" @click="toggleTimerPanel"><Clock3 :size="21" /><span v-if="hasActiveFocus">{{ focusTimer.formattedTime }}</span></button>
      </MobileAccountMenu>
    </header>
    <Teleport v-if="!mobileBuild" :to="actionsHost" :disabled="!actionsHost">
      <UserProfileMenu :class="{ 'app-profile': !actionsHost }" :active-view="currentView" :visible="!!actionsHost || isNavbarVisible" :embedded="!!actionsHost" :docked="isTimerDocked" @profile="openProfile()" @settings="navigate('settings')" @edit="openProfile()" @logout="handleLogout('local')" @reveal="revealNavigation">
        <button v-if="timerAvailable" ref="clockButton" type="button" data-pomodoro-toggle class="app-clock"
          :aria-expanded="controlsVisible" :aria-controls="timerOpen ? 'pomodoro-panel' : undefined"
          :aria-label="clockLabel + ' · ' + focusTimer.formattedTime" :title="clockLabel" @click="toggleTimerPanel">
          <Clock3 :size="17" :stroke-width="1.7" />
          <span v-if="!isTimerDocked || !isNavbarVisible">{{ focusTimer.formattedTime }}</span>
        </button>
      </UserProfileMenu>
    </Teleport>

    <PomodoroTimer ref="timerPanel" :visible="timerOpen" :navbar-visible="isNavbarVisible" :docked="isTimerDocked" :attached="workspacePinned" :header-offset="headerOffset"
      @expand="placeTimer(true)" @collapse="placeTimer(false)" @close="hideTimerPanel" @focus-task="openFocusTask" />

    <div class="app-content workspace-layout px-4 sm:px-6"
      :data-page-layout="currentView !== 'workspace' ? '' : undefined"
      :data-chat-full="currentView === 'chat' && !isTimerDocked ? '' : undefined"
      :data-docked="isTimerDocked ? '' : undefined"
      :class="currentView === 'chat' ? 'h-dvh overflow-hidden pb-2.5 flex flex-col' : currentView === 'profile' ? 'pb-10' : currentView === 'workspace' ? 'pb-2.5' : 'pb-8'"
      :style="{ '--app-top-space': topSpace }">
      <transition name="fade-slide" mode="out-in">
        
        <VoiceRoomsView v-if="currentView === 'voice'" @enter-workspace="goToWorkspace" />

        <ChatView v-else-if="currentView === 'chat'" @enter-workspace="goToWorkspace" />

        <AnalyticsView v-else-if="currentView === 'analytics'" :initial-section="analyticsSection" :finance-month="analyticsFinanceMonth" @enter-workspace="goToWorkspace" />

        <ProfileView v-else-if="currentView === 'profile'" :user-id="activeProfileUserId" :username="activeProfileUsername" :can-go-back="true" :docked-header="isTimerDocked" @back="navigate(profileReturnView)" @open-settings="navigate('settings')" @open-chat="navigate('chat')" @open-profile="openProfile" @resolved="handleProfileResolved" @logout="handleLogout" />

        <div v-else-if="currentView === 'settings'" class="min-w-0">
          <WorkspaceCustomizer :focus-account="accountFocusRequest" :focus-workspaces="workspaceFocusRequest" :initial-section="settingsSection" @section-change="handleSettingsSectionChange" @open-profile="openProfile()" @logout="handleLogout" />
        </div>

        <div v-else-if="currentView === 'workspace'" class="mx-auto w-full min-w-0">
          <WorkspaceTabs ref="workspaceTabs" :key="workspaces.sessionKey" :initialTab="targetWorkspaceTab" :initial-view="targetWorkspaceView" :navigation-request="workspaceNavigationRequest" :header-inset="mobileBuild ? 0 : isTimerDocked && isNavbarVisible ? workspaceHeaderHeight : 0" :bottom-inset="mobileBuild ? mobileBottomSpace + 10 : 10" @pinned="workspacePinned = $event" @header-offset="headerOffset = $event" @active-module="rememberWorkspaceModule" @active-view="rememberWorkspaceView" @trash-change="handleTrashChange" @manage-workspaces="openWorkspaceSettings" @open-finance-analysis="openFinanceAnalysis" />
        </div>

      </transition>
    </div>

    <MobileNavigation v-if="mobileBuild" :active="mobileTab" :current-module="currentWorkspaceModule" :current-view="currentWorkspaceView || targetWorkspaceView" :enabled="enabledModules" :workspace-name="workspaces.active?.name" :unread-count="chatStore.totalUnreadCount" @module="goToWorkspace" @chat="navigate('chat')" @voice="navigate('voice')" @action="openWorkspaceAction" @manage="openWorkspaceSettings" @height="mobileBottomSpace = $event" />
    <ToastContainer />
    <ConfirmModal />
    <SharingDialog />
    <FocusRoomDialog />
    <VoiceRoomPanel />
    <ProfilePhotoLightbox />
    
  </div>
  </MfaGate>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, watch, nextTick, defineAsyncComponent } from 'vue'
import WorkspacePicker from '@/components/ui/WorkspacePicker.vue'
import MobileNavigation from '@/features/mobile/components/MobileNavigation.vue'
import MobileAccountMenu from '@/features/mobile/components/MobileAccountMenu.vue'
import '@/features/mobile/mobile.css'
import WorkspaceRail from '@/components/ui/WorkspaceRail.vue'
import UserProfileMenu from '@/components/ui/UserProfileMenu.vue'
import { createNavigationScrollState, updateNavigationScroll, workspaceHeaderHeight } from '@/lib/navigationScroll'
import { useAuthStore } from '@/stores/auth'
import { useThemeStore } from '@/stores/theme'
import { useSettingsStore } from '@/stores/settings'
import { useUIStore } from '@/stores/ui'
import { useI18n } from 'vue-i18n'
import { useWorkspacesStore } from '@/stores/workspaces'
import { startWorkspaceReminders } from '@/lib/workspaceReminders'
import { useSharingStore } from '@/stores/sharing'
import { useChatStore } from '@/stores/chat'
import { useProfileStore } from '@/stores/profile'
import { usePresenceStore } from '@/stores/presence'
import { Clock3 } from 'lucide-vue-next'
import { supabase } from '@/lib/supabase'
import { navigationModules } from '@/lib/moduleCatalog'
import { discardStoredInputDrafts } from '@/lib/storage'
import SharingDialog from '@/components/SharingDialog.vue'
import FocusRoomDialog from '@/features/pomodoro/components/FocusRoomDialog.vue'
import VoiceRoomPanel from '@/components/ui/VoiceRoomPanel.vue'
import ProfilePhotoLightbox from '@/components/ui/ProfilePhotoLightbox.vue'
import { PUBLIC_PROFILE_EVENT, type PublicProfileRequest } from '@/lib/publicProfile'
import { appRouteTitle, buildAppPath, normalizeSettingsSection, parseAppPath, readBrowserPath, writeBrowserPath, type AppRoute, type SettingsSection } from '@/lib/appRouter'
import type { PublicProfile } from '@/stores/profile'
import MfaGate from '@/components/MfaGate.vue'

const VoiceRoomsView=defineAsyncComponent(()=>import('@/views/VoiceRoomsView.vue'))
const ChatView=defineAsyncComponent(()=>import('@/views/ChatView.vue'))
const AnalyticsView=defineAsyncComponent(()=>import('@/views/AnalyticsView.vue'))
const ProfileView=defineAsyncComponent(()=>import('@/views/ProfileView.vue'))
import WorkspaceTabs from '@/views/WorkspaceTabs.vue'
import LoginSignup from '@/views/LoginSignup.vue'
import PomodoroTimer from "@/features/pomodoro/components/PomodoroTimer.vue"
import { usePomodoroStore } from '@/features/pomodoro/stores/pomodoro'
const WorkspaceCustomizer=defineAsyncComponent(()=>import('@/views/WorkspaceCustomizer.vue'))
import ToastContainer from '@/components/ui/ToastContainer.vue'
import ConfirmModal from '@/components/ui/ConfirmModal.vue'
import { calendarReturn } from '@/features/tasks/lib/connectedCalendars'

const authStore = useAuthStore()
const initializingAuth = ref(true)
const themeStore = useThemeStore()
const settingsStore = useSettingsStore()
const uiStore = useUIStore()
const workspaces = useWorkspacesStore()
const focusTimer = usePomodoroStore()
const sharing = useSharingStore()
const chatStore = useChatStore()
const profileStore = useProfileStore()
const presenceStore = usePresenceStore()
const { t } = useI18n()
watch(() => `${authStore.user?.id || ''}:${authStore.sessionPersistent}`, () => {
  if (authStore.user && authStore.sessionPersistent === false) uiStore.addToast(t('auth.sessionTemporary'), 'warning')
})

const isNavbarExpanded = computed({ get: () => settingsStore.isPomodoroDocked, set: value => { settingsStore.isPomodoroDocked = value } })
const calendarConnectionResult = typeof window !== 'undefined' && window.location?.href ? calendarReturn(window.location.href) : null
let pendingCalendarReturn=Boolean(calendarConnectionResult)
const initialBrowserRoute: AppRoute | null = calendarConnectionResult ? null : parseAppPath(readBrowserPath())
let pendingInitialRoute: AppRoute | null = initialBrowserRoute
let stopNativeAuthRouting: (()=>void) | undefined
let pendingNativeRoute: { userId: string; route: AppRoute } | null = null
let nativeRoutingDisposed = false
let isApplyingRoute = false
const routeReady = ref(false)
const currentView = ref<'workspace' | 'voice' | 'chat' | 'analytics' | 'settings' | 'profile'>('workspace')
const activeProfileUserId = ref<string | null>(null)
const activeProfileUsername = ref<string | null>(null)
const activeProfileLabel = ref<string>('')
const workspaceTrashOpen = ref(false)
const profileReturnView = ref<'workspace' | 'voice' | 'chat' | 'analytics' | 'settings'>('workspace')
const enabledModules = computed<string[]>(() => navigationModules.filter(module => settingsStore.isModuleActive(module.id)).map(module => module.id))
const workspaceTabs = ref<InstanceType<typeof WorkspaceTabs>>()
const pendingWorkspaceAction = ref<'search' | 'trash' | null>(null)
const pendingOpenItem = ref<{ module: string; record_id?: string; view?: string } | null>(null)
const currentWorkspaceModule = ref(calendarConnectionResult?'tasks':'plans')
const currentWorkspaceView = ref<string>()
const mobileBuild = import.meta.env.MODE === 'mobile'
const mobileBottomSpace = ref(64)
const mobileModuleViews = new Map<string,string>()
const mobileScrollPositions = new Map<string,number>()
let restoreMobileScrollTimer: ReturnType<typeof setTimeout> | undefined
function cancelMobileScrollRestore() { clearTimeout(restoreMobileScrollTimer); restoreMobileScrollTimer=undefined }
function mobileScrollKey(view:string) { return view==='workspace' ? 'workspace:'+currentWorkspaceModule.value+':'+(currentWorkspaceView.value||targetWorkspaceView.value||'') : view }
function restoreMobileScroll(top:number) {
  cancelMobileScrollRestore()
  const scope=workspaces.sessionKey
  const page=currentView.value
  const started=Date.now()
  const restore=()=>{
    if(workspaces.sessionKey!==scope || currentView.value!==page) return
    window.scrollTo({top,behavior:'instant'})
    // Wait briefly for lazy modules to settle, without overriding a touch
    // or another navigation. Never persist this state across a user/scope.
    if(window.scrollY+2<top && Date.now()-started<900) restoreMobileScrollTimer=setTimeout(restore,50)
  }
  restoreMobileScrollTimer=setTimeout(restore,30)
}
const mobileTab = computed(() => currentView.value === 'chat' ? 'chat' : currentView.value === 'voice' ? 'voice' : currentView.value === 'workspace' ? currentWorkspaceModule.value === 'tasks' && (currentWorkspaceView.value || targetWorkspaceView.value) === 'calendar' ? 'calendar' : 'modules' : null)
const mobileTitle = computed(() => currentView.value === 'workspace' ? t('workspace.modules.' + currentWorkspaceModule.value + 'Name') : currentView.value === 'chat' ? t('mobile.messages') : currentView.value === 'voice' ? t('voiceRooms.title') : currentView.value === 'profile' ? t('account.title') : currentView.value === 'analytics' ? t('app.analytics') : t('app.settings'))
function rememberWorkspaceModule(module:string){
  if(currentWorkspaceModule.value!==module){currentWorkspaceView.value=undefined;targetWorkspaceView.value=undefined}
  currentWorkspaceModule.value=module
  targetWorkspaceTab.value=undefined
}
function rememberWorkspaceView(module:string,view:string){if(mobileBuild)mobileModuleViews.set(module,view);if(currentWorkspaceModule.value===module){currentWorkspaceView.value=view;targetWorkspaceView.value=undefined}}
const workspacePinned = ref(false)
const headerOffset = ref(workspaceHeaderHeight)
const analyticsSection=ref<'activity'|'finance'>('activity')
const analyticsFinanceMonth=ref<string>()
function openFinanceAnalysis(month?:string){navigate('analytics');analyticsFinanceMonth.value=month;analyticsSection.value='finance'}
const hasActiveFocus = computed(() => focusTimer.canReset || focusTimer.starting || focusTimer.clearing)
const actionsHost = computed(() => currentView.value === 'workspace' ? workspaceTabs.value?.actionsHost : undefined)
const isNavbarVisible = ref(true)
const clockButton = ref<HTMLButtonElement>()
const timerPanel = ref<InstanceType<typeof PomodoroTimer>>()
const timerAvailable = computed(() => settingsStore.isModuleActive('pomodoro') || hasActiveFocus.value)
// Hiding the controls never resets the timer or changes the saved placement.
const panelVisible = ref<boolean>()
const timerOpen = computed(() => timerAvailable.value && (panelVisible.value ?? (isNavbarExpanded.value || hasActiveFocus.value)))
const isTimerDocked = computed(() => !mobileBuild && timerOpen.value && isNavbarExpanded.value)
const controlsVisible = computed(() => timerOpen.value && (!isTimerDocked.value || isNavbarVisible.value))
const clockLabel = computed(() => t(controlsVisible.value ? 'pomodoro.hidePanel' : 'pomodoro.showPanel'))
const topSpace = computed(() => {
  if (currentView.value === 'workspace') return isTimerDocked.value ? workspaceHeaderHeight + 'px' : '10px'
  if (currentView.value === 'chat') return isTimerDocked.value ? '4.5rem' : '0.625rem'
  return isTimerDocked.value ? '5rem' : '4.25rem'
})
function toggleTimerPanel() {
  panelVisible.value = !controlsVisible.value
  revealNavigation()
  if (panelVisible.value) void nextTick(() => timerPanel.value?.focusControls())
}
function hideTimerPanel() {
  panelVisible.value = false
  revealNavigation()
  nextTick(() => clockButton.value?.focus({ preventScroll: true }))
}
function placeTimer(docked: boolean) {
  panelVisible.value = true
  isNavbarExpanded.value = docked
  revealNavigation()
}
watch(() => focusTimer.currentTarget?.id, id => {
  if (id && focusTimer.isRunning) panelVisible.value = true
})
watch(() => authStore.user?.id, () => { panelVisible.value = undefined })
const targetWorkspaceTab = ref<string | undefined>(calendarConnectionResult?'tasks':undefined)
const targetWorkspaceView = ref<string | undefined>(calendarConnectionResult?'calendar':undefined)
const workspaceNavigationRequest = ref(0)
const accountFocusRequest = ref(0)
const workspaceFocusRequest = ref(0)
const settingsSection=ref<string>('general')
function openProfile(userId?: string | null, username?: string | null) {
  if (currentView.value !== 'profile') {
    profileReturnView.value = currentView.value
  }
  const ownId = authStore.user?.id || null
  const isSelf = (!userId && !username) || Boolean(ownId && userId === ownId)
  activeProfileLabel.value = ''
  if (isSelf) {
    activeProfileUserId.value = ownId
    activeProfileUsername.value = null
  } else {
    activeProfileUserId.value = userId || null
    activeProfileUsername.value = username || null
  }
  pendingWorkspaceAction.value = null
  workspaceTrashOpen.value = false
  revealNavigation()
  currentView.value = 'profile'
}
function handleProfileResolved(resolved: PublicProfile) {
  activeProfileUserId.value = resolved.id
  activeProfileLabel.value = resolved.display_name || (resolved.username ? `@${resolved.username}` : '')
  if (resolved.is_owner) {
    activeProfileUsername.value = null
  } else if (resolved.username) {
    activeProfileUsername.value = resolved.username
  }
  syncBrowserRoute('replace')
}
function handleSettingsSectionChange(section: SettingsSection) {
  settingsSection.value = normalizeSettingsSection(section)
}
function handleTrashChange(open: boolean) {
  workspaceTrashOpen.value = open
}
function buildCurrentRoute(): AppRoute {
  switch (currentView.value) {
    case 'voice':
      return { view: 'voice' }
    case 'chat':
      return { view: 'chat' }
    case 'analytics':
      return { view: 'analytics', section: analyticsSection.value }
    case 'settings':
      return { view: 'settings', section: normalizeSettingsSection(settingsSection.value) }
    case 'profile': {
      const ownId = authStore.user?.id || null
      if (!activeProfileUsername.value && (!activeProfileUserId.value || activeProfileUserId.value === ownId)) {
        return { view: 'profile', self: true }
      }
      if (activeProfileUsername.value) {
        return { view: 'profile', username: activeProfileUsername.value }
      }
      if (activeProfileUserId.value) {
        return { view: 'profile', userId: activeProfileUserId.value }
      }
      return { view: 'profile', self: true }
    }
    case 'workspace':
    default: {
      if (workspaceTrashOpen.value) {
        return { view: 'workspace', module: currentWorkspaceModule.value || 'plans', action: 'trash' }
      }
      return {
        view: 'workspace',
        module: currentWorkspaceModule.value || 'plans',
        ...(currentWorkspaceView.value || targetWorkspaceView.value ? { subView: currentWorkspaceView.value || targetWorkspaceView.value } : {}),
      }
    }
  }
}
function syncBrowserRoute(mode: 'push' | 'replace' = 'push') {
  if (!routeReady.value || isApplyingRoute || !authStore.isAuthenticated || authStore.nativeRecoveryPending || !workspaces.loaded) return
  const route = buildCurrentRoute()
  const nextPath = buildAppPath(route)
  writeBrowserPath(nextPath, mode)
  if (typeof document !== 'undefined') {
    document.title = appRouteTitle(route, route.view === 'profile' ? activeProfileLabel.value : undefined)
  }
}
function applyRoute(route: AppRoute, options?: { syncMode?: 'replace' | 'none' }) {
  isApplyingRoute = true
  try {
    pendingWorkspaceAction.value = null
    if (route.view === 'voice' || route.view === 'chat') {
      workspaceTrashOpen.value = false
      currentView.value = route.view
    } else if (route.view === 'analytics') {
      workspaceTrashOpen.value = false
      analyticsSection.value = route.section
      analyticsFinanceMonth.value = undefined
      currentView.value = 'analytics'
    } else if (route.view === 'settings') {
      workspaceTrashOpen.value = false
      settingsSection.value = normalizeSettingsSection(route.section)
      currentView.value = 'settings'
    } else if (route.view === 'profile') {
      workspaceTrashOpen.value = false
      activeProfileLabel.value = ''
      if (route.self) {
        activeProfileUserId.value = authStore.user?.id || null
        activeProfileUsername.value = null
      } else if (route.username) {
        activeProfileUserId.value = null
        activeProfileUsername.value = route.username
      } else if (route.userId) {
        activeProfileUserId.value = route.userId
        activeProfileUsername.value = null
      }
      currentView.value = 'profile'
    } else if (route.view === 'workspace') {
      const fallback = enabledModules.value[0] || 'plans'
      const resolvedModule = enabledModules.value.includes(route.module) ? route.module : fallback
      const defaultView = ({ tasks: 'calendar', finance: 'transaction', learning: 'topics' } as Record<string, string>)[resolvedModule]
      const nextSubView = resolvedModule === route.module ? (route.subView || defaultView) : defaultView
      currentWorkspaceModule.value = resolvedModule
      currentWorkspaceView.value = nextSubView
      targetWorkspaceTab.value = resolvedModule
      targetWorkspaceView.value = nextSubView
      workspaceNavigationRequest.value++
      currentView.value = 'workspace'
      if (route.action === 'search' || route.action === 'trash') {
        workspaceTrashOpen.value = route.action === 'trash'
        pendingWorkspaceAction.value = route.action
      } else {
        workspaceTrashOpen.value = false
        workspaceTabs.value?.closeTrash?.()
      }
    }
    revealNavigation()
  } finally {
    isApplyingRoute = false
  }
  if (options?.syncMode === 'replace') {
    syncBrowserRoute('replace')
  }
}
function handlePopState() {
  if (!authStore.isAuthenticated || authStore.nativeRecoveryPending || !workspaces.loaded) return
  const parsed = parseAppPath(readBrowserPath())
  if (parsed) {
    applyRoute(parsed, { syncMode: 'none' })
    const titleRoute = buildCurrentRoute()
    if (typeof document !== 'undefined') {
      document.title = appRouteTitle(titleRoute, titleRoute.view === 'profile' ? activeProfileLabel.value : undefined)
    }
  } else {
    const fallback = enabledModules.value[0] || 'plans'
    applyRoute({ view: 'workspace', module: fallback }, { syncMode: 'none' })
  }
}
function handleOpenPublicProfile(event: Event) {
  const detail = (event as CustomEvent<PublicProfileRequest>)?.detail
  if (detail?.userId) openProfile(detail.userId)
}
function openWorkspaceSettings() { workspaceFocusRequest.value++;navigate('settings');settingsSection.value='workspaces' }
const workspaceScrollDistances = { reveal: 40, hide: 56 }
let navigationScroll = createNavigationScrollState()
let scrollFrame = 0
let stopReminders: (() => void) | undefined
let stopAuthListener: (() => void) | undefined
watch(() => `${authStore.user?.id || ''}:${workspaces.loaded}:${workspaces.sharingAvailable}`, () => {
  stopReminders?.()
  sharing.stop()
  if (workspaces.loaded) sharing.start()
  stopReminders = workspaces.loaded ? startWorkspaceReminders((key, params) => t(key, params || {})) : undefined
})

function revealNavigation() {
  navigationScroll = createNavigationScrollState(window.scrollY)
  isNavbarVisible.value = true
}
function handleScroll() {
  if (scrollFrame) return
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0
    const focused = Boolean(document.activeElement?.matches(':focus-visible') && document.activeElement.closest('[data-app-navigation], [data-pomodoro-navigation], [data-user-profile], [data-workspace-rail]'))
    isNavbarVisible.value = updateNavigationScroll(navigationScroll, window.scrollY, focused, currentView.value === 'workspace' ? workspaceScrollDistances : undefined)
  })
}
function handleNavigationKey(event: KeyboardEvent) {
  if (event.key === 'Tab') revealNavigation()
  if (currentView.value !== 'workspace' && (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
    event.preventDefault()
    openWorkspaceAction('search')
  }
}
function handleSharingConflict() { uiStore.addToast(t('sharing.conflict'), 'warning') }
function handleSharingSaveError() { uiStore.addToast(t('sharing.errors.SAVE_FAILED'), 'error') }
function navigate(view: 'workspace' | 'voice' | 'chat' | 'analytics' | 'settings' | 'profile') {
  if(mobileBuild && view==='workspace' && currentView.value!=='workspace'){
    targetWorkspaceTab.value=currentWorkspaceModule.value
    targetWorkspaceView.value=currentWorkspaceView.value||mobileModuleViews.get(currentWorkspaceModule.value)
  }
  pendingWorkspaceAction.value = null
  workspaceTrashOpen.value = false
  if(view==='analytics'){analyticsSection.value='activity';analyticsFinanceMonth.value=undefined}
  if(view==='settings')settingsSection.value='general'
  if(view==='profile'&&!activeProfileUserId.value&&!activeProfileUsername.value)activeProfileUserId.value=authStore.user?.id||null
  revealNavigation()
  currentView.value = view
}
watch(isNavbarExpanded, revealNavigation)
watch(currentView, async (view,previous) => {
  if(mobileBuild){
    cancelMobileScrollRestore()
    if(previous==='workspace'||previous==='voice')mobileScrollPositions.set(mobileScrollKey(previous),window.scrollY)
  }
  workspacePinned.value = false
  revealNavigation()
  await nextTick()
  if(mobileBuild) restoreMobileScroll(mobileScrollPositions.get(mobileScrollKey(view))||0)
  else window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
})

const goToWorkspace = (moduleId: string, view?: string) => {
  if (!enabledModules.value.includes(moduleId)) return
  pendingWorkspaceAction.value = null
  if(currentWorkspaceModule.value!==moduleId)currentWorkspaceView.value=undefined
  currentWorkspaceModule.value = moduleId
  targetWorkspaceTab.value = moduleId
  targetWorkspaceView.value = view || (mobileBuild ? mobileModuleViews.get(moduleId) : undefined) || ({ tasks: 'calendar', finance: 'transaction', learning: 'topics' } as Record<string, string>)[moduleId]
  workspaceNavigationRequest.value++
  currentView.value = 'workspace'
}
function openWorkspaceAction(action: 'search' | 'trash') {
  if (currentView.value !== 'workspace') {
    targetWorkspaceTab.value = currentWorkspaceModule.value
    targetWorkspaceView.value = currentWorkspaceView.value
  }
  pendingWorkspaceAction.value = action
  currentView.value = 'workspace'
}
watch([workspaceTabs, pendingWorkspaceAction], async ([tabs, action]) => {
  if (!tabs || !action) return
  pendingWorkspaceAction.value = null
  if (action === 'search') await tabs.openSearch()
  else tabs.openTrash()
}, { flush: 'post' })
watch([workspaceTabs, pendingOpenItem], async ([tabs, item]) => {
  if (!tabs || !item) return
  pendingOpenItem.value = null
  if (item.record_id) {
    tabs.openItem({ module: item.module as never, record_id: item.record_id, child_id: null, title: '', preview: '', meta: {} })
  } else if (item.view) {
    tabs.selectModuleView(item.module, item.view)
  } else {
    tabs.selectModule(item.module)
  }
}, { flush: 'post' })
function handleWorkspaceOpenItem(event: Event) {
  const detail = (event as CustomEvent<{ module?: string; record_id?: string; view?: string; workspace_id?: string }>)?.detail
  if (!detail?.module) return
  if (detail.workspace_id && detail.workspace_id !== workspaces.activeId && workspaces.available.some(w => w.id === detail.workspace_id)) {
    workspaces.switchTo(detail.workspace_id)
  }
  pendingWorkspaceAction.value = null
  targetWorkspaceTab.value = detail.module
  if (detail.view) targetWorkspaceView.value = detail.view
  currentWorkspaceModule.value = detail.module
  workspaceNavigationRequest.value++
  pendingOpenItem.value = { module: detail.module, record_id: detail.record_id, view: detail.view }
  currentView.value = 'workspace'
}
async function handleWorkspaceOpenChat(event: Event) {
  const detail = (event as CustomEvent<{ conversationId?: string; teamId?: string; userId?: string }>)?.detail
  navigate('chat')
  if (!detail) return
  if (detail.teamId) {
    await chatStore.openTeamChat(detail.teamId)
  } else if (detail.userId) {
    await chatStore.openDirectMessage(detail.userId)
  } else if (detail.conversationId) {
    await chatStore.selectConversation(detail.conversationId)
  }
}
async function openFocusTask(wid:string){
  if(!workspaces.available.some(item=>item.id===wid))return
  workspaces.switchTo(wid);await nextTick();goToWorkspace('plans')
  const target=focusTimer.currentTarget
  const request=workspaceNavigationRequest.value
  if(!target)return
  try{
    const result=await supabase.rpc('plan_focus_target',{wid,tid:target.id})
    if(!result.error&&result.data&&workspaces.activeId===wid&&currentView.value==='workspace'&&currentWorkspaceModule.value==='plans'&&workspaceNavigationRequest.value===request&&focusTimer.currentTarget?.id===target.id){
      targetWorkspaceView.value=result.data.period;workspaceNavigationRequest.value++
    }
  }catch{/* Plans remains available when the source lookup cannot complete. */}
}

onMounted(async () => {
  if(calendarConnectionResult){
    const url=new URL(window.location.href);url.searchParams.delete('calendar_connection');window.history.replaceState(window.history.state,'',url.href)
    uiStore.addToast(t('connectedCalendars.return.'+calendarConnectionResult),calendarConnectionResult==='connected'?'success':'info')
  }
  window.addEventListener('scroll', handleScroll, { passive: true })
  if(mobileBuild){window.addEventListener('pointerdown',cancelMobileScrollRestore,{passive:true});window.addEventListener('wheel',cancelMobileScrollRestore,{passive:true})}
  window.addEventListener('keydown', handleNavigationKey)
  window.addEventListener('popstate', handlePopState)
  window.addEventListener('sharing-conflict', handleSharingConflict)
  window.addEventListener('sharing-save-error', handleSharingSaveError)
  window.addEventListener('workspace-open-item', handleWorkspaceOpenItem)
  window.addEventListener('workspace-open-chat', handleWorkspaceOpenChat)
  window.addEventListener(PUBLIC_PROFILE_EVENT, handleOpenPublicProfile)
  themeStore.initializeTheme()
  try {
    stopAuthListener = authStore.setupAuthListener()
    await authStore.initializeAuth()
    if(mobileBuild){
      // Device links are dispatched only after the auth store has initialized;
      // URL validation, PKCE and account restrictions live in that store.
      const {installNativeAuthRouting} = await import('@/features/mobile/nativeAuthRouting')
      const stop = await installNativeAuthRouting(async (url)=>{
        const account = authStore.user?.id
        const result = await authStore.handleNativeUrl(url)
        if(result.kind !== 'content' || !account || authStore.user?.id !== account || authStore.nativeRecoveryPending || nativeRoutingDisposed) return
        if(routeReady.value && workspaces.scopeReady !== false) { applyRoute(result.route); return }
        // A cold-start authenticated route can wait for this account's scope
        // initialization, but must never survive account switch or logout.
        pendingNativeRoute={userId:account,route:result.route}
      }, ()=>authStore.handleNativeBrowserFinished())
      if(nativeRoutingDisposed) stop()
      else stopNativeAuthRouting=stop
    }
  } finally { initializingAuth.value = false }
})

onUnmounted(() => {
  nativeRoutingDisposed=true;stopNativeAuthRouting?.();pendingNativeRoute=null
  stopAuthListener?.()
  stopReminders?.()
  sharing.stop()
  presenceStore.stop()
  window.removeEventListener('scroll', handleScroll)
  window.removeEventListener('pointerdown',cancelMobileScrollRestore);window.removeEventListener('wheel',cancelMobileScrollRestore);cancelMobileScrollRestore()
  window.removeEventListener('keydown', handleNavigationKey)
  window.removeEventListener('popstate', handlePopState)
  window.removeEventListener('sharing-conflict', handleSharingConflict)
  window.removeEventListener('sharing-save-error', handleSharingSaveError)
  window.removeEventListener('workspace-open-item', handleWorkspaceOpenItem)
  window.removeEventListener('workspace-open-chat', handleWorkspaceOpenChat)
  window.removeEventListener(PUBLIC_PROFILE_EVENT, handleOpenPublicProfile)
  if (scrollFrame) cancelAnimationFrame(scrollFrame)
})

watch(() => authStore.nativeRecoveryPending ? null : authStore.user?.id, async (id, previous) => {
  if (previous && previous !== id) uiStore.clearUndoToasts()
  if(pendingNativeRoute?.userId!==id)pendingNativeRoute=null
  workspaces.reset()
  routeReady.value = false
  pendingWorkspaceAction.value = null
  workspaceTrashOpen.value = false
  targetWorkspaceTab.value = undefined
  targetWorkspaceView.value = undefined;currentWorkspaceView.value=undefined
  if (id) { discardStoredInputDrafts(id);void profileStore.load?.(true);presenceStore.start(id);await workspaces.load();if(authStore.nativeRecoveryPending || authStore.user?.id!==id)return;if(workspaces.error==='MFA_REQUIRED')window.dispatchEvent(new Event('mfa-required'));void chatStore.loadConversations();if(pendingCalendarReturn&&authStore.user?.id===id){pendingCalendarReturn=false;pendingInitialRoute=null;goToWorkspace('tasks')} }
  else { presenceStore.stop();activeProfileUserId.value=null;activeProfileUsername.value=null;activeProfileLabel.value='' }
}, { immediate: true, flush: 'sync' })
watch(
  () => Boolean(authStore.isAuthenticated && !authStore.nativeRecoveryPending && workspaces.loaded && workspaces.scopeReady !== false),
  (ready) => {
    if (!ready) {
      routeReady.value = false
      return
    }
    if (pendingInitialRoute) {
      const next = pendingInitialRoute
      pendingInitialRoute = null
      applyRoute(next, { syncMode: 'none' })
    }
    routeReady.value = true
    if(pendingNativeRoute){
      const next=pendingNativeRoute;pendingNativeRoute=null
      if(next.userId===authStore.user?.id)applyRoute(next.route,{syncMode:'none'})
    }
    syncBrowserRoute('replace')
  },
  { immediate: true, flush: 'post' },
)
watch(
  () => [
    routeReady.value,
    currentView.value,
    currentWorkspaceModule.value,
    currentWorkspaceView.value || targetWorkspaceView.value || '',
    workspaceTrashOpen.value,
    analyticsSection.value,
    settingsSection.value,
    activeProfileUserId.value || '',
    activeProfileUsername.value || '',
  ],
  () => {
    if (!routeReady.value || isApplyingRoute) return
    syncBrowserRoute('push')
  },
)
watch(() => workspaces.sessionKey, () => {mobileModuleViews.clear();mobileScrollPositions.clear();cancelMobileScrollRestore()}, {flush:'sync'})
watch(() => workspaces.activeId, (id,previous) => {
  pendingWorkspaceAction.value = null
  const enabled=workspaces.available?.find(item=>item.id===id)?.active_modules || []
  const carry=Boolean(previous&&id&&enabled.includes(currentWorkspaceModule.value))
  targetWorkspaceTab.value=carry?currentWorkspaceModule.value:undefined
  targetWorkspaceView.value=carry?currentWorkspaceView.value:undefined
  if(!carry){currentWorkspaceModule.value='plans';currentWorkspaceView.value=undefined}
  uiStore.resolveConfirm(false)
}, {flush:'sync'})

const handleLogout = async (scope: 'local' | 'global' = 'local') => {
  const isConfirmed = await uiStore.showConfirm(
    t('app.signOut'),
    t(scope === 'global' ? 'account.signOutAllConfirm' : 'app.signOutConfirmDesc'),
    t('app.signOut'),
    t('common.cancel')
  )

  if (isConfirmed) {
    void settingsStore.flushPreferences()
    const result = await authStore.logout(scope)
    if (!result.success) { uiStore.addToast(t('account.errors.SIGN_OUT_FAILED'), 'error'); return }
    routeReady.value = false
    activeProfileUserId.value = null
    activeProfileUsername.value = null
    activeProfileLabel.value = ''
    workspaceTrashOpen.value = false
    currentView.value = 'workspace'
    writeBrowserPath('/', 'replace')
    isNavbarVisible.value = true 
    
    uiStore.addToast(t('app.signOutSuccess'), 'success')
  }
}
</script>

<style>
:root { --workspace-rail-open-width:224px; --workspace-ai-open-width:clamp(312px, 26vw, 384px); }
.profile-host.app-profile { position:fixed; transition: right 230ms cubic-bezier(.22,1,.36,1); }
.app-content { min-width:0; padding-top:var(--app-top-space,4.25rem); transition: padding-top 260ms cubic-bezier(.22,1,.36,1), padding-left 240ms cubic-bezier(.22,1,.36,1), padding-right 240ms cubic-bezier(.22,1,.36,1); }
@media (max-width:1023px) { .app-content { padding-top:max(4.25rem,var(--app-top-space,4.25rem)); } }
.page-width-transition { transition: max-width 300ms cubic-bezier(.22,1,.36,1); }
.app-clock { display:inline-flex; align-items:center; justify-content:center; flex:none; height:38px; min-width:38px; gap:9px; padding-inline:10px; border:1px solid hsl(var(--border)/.7); border-radius:999px; background:hsl(var(--background)/.45); color:hsl(var(--foreground)); font-size:14px; font-weight:600; font-variant-numeric:tabular-nums; }
.app-clock:has(span) { padding-inline:14px; }
.app-clock svg { color:hsl(var(--muted-foreground)); }
.app-clock:hover,.app-clock[aria-expanded=true] { background:hsl(var(--primary)/.08); border-color:hsl(var(--primary)/.22); }
.app-clock:focus-visible { outline:2px solid hsl(var(--primary)); outline-offset:2px; }
.app-content:not([data-page-layout]) { padding-inline:8px; padding-top:var(--app-top-space); }
@media (min-width:640px) {
  body:has([data-page-layout][data-docked]) .pomodoro-dock { right:184px; }
}
@media (max-width:639px) {
  .app-clock:has(span) { padding-inline:10px; gap:6px; font-size:13px; }
  .app-content[data-page-layout][data-docked] { padding-top:110px; }
  body:has([data-page-layout][data-docked]) .pomodoro-dock { top:56px !important; }
}
@media (min-width:1024px) {
  body:has([data-workspace-rail]) { --workspace-sidebar-inset:90px; --workspace-right-inset:64px; --workspace-content-shift:calc((var(--workspace-sidebar-inset) - var(--workspace-right-inset)) / 2); }
  body:has([data-app-screen="workspace"]) { --workspace-sidebar-inset:82px; --workspace-right-inset:10px; --workspace-content-shift:0px; }
  body:has([data-workspace-rail][data-pinned-open]) {
    --workspace-sidebar-inset:calc(var(--workspace-rail-open-width) + 22px);
    --workspace-content-shift:0px;
    --standalone-page-max:100%;
  }
  body:has([data-workspace-assistant]) {
    --workspace-right-inset:calc(var(--workspace-ai-user-width, var(--workspace-ai-open-width)) + 22px);
    --workspace-content-shift:0px;
    --standalone-page-max:100%;
  }
  body:has([data-workspace-rail][data-pinned-open]):has([data-workspace-assistant]) {
    --workspace-ai-open-width:clamp(296px, 23vw, 368px);
  }
  body:has([data-workspace-assistant]) .profile-host.app-profile,
  body:has([data-workspace-assistant]) .pomodoro-dock { right:var(--workspace-right-inset); }
  .app-content.workspace-layout { padding-left:var(--workspace-sidebar-inset,90px); padding-right:var(--workspace-right-inset,24px); }
  .workspace-layout[data-page-layout] .page-width-transition { max-width:var(--standalone-page-max,98%); }
  body:has([data-app-screen="chat"]):has([data-workspace-rail]) { --workspace-sidebar-inset:82px; --workspace-right-inset:10px; --workspace-content-shift:0px; }
  body:has([data-app-screen="chat"] .workspace-layout):has([data-workspace-rail][data-pinned-open]) { --workspace-sidebar-inset:calc(var(--workspace-rail-open-width) + 22px); --workspace-right-inset:10px; --workspace-content-shift:0px; }
  body:has([data-app-screen="chat"]):has([data-workspace-assistant]) { --workspace-right-inset:calc(var(--workspace-ai-user-width, var(--workspace-ai-open-width)) + 30px); }
  body:has(.workspace-layout[data-chat-full]) .profile-host.app-profile { position:fixed; top:22px !important; right:24px; }
  body:has([data-workspace-assistant]):has(.workspace-layout[data-chat-full]) .profile-host.app-profile { right:calc(var(--workspace-ai-user-width, var(--workspace-ai-open-width)) + 44px); }
  .workspace-layout[data-chat-full] .chat-detail-header { padding-right:238px; }
}
.fade-slide-enter-active { transition: opacity 220ms ease, transform 220ms cubic-bezier(.22,1,.36,1); }
.fade-slide-leave-active { transition: opacity 140ms ease, transform 140ms ease; }
.fade-slide-enter-from { opacity: 0; transform: translateY(8px); }
.fade-slide-leave-to { opacity: 0; transform: translateY(-5px); }
@media (prefers-reduced-motion: reduce) {
  .app-content, .page-width-transition, .fade-slide-enter-active, .fade-slide-leave-active { transition: none; }
  .fade-slide-enter-from, .fade-slide-leave-to { transform: none; }
}
</style>

<template>
  <div class="settings-page page-width-transition mx-auto w-full min-w-0 max-w-[98%] space-y-5 pb-10">
    <header class="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 pb-3.5">
      <h1 class="text-lg font-semibold tracking-tight">{{ t('app.settings') }}</h1>
      <span class="text-xs text-muted-foreground">{{ t('settingsPage.autoSave') }}</span>
    </header>

    <button v-if="mobileSettings" type="button" class="mobile-settings-picker" :aria-expanded="settingsMenuOpen" @click="settingsMenuOpen=!settingsMenuOpen"><span>{{ t(`settingsNav.tabs.${navigationTab}.label`) }}</span><component :is="settingsMenuOpen ? ChevronUp : ChevronDown" class="h-4 w-4" /></button>
    <div class="flex flex-col gap-6 md:flex-row md:items-start">
      <!-- Left Master Navigation -->
      <aside v-show="!mobileSettings||settingsMenuOpen" class="w-full shrink-0 space-y-4 md:sticky md:top-20 md:w-56" :aria-label="t('app.settings')">
        <div class="flex h-9 items-center gap-2 rounded-xl border border-border/50 bg-card/60 px-2.5 transition-colors focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10">
          <Search class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            v-model="navSearch"
            type="search"
            class="min-w-0 flex-1 border-0 bg-transparent text-xs text-foreground !outline-none focus:outline-none focus:ring-0 placeholder:text-muted-foreground/70"
            :placeholder="t('settingsNav.searchPlaceholder')"
            :aria-label="t('settingsNav.searchPlaceholder')"
          />
          <button
            v-if="navSearch"
            type="button"
            class="rounded p-0.5 text-muted-foreground hover:text-foreground"
            :aria-label="t('common.close')"
            @click="navSearch = ''"
          >
            <X class="h-3 w-3" />
          </button>
        </div>

        <nav class="space-y-4" :aria-label="t('app.settings')">
          <div v-for="group in visibleGroups" :key="group.id" class="space-y-1">
            <p class="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
              {{ t(`settingsNav.groups.${group.id}`) }}
            </p>
            <div class="flex gap-1 overflow-x-auto pb-1 md:flex-col md:overflow-visible md:pb-0">
              <button
                v-for="tab in group.items"
                :key="tab.id"
                type="button"
                :data-settings-tab="tab.id"
                :aria-current="navigationTab === tab.id ? 'page' : undefined"
                class="flex shrink-0 items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition-colors md:w-full"
                :class="navigationTab === tab.id
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'"
                @click="selectNavTab(tab.id)"
              >
                <component :is="tab.icon" class="h-3.5 w-3.5 shrink-0" />
                <span class="truncate">{{ t(`settingsNav.tabs.${tab.id}.label`) }}</span>
              </button>
            </div>
          </div>
          <p v-if="!visibleGroups.length" class="px-2.5 text-xs text-muted-foreground">
            {{ t('settingsNav.searchEmpty') }}
          </p>
        </nav>
      </aside>

      <!-- Right Focused Detail Panel -->
      <main class="min-w-0 flex-1 space-y-4">
        <header class="space-y-0.5">
          <h2 class="text-sm font-semibold tracking-tight text-foreground">{{ t(`settingsNav.tabs.${navigationTab}.label`) }}</h2>
          <p class="text-xs text-muted-foreground">{{ workspaceSection ? copy.workspaceDescription : t(`settingsNav.tabs.${activeTab}.description`) }}</p>
        </header>

        <div v-if="workspaceSection" class="flex flex-wrap gap-1 rounded-xl border border-border/50 bg-muted/30 p-1" role="group" :aria-label="t('settingsNav.tabs.workspaces.label')">
          <button
            v-for="section in workspaceSections"
            :key="section.id"
            type="button"
            :data-settings-tab="section.id === 'modules' ? 'modules' : undefined"
            :data-workspace-section="section.id"
            :aria-pressed="activeTab === section.id"
            class="inline-flex min-h-9 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors sm:flex-none"
            :class="activeTab === section.id ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:bg-card/60 hover:text-foreground'"
            @click="activeTab = section.id"
          >
            <component :is="section.icon" class="h-4 w-4 shrink-0" />
            {{ section.id === 'workspaces' ? copy.manageWorkspaces : t('settingsNav.tabs.modules.label') }}
          </button>
        </div>

        <!-- 1. Appearance & Language -->
        <div v-if="activeTab === 'appearance'" class="space-y-4">
          <section class="min-w-0 rounded-2xl border border-border/60 bg-card/60 shadow-sm" aria-labelledby="general-preferences">
            <header class="flex min-h-11 items-center justify-between gap-3 border-b border-border/40 px-4 py-2.5">
              <h3 id="general-preferences" class="flex items-center gap-2 text-sm font-semibold">
                <SlidersHorizontal class="h-4 w-4 text-muted-foreground" />
                {{ t('workspace.general') }}
              </h3>
            </header>
            <div class="divide-y divide-border/40 px-4">
              <div class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3">
                <div class="flex min-w-0 items-center gap-2.5">
                  <Globe class="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span class="text-xs font-medium text-foreground">{{ t('workspace.language') }}</span>
                </div>
                <CustomSelect :model-value="locale" :options="languageOptions" :aria-label="t('workspace.language')" size="sm" class="w-32 shrink-0" @update:model-value="handleLanguageChange" />
              </div>
              <div class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3">
                <div class="flex min-w-0 items-center gap-2.5">
                  <Sun class="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span class="text-xs font-medium text-foreground">{{ t('settingsPage.appearance') }}</span>
                </div>
                <div class="flex shrink-0 gap-0.5 rounded-xl border border-border/50 bg-muted/40 p-0.5" role="group" :aria-label="t('settingsPage.appearance')">
                  <button v-for="option in themeOptions" :key="option.value" type="button" class="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors" :aria-pressed="themeStore.theme === option.value" :class="themeStore.theme === option.value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'" @click="themeStore.theme = option.value">
                    <component :is="option.icon" class="h-3.5 w-3.5" />{{ t(option.label) }}
                  </button>
                </div>
              </div>
              <div class="flex min-h-13 flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3">
                <div class="flex min-w-0 items-center gap-2.5">
                  <Palette class="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span class="text-xs font-medium text-foreground">{{ t('settingsPage.colorPalette') }}</span>
                </div>
                <CustomSelect :model-value="themeStore.palette" :options="paletteOptions" :aria-label="t('settingsPage.colorPalette')" size="sm" class="w-40 shrink-0" @update:model-value="handlePaletteChange">
                  <template #value="{ option }">
                    <span class="inline-flex min-w-0 items-center gap-2">
                      <span aria-hidden="true" class="inline-flex shrink-0 -space-x-1"><span v-for="(color, index) in paletteSwatches(option?.value)" :key="index" class="h-3 w-3 rounded-full border border-foreground/15" :style="{ backgroundColor: `hsl(${color})` }" /></span>
                      <span class="truncate">{{ option?.label }}</span>
                    </span>
                  </template>
                  <template #option="{ option }">
                    <span aria-hidden="true" class="inline-flex shrink-0 -space-x-1"><span v-for="(color, index) in paletteSwatches(option.value)" :key="index" class="h-3 w-3 rounded-full border border-foreground/15" :style="{ backgroundColor: `hsl(${color})` }" /></span>
                    <span class="truncate">{{ option.label }}</span>
                  </template>
                </CustomSelect>
              </div>
            </div>
          </section>

          <button
            type="button"
            data-settings-profile-link
            class="flex w-full items-center justify-between gap-3 rounded-2xl border border-border/55 bg-card/50 px-4 py-3 text-left transition-colors hover:bg-muted/45"
            @click="emit('open-profile')"
          >
            <span class="flex min-w-0 items-center gap-3">
              <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <UserRound class="h-4 w-4" />
              </span>
              <span class="min-w-0">
                <span class="block text-xs font-semibold text-foreground">{{ t('account.viewProfile') }}</span>
                <span class="block truncate text-[11px] text-muted-foreground">{{ t('settingsNav.profileShortcutHint') }}</span>
              </span>
            </span>
            <ArrowUpRight class="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        </div>

        <!-- 2. Security & Session -->
        <AccountSettings
          v-else-if="activeTab === 'security'"
          section="security"
          @logout="emit('logout', $event)"
        />

        <!-- 3. Social & Privacy -->
        <div v-else-if="activeTab === 'social'" class="space-y-4">
          <SocialIdentitySettings section="privacy" />
          <section class="min-w-0 rounded-2xl border border-border/60 bg-card/60 shadow-sm" aria-labelledby="chat-privacy-preferences">
            <header class="border-b border-border/40 px-4 py-3">
              <h3 id="chat-privacy-preferences" class="flex items-center gap-2 text-sm font-semibold">
                <MessageCircle class="h-4 w-4 text-muted-foreground" />
                {{ copy.chatPrivacy }}
              </h3>
            </header>
            <label class="flex min-h-14 items-center justify-between gap-4 px-4 py-3">
              <span class="min-w-0">
                <span class="block text-xs font-medium text-foreground">{{ copy.shareTyping }}</span>
                <span id="typing-privacy-hint" class="mt-1 block text-[11px] leading-4 text-muted-foreground">{{ copy.shareTypingHint }}</span>
              </span>
              <input v-model="shareTypingStatus" type="checkbox" class="h-4 w-4 shrink-0 accent-primary" aria-describedby="typing-privacy-hint" />
            </label>
          </section>
        </div>

        <!-- 4. Workspaces -->
        <div v-else-if="activeTab === 'workspaces'">
          <WorkspaceManager />
        </div>

        <!-- 5. Tabs & Sharing -->
        <section v-else-if="activeTab === 'modules'" class="space-y-3" aria-labelledby="workspace-tools">
          <div class="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/60 bg-card/60 px-4 py-3 shadow-sm">
            <div class="flex items-center gap-2">
              <h3 id="workspace-tools" class="text-xs font-semibold text-foreground">{{ t('settingsPage.tools') }}</h3>
              <span class="rounded-md bg-muted/60 px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">{{ t('settingsPage.enabledCount', { count: enabledCount, total: availableModules.length }) }}</span>
            </div>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <span role="status" aria-live="polite" class="text-muted-foreground" :class="saveStatus === 'error' ? '!text-destructive' : ''">
                <span v-if="saveStatus === 'saving'" class="inline-flex items-center gap-1.5"><Loader2 class="h-3 w-3 animate-spin motion-reduce:animate-none" />{{ t('settingsPage.saving') }}</span>
                <span v-else-if="saveStatus === 'saved'" class="inline-flex items-center gap-1"><Check class="h-3 w-3" />{{ t('settingsPage.saved') }}</span>
                <span v-else-if="saveStatus === 'error'">{{ t('settingsPage.saveFailed') }}</span>
              </span>
              <button
                type="button"
                class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border/60 bg-background/50 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/60 disabled:opacity-40"
                :disabled="workspaces.busy"
                @click="sharing.showManage()"
              >
                <Users class="h-3.5 w-3.5 text-primary" />
                {{ t('social.manageTabSharing') }}
                <span v-if="sharedTabCount > 0" class="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-primary">{{ sharedTabCount }}</span>
              </button>
              <button type="button" class="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground" @click="sharing.showJoin()">
                <Link2 class="h-3.5 w-3.5" />
                {{ t('sharing.addShared') }}
              </button>
            </div>
          </div>

          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div
              v-for="module in availableModules"
              :key="module.id"
              class="relative isolate flex min-h-[88px] min-w-0 rounded-2xl border p-3.5 transition-colors"
              :class="settingsStore.isModuleActive(module.id)
                ? [module.theme.border, 'bg-card/60 backdrop-blur-2xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] hover:bg-card/70']
                : 'border-border/50 bg-card/30 hover:bg-muted/40'"
            >
              <div v-if="settingsStore.isModuleActive(module.id)" aria-hidden="true" class="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]">
                <div class="absolute -right-10 -top-10 h-32 w-32 rounded-full opacity-20 blur-[60px]" :class="module.theme.accent" />
              </div>
              <button
                type="button"
                role="switch"
                :aria-checked="settingsStore.isModuleActive(module.id)"
                :aria-label="t(`workspace.modules.${module.id}Name`)"
                :aria-describedby="`settings-module-${module.id}`"
                :disabled="module.isRequired || Boolean(pendingModuleId) || workspaces.busy"
                :title="module.isRequired ? t('settingsPage.required') : undefined"
                class="flex w-full min-w-0 items-start gap-3 rounded-xl pr-12 text-left disabled:cursor-default"
                @click="toggleModule(module.id, module.isRequired)"
              >
                <span :class="['flex h-8 w-8 shrink-0 items-center justify-center rounded-xl', settingsStore.isModuleActive(module.id) ? module.theme.icon : 'bg-muted/60 text-muted-foreground']">
                  <component :is="module.icon" class="h-4 w-4" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs font-semibold leading-5 text-foreground">
                    {{ t(`workspace.modules.${module.id}Name`) }}
                    <span v-if="module.isRequired" class="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">{{ t('workspace.core') }}</span>
                    <span v-if="canShare(module.id) && workspaces.binding(module.id)?.shared" class="rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">{{ t('social.sharedBadge') }}</span>
                  </span>
                  <span :id="`settings-module-${module.id}`" class="mt-0.5 block text-[11px] leading-4 text-muted-foreground">{{ t(`settingsPage.modules.${module.id}`) }}</span>
                </span>
                <span aria-hidden="true" :class="['absolute right-3.5 top-3.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors', settingsStore.isModuleActive(module.id) ? module.theme.accent : 'bg-muted-foreground/25']">
                  <span :class="['h-4 w-4 rounded-full shadow-sm transition-transform', settingsStore.isModuleActive(module.id) ? 'translate-x-4 bg-white' : 'translate-x-0 bg-white/70']" />
                </span>
              </button>
            </div>
          </div>

          <p class="px-1 text-xs leading-5 text-muted-foreground">{{ t('settingsPage.toolsHint') }}</p>
          <button v-if="workspaces.binding('quick')?.shared" type="button" class="px-1 text-xs text-muted-foreground hover:text-foreground" @click="sharing.showManage('quick')">{{ t('planFocus.legacySharing') }}</button>
        </section>

        <!-- 6. Teams -->
        <TeamsManager v-else-if="activeTab === 'teams'" />
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ArrowUpRight, CalendarDays, Check, CheckSquare, ChevronDown, ChevronUp, Clapperboard, Code2, Dumbbell, Eye, FolderKanban, Globe, Layers, LayoutGrid, Link2, ListTodo, Loader2, MessageCircle, Moon, Palette, Repeat, Search, ShieldCheck, SlidersHorizontal, Sun, Target, Timer, UserRound, Users, Wallet, X, Zap } from 'lucide-vue-next'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import WorkspaceManager from '@/components/WorkspaceManager.vue'
import TeamsManager from '@/components/TeamsManager.vue'
import AccountSettings from '@/components/AccountSettings.vue'
import SocialIdentitySettings from '@/components/SocialIdentitySettings.vue'
import { useSettingsStore } from '@/stores/settings'
import { useThemeStore } from '@/stores/theme'
import { useUIStore } from '@/stores/ui'
import { useWorkspacesStore } from '@/stores/workspaces'
import { useSharingStore } from '@/stores/sharing'
import { shareableModules } from '@/lib/sharing'
import { moduleCatalog } from '@/lib/moduleCatalog'
import { useChatTypingPreference } from '@/lib/chatTypingPreference'
import { getThemePalette, isThemePaletteId, themePalettes } from '@/lib/themePalettes'

type SettingsTabId = 'appearance' | 'security' | 'social' | 'workspaces' | 'modules' | 'teams'

const settingsStore = useSettingsStore()
const props = withDefaults(defineProps<{ focusAccount?: number; focusWorkspaces?: number; initialSection?: string }>(), { focusAccount: 0, focusWorkspaces: 0 })
const emit = defineEmits<{ logout: [scope: 'local' | 'global']; 'open-profile': []; 'section-change': [section: SettingsTabId] }>()
const themeStore = useThemeStore()
const workspaces = useWorkspacesStore()
const sharing = useSharingStore()
const ui = useUIStore()
const { t, locale } = useI18n()

const activeTab = ref<SettingsTabId>('appearance')
const navSearch = ref('')
const mobileSettings=ref(false),settingsMenuOpen=ref(false)
function mobileBack(event:Event){if(mobileSettings.value&&settingsMenuOpen.value&&!event.defaultPrevented){event.preventDefault();settingsMenuOpen.value=false;navSearch.value=''}}
onBeforeUnmount(()=>{if(typeof window!=='undefined')window.removeEventListener('pomodolist:mobile-back',mobileBack)})
const { enabled: shareTypingStatus } = useChatTypingPreference()
const copy = computed(() => locale.value === 'tr' ? {
  workspaceDescription: 'Çalışma alanlarını, etkin sekmeleri ve paylaşımları tek yerden yönet.',
  manageWorkspaces: 'Alan yönetimi',
  chatPrivacy: 'Sohbet gizliliği',
  shareTyping: 'Yazıyor bilgimi paylaş',
  shareTypingHint: 'Mesaj yazarken sohbet katılımcıları yazıyor durumunu görebilir.',
  typingKeywords: 'sohbet mesaj yazıyor paylaş durum',
} : {
  workspaceDescription: 'Manage workspaces, active tabs and shared access in one place.',
  manageWorkspaces: 'Manage workspaces',
  chatPrivacy: 'Chat privacy',
  shareTyping: 'Share typing status',
  shareTypingHint: 'Conversation participants can see when you are typing a message.',
  typingKeywords: 'chat messages typing sharing status',
})
const workspaceSections = [
  { id: 'workspaces' as const, icon: FolderKanban },
  { id: 'modules' as const, icon: LayoutGrid },
]
const workspaceSection = computed(() => activeTab.value === 'workspaces' || activeTab.value === 'modules')
const navigationTab = computed(() => activeTab.value === 'modules' ? 'workspaces' : activeTab.value)

const navGroups = [
  {
    id: 'account' as const,
    items: [
      { id: 'appearance' as const, icon: Palette },
      { id: 'security' as const, icon: ShieldCheck },
      { id: 'social' as const, icon: Eye },
    ],
  },
  {
    id: 'workspace' as const,
    items: [
      { id: 'workspaces' as const, icon: FolderKanban },
      { id: 'teams' as const, icon: Users },
    ],
  },
]

function matchesTab(id: SettingsTabId, q: string) {
  const hay = `${t(`settingsNav.tabs.${id}.label`)} ${t(`settingsNav.tabs.${id}.description`)} ${t(`settingsNav.tabs.${id}.keywords`)} ${id === 'social' ? copy.value.typingKeywords : ''}`.toLocaleLowerCase()
  return hay.includes(q)
}
function matchingWorkspaceSection() {
  const q = navSearch.value.trim().toLocaleLowerCase()
  return q && matchesTab('modules', q) && !matchesTab('workspaces', q) ? 'modules' : 'workspaces'
}
function selectNavTab(id: SettingsTabId) {
  activeTab.value = id === 'workspaces' ? matchingWorkspaceSection() : id
  if(mobileSettings.value){settingsMenuOpen.value=false;navSearch.value=''}
}
const visibleGroups = computed(() => {
  const q = navSearch.value.trim().toLocaleLowerCase()
  if (!q) return navGroups
  return navGroups
    .map(group => ({
      ...group,
      items: group.items.filter(item => matchesTab(item.id, q) || (item.id === 'workspaces' && matchesTab('modules', q))),
    }))
    .filter(group => group.items.length > 0)
})

watch(visibleGroups, groups => {
  const flat = groups.flatMap(group => group.items.map(item => item.id))
  if (flat.length && !flat.includes(navigationTab.value)) selectNavTab(flat[0]!)
  else if (navSearch.value.trim() && workspaceSection.value && flat.includes('workspaces')) activeTab.value = matchingWorkspaceSection()
})

function applyRequestedSection(section?: string) {
  if (section === 'modules') activeTab.value = 'modules'
  else if (section === 'workspaces') activeTab.value = 'workspaces'
  else if (section === 'security') activeTab.value = 'security'
  else if (section === 'social') activeTab.value = 'social'
  else if (section === 'teams') activeTab.value = 'teams'
  else if (section === 'appearance' || section === 'general' || section === 'profile' || section === 'account') activeTab.value = 'appearance'
}

watch(() => props.focusAccount, (val) => {
  if (val) activeTab.value = 'appearance'
})

watch(
  () => [props.initialSection, props.focusWorkspaces] as const,
  ([section, wsReq]) => {
    if (section) applyRequestedSection(section)
    else if (wsReq) activeTab.value = 'workspaces'
  },
)

watch(activeTab, (tab) => {
  if (typeof emit === 'function') emit('section-change', tab)
})

onMounted(() => {
  if(typeof document!=='undefined')mobileSettings.value=Boolean(document.querySelector('[data-mobile-app]'))
  if(typeof window!=='undefined')window.addEventListener('pomodolist:mobile-back',mobileBack)
  if (props.initialSection) applyRequestedSection(props.initialSection)
  else if (props.focusWorkspaces) activeTab.value = 'workspaces'
  else if (props.focusAccount) activeTab.value = 'appearance'
})

const canShare = (id: string) => shareableModules.some(module => module === id) && (!workspaces.sharingAvailable || Boolean(workspaces.binding(id)))
const sharedTabCount = computed(() => shareableModules.filter(id => Boolean(workspaces.binding(id)?.shared)).length)
const pendingModuleId = ref('')
const saveStatus = ref<'idle' | 'saving' | 'saved' | 'error'>('idle')
const languageOptions = [{ value: 'tr', label: 'Türkçe' }, { value: 'en', label: 'English' }]
const themeOptions = [
  { value: 'light' as const, label: 'settingsPage.light', icon: Sun },
  { value: 'dark' as const, label: 'settingsPage.dark', icon: Moon },
]
const paletteOptions = computed(() => themePalettes.map(palette => ({ value: palette.id, label: palette.name[locale.value === 'tr' ? 'tr' : 'en'] })))
function paletteSwatches(id: unknown) {
  const colors = getThemePalette(id).colors[themeStore.theme]
  return [colors.background, colors.muted, colors.primary]
}
function handlePaletteChange(value: string) {
  if (isThemePaletteId(value)) themeStore.palette = value
}
const moduleIcons = { ListTodo, CalendarDays, CheckSquare, Zap, ShieldCheck, Code2, Timer, Target, Layers, Dumbbell, Repeat, Clapperboard, Wallet }
const availableModules = moduleCatalog.filter(module => module.id !== 'quick').map(module => ({ ...module, icon: moduleIcons[module.icon], isRequired: module.required }))
const enabledCount = computed(() => availableModules.filter(module => settingsStore.isModuleActive(module.id)).length)

function handleLanguageChange(language: string) {
  if (!languageOptions.some(option => option.value === language)) return
  locale.value = language
  settingsStore.language = language as 'en' | 'tr'
}

async function toggleModule(id: string, required: boolean) {
  if (required || pendingModuleId.value || workspaces.busy) return
  const workspaceId = workspaces.activeId
  pendingModuleId.value = id
  saveStatus.value = 'saving'
  try {
    const saved = await settingsStore.toggleModule(id, required)
    if (workspaces.activeId !== workspaceId) return
    saveStatus.value = saved ? 'saved' : 'error'
    if (!saved) ui.addToast(t('settingsPage.saveFailed'), 'error')
  } catch {
    if (workspaces.activeId === workspaceId) {
      saveStatus.value = 'error'
      ui.addToast(t('settingsPage.saveFailed'), 'error')
    }
  } finally { pendingModuleId.value = '' }
}

watch(() => workspaces.activeId, () => { saveStatus.value = 'idle' })
</script>

<style scoped>
.settings-page button:focus-visible { outline: 2px solid hsl(var(--primary) / 0.55); outline-offset: 2px; border-radius: 0.75rem; }
@media (prefers-reduced-motion: reduce) { .settings-page *, .settings-page *::before, .settings-page *::after { transition-duration: 0s !important; animation: none !important; } }
</style>

<style>
[data-mobile-app] .settings-page .mobile-settings-picker{display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;min-height:48px;padding:10px 14px;border:1px solid hsl(var(--border));border-radius:14px;background:hsl(var(--card));font-size:14px;font-weight:600}
[data-mobile-app] .settings-page aside nav div:has(>button[data-settings-tab]){display:flex;flex-wrap:wrap;overflow:visible}
[data-mobile-app] .settings-page aside nav button[data-settings-tab]{white-space:normal;min-height:44px}
[data-mobile-app] .settings-page aside>div:first-child{min-height:48px}
[data-mobile-app] .settings-page :is(input:not([type=checkbox]):not([type=radio]),textarea,select){font-size:16px;min-height:44px}
[data-mobile-app] .settings-page :is(button,[role=combobox]){min-height:44px}
[data-mobile-app] .settings-page :is(button,input,textarea,select):focus-visible{outline:2px solid hsl(var(--primary));outline-offset:2px}
[data-mobile-app] .settings-page [data-workspace-section]{min-height:48px}
</style>

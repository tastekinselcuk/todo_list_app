<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue'
import { useI18n } from 'vue-i18n'
import { BarChart3, BookOpen, CalendarDays, ChevronsLeft, ChevronsRight, Heart, MessageSquare, NotebookPen, PanelLeft, Radio, Search, Settings2, Trash2, Wallet, X } from 'lucide-vue-next'
import type { WorkspaceSectionId } from '@/lib/workspaceSections'
import { useWorkspaceTabsStore, workspaceTab, type TabSection } from '@/stores/workspaceTabs'
import { useWorkspaceDraft } from '@/lib/workspaceScope'
import WorkspacePicker from './WorkspacePicker.vue'

const props = withDefaults(defineProps<{ modelValue: string; activeView?: string; enabled?: string[]; workspaceName?: string; activePage?: 'workspace' | 'community' | 'chat' | 'analytics' | 'settings' | 'profile'; chatUnreadCount?: number }>(),{enabled:()=>[], activePage:'workspace', chatUnreadCount:0})
const emit = defineEmits<{ 'update:modelValue': [id: string, view?: string]; search: []; manage: []; trash: []; community: []; chat: []; analytics: []; settings: [] }>()
const { t } = useI18n()
const layout = useWorkspaceTabsStore()
const sections = computed(() => layout.sections(props.enabled).filter(section => layout.dragging || section.tabs.length))
const selected = computed(() => workspaceTab(props.modelValue, props.activeView))
const activeSection = computed(() => props.activePage === 'workspace' ? layout.preview ?? layout.sectionOf(selected.value?.value) : undefined)
const memory = new Map<WorkspaceSectionId, string>()
const railMode = useWorkspaceDraft('workspace-rail-mode', 'auto')
// Closed mode remains collapsed until explicitly toggled open by clicking the expand button.
if (railMode.value !== 'open') railMode.value = 'auto'
const mobileOpen = ref(false)
const workspacePickerOpen = ref(false), desktopPicker = ref<InstanceType<typeof WorkspacePicker>>()
const pinned = computed(() => railMode.value === 'open')
const expanded = computed(() => pinned.value)
const tooltip = ref<{ label: string; shortcut?: string; top: number; left: number } | null>(null)
const desktop = ref<HTMLElement>(), drawer = ref<HTMLDialogElement>(), mobileTrigger = ref<HTMLButtonElement>()
const icons: Record<string, Component> = { BookOpen, CalendarDays, Heart, NotebookPen, Settings2, Wallet }
const searchShortcut = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ F' : 'Ctrl F'
let previousFocus: HTMLElement | null = null
let scrollState: { body: string; root: string; gutter: string } | undefined
let disposed = false

watch(() => layout.scope, () => memory.clear(), {flush:'sync'})
watch([selected, sections], ([tab, available]) => {
  for (const [id, value] of memory) {
    if (!available.some(section => section.id === id && section.tabs.some(item => item.value === value))) memory.delete(id)
  }
  const section = available.find(group => group.tabs.some(item => item.value === tab?.value))
  if (tab && section) memory.set(section.id, tab.value)
}, {immediate:true})
watch(() => layout.dragging, hideTooltip)

function selectModule(id: string, view?: string) {
  if (layout.dragging || !props.enabled.includes(id)) return
  const tab = workspaceTab(id, view)
  const section = layout.sectionOf(tab?.value)
  if (!tab || !section) return
  memory.set(section, tab.value)
  if (tab.view) emit('update:modelValue', id, tab.view)
  else emit('update:modelValue', id)
  closeMobile()
}
function selectSection(section: TabSection) {
  hideTooltip()
  const tab = section.tabs.find(item => item.value === memory.get(section.id))
    ?? (section.id === 'planning' && section.tabs.find(item => item.module === 'tasks') || section.tabs[0])
  if (tab) selectModule(tab.module, tab.view)
}
function showTooltip(event: Event, label: string, shortcut?: string) {
  if (expanded.value || layout.dragging) return
  const pointerType = (event as { pointerType?: string }).pointerType
  if (pointerType && pointerType !== 'mouse') return
  const target = event.currentTarget as HTMLElement | null
  if (!target || typeof target.getBoundingClientRect !== 'function') return
  const rect = target.getBoundingClientRect()
  tooltip.value = { label, shortcut, top: rect.top + rect.height / 2, left: rect.right + 10 }
}
function focusTooltip(event: FocusEvent, label: string, shortcut?: string) {
  if (expanded.value) return
  const target = event.target as Element | null
  if (!target?.matches?.(':focus-visible')) return
  showTooltip(event, label, shortcut)
}
function hideTooltip() {
  tooltip.value = null
}
function closeDesktop() {
  hideTooltip()
  desktopPicker.value?.close()
}
function togglePin() {
  hideTooltip()
  const open = !pinned.value
  desktopPicker.value?.close()
  railMode.value = open ? 'open' : 'auto'
}
function outsidePointer(event: PointerEvent) {
  if(workspacePickerOpen.value)return
  if (!desktop.value?.contains(event.target as Node)) closeDesktop()
}
function restoreScroll() {
  if (!scrollState) return
  document.body.style.overflow = scrollState.body
  document.documentElement.style.overflow = scrollState.root
  document.documentElement.style.scrollbarGutter = scrollState.gutter
  scrollState = undefined
}
async function openMobile() {
  if (mobileOpen.value) return
  previousFocus = document.activeElement as HTMLElement
  scrollState = { body: document.body.style.overflow, root: document.documentElement.style.overflow, gutter: document.documentElement.style.scrollbarGutter }
  document.body.style.overflow = 'hidden'; document.documentElement.style.overflow = 'hidden'; document.documentElement.style.scrollbarGutter = 'stable'
  mobileOpen.value = true
  await nextTick()
  if (disposed || !mobileOpen.value) return
  try {
    drawer.value?.showModal()
    drawer.value?.querySelector<HTMLButtonElement>('[aria-current="page"]')?.focus({ preventScroll: true })
  } catch { closeMobile() }
}
function closeMobile() {
  if (!mobileOpen.value) return
  mobileOpen.value = false; drawer.value?.close(); restoreScroll()
  if (!disposed) (previousFocus?.isConnected ? previousFocus : mobileTrigger.value)?.focus({ preventScroll: true })
}
function action(name: 'search' | 'manage' | 'trash' | 'community' | 'chat' | 'analytics' | 'settings') {
  closeMobile()
  if (name === 'community' || name === 'chat' || name === 'analytics' || name === 'settings') desktopPicker.value?.close()
  else closeDesktop()
  if (name === 'search') emit('search')
  else if (name === 'manage') emit('manage')
  else if (name === 'trash') emit('trash')
  else if (name === 'community') emit('community')
  else if (name === 'chat') emit('chat')
  else if (name === 'analytics') emit('analytics')
  else emit('settings')
}
function drawerKeys(event: KeyboardEvent) {
  if (event.key !== 'Tab') return
  const controls = [...(drawer.value?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), [tabindex="0"]') || [])].filter(item => item.getClientRects().length)
  if (!controls.length) return
  const first = controls[0]!, last = controls[controls.length - 1]!
  if (event.shiftKey && (document.activeElement === first || !drawer.value?.contains(document.activeElement))) { event.preventDefault(); last.focus() }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
}
function responsiveChange(event: MediaQueryListEvent) { if (event.matches) closeMobile(); else closeDesktop() }
let desktopQuery: MediaQueryList | undefined
onMounted(() => {
  document.addEventListener('pointerdown', outsidePointer)
  desktopQuery = window.matchMedia('(min-width: 1024px)')
  desktopQuery.addEventListener('change', responsiveChange)
})
onBeforeUnmount(() => {
  disposed = true; hideTooltip(); document.removeEventListener('pointerdown', outsidePointer)
  desktopQuery?.removeEventListener('change', responsiveChange)
  drawer.value?.close(); restoreScroll()
  if (mobileOpen.value && previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
})
</script>

<template>
  <Teleport to="body">
  <aside ref="desktop" data-workspace-rail :data-pinned-open="pinned ? '' : undefined" class="workspace-rail" :class="{ 'is-expanded': expanded }" :aria-label="t('workspaceNav.navigation')" @pointerleave="hideTooltip" @keydown.esc.stop.prevent="closeDesktop()">
    <div class="rail-heading">
      <button type="button" class="rail-mark" :aria-label="t(pinned ? 'workspaceNav.pinClosed' : 'workspaceNav.pinOpen')" :aria-expanded="expanded" :aria-pressed="pinned" @click="togglePin" @pointerenter="showTooltip($event, t(pinned ? 'workspaceNav.pinClosed' : 'workspaceNav.pinOpen'))" @pointerleave="hideTooltip" @focusin="focusTooltip($event, t(pinned ? 'workspaceNav.pinClosed' : 'workspaceNav.pinOpen'))" @focusout="hideTooltip"><ChevronsLeft v-if="pinned" :size="20" :stroke-width="1.7" /><ChevronsRight v-else :size="20" :stroke-width="1.7" /></button>
      <WorkspacePicker v-if="expanded" ref="desktopPicker" variant="rail" @open-change="workspacePickerOpen=$event" @manage="action('manage')" />
      <div v-else class="rail-heading-copy"><span>{{ t('workspaceNav.workspace') }}</span><strong :title="workspaceName">{{ workspaceName || t('workspaceNav.workspace') }}</strong></div>
    </div>
    <div class="rail-content">
      <nav class="rail-categories" :aria-label="t('workspaceNav.sectionsLabel')">
        <button v-for="section in sections" :key="section.id" type="button" class="rail-category" :data-section="section.id" :class="{ 'is-active': activeSection === section.id, 'is-drop-target': layout.hovered === section.id }" :aria-label="t(`workspaceNav.sections.${section.id}`)" :aria-current="activeSection === section.id ? 'page' : undefined" @click="selectSection(section)" @pointerenter="showTooltip($event, t(`workspaceNav.sections.${section.id}`))" @pointerleave="hideTooltip" @focusin="focusTooltip($event, t(`workspaceNav.sections.${section.id}`))" @focusout="hideTooltip">
          <span class="rail-category-icon"><component :is="icons[section.icon]" :size="20" :stroke-width="1.65" /></span><span class="rail-category-label">{{ t(`workspaceNav.sections.${section.id}`) }}</span>
        </button>
      </nav>
      <div class="rail-community">
        <button
          type="button"
          data-rail-community
          class="rail-community-btn"
          :class="{ 'is-active': activePage === 'community' }"
          :aria-current="activePage === 'community' ? 'page' : undefined"
          :aria-label="t('community.navTitle')"
          @click="action('community')"
          @pointerenter="showTooltip($event, t('community.navTitle'))"
          @pointerleave="hideTooltip"
          @focusin="focusTooltip($event, t('community.navTitle'))"
          @focusout="hideTooltip"
        >
          <span class="rail-category-icon"><Radio :size="20" :stroke-width="1.65" /></span>
          <span class="rail-category-label">{{ t('community.navTitle') }}</span>
        </button>
        <button
          type="button"
          data-rail-chat
          class="rail-community-btn relative"
          :class="{ 'is-active': activePage === 'chat' }"
          :aria-current="activePage === 'chat' ? 'page' : undefined"
          :aria-label="t('chat.navTitle')"
          @click="action('chat')"
          @pointerenter="showTooltip($event, t('chat.navTitle'))"
          @pointerleave="hideTooltip"
          @focusin="focusTooltip($event, t('chat.navTitle'))"
          @focusout="hideTooltip"
        >
          <span class="rail-category-icon relative">
            <MessageSquare :size="20" :stroke-width="1.65" />
            <span v-if="chatUnreadCount > 0 && !expanded" class="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary" />
          </span>
          <span class="rail-category-label">{{ t('chat.navTitle') }}</span>
          <span v-if="chatUnreadCount > 0 && expanded" class="mr-2 rounded-full bg-primary px-1.5 py-0.2 text-[10px] font-semibold text-primary-foreground">
            {{ chatUnreadCount > 99 ? '99+' : chatUnreadCount }}
          </span>
        </button>
      </div>
    </div>
    <footer class="rail-footer">
      <button type="button" class="rail-action" :aria-label="t('workspaceNav.search')" @click="action('search')" @pointerenter="showTooltip($event, t('workspaceNav.search'), searchShortcut)" @pointerleave="hideTooltip" @focusin="focusTooltip($event, t('workspaceNav.search'), searchShortcut)" @focusout="hideTooltip"><Search :size="19" :stroke-width="1.65" /><span>{{ t('workspaceNav.search') }}</span><kbd>{{ searchShortcut }}</kbd></button>
      <button type="button" class="rail-action" :aria-label="t('workspaceNav.trash')" @click="action('trash')" @pointerenter="showTooltip($event, t('workspaceNav.trash'))" @pointerleave="hideTooltip" @focusin="focusTooltip($event, t('workspaceNav.trash'))" @focusout="hideTooltip"><Trash2 :size="18" :stroke-width="1.65" /><span>{{ t('workspaceNav.trash') }}</span></button>
      <button type="button" class="rail-action" :class="{ 'is-active': activePage === 'analytics' }" :aria-current="activePage === 'analytics' ? 'page' : undefined" :aria-label="t('app.analytics')" @click="action('analytics')" @pointerenter="showTooltip($event, t('app.analytics'))" @pointerleave="hideTooltip" @focusin="focusTooltip($event, t('app.analytics'))" @focusout="hideTooltip"><BarChart3 :size="19" :stroke-width="1.65" /><span>{{ t('app.analytics') }}</span></button>
      <button type="button" class="rail-action" :class="{ 'is-active': activePage === 'settings' }" :aria-current="activePage === 'settings' ? 'page' : undefined" :aria-label="t('app.settings')" @click="action('settings')" @pointerenter="showTooltip($event, t('app.settings'))" @pointerleave="hideTooltip" @focusin="focusTooltip($event, t('app.settings'))" @focusout="hideTooltip"><Settings2 :size="19" :stroke-width="1.65" /><span>{{ t('app.settings') }}</span></button>
    </footer>
  </aside>
  </Teleport>
  <Teleport to="body">
    <Transition name="rail-tooltip">
      <div
        v-if="tooltip && !expanded"
        data-rail-tooltip
        role="tooltip"
        :style="{ top: `${tooltip.top}px`, left: `${tooltip.left}px` }"
        class="rail-tooltip pointer-events-none fixed z-[80] inline-flex -translate-y-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-border/70 bg-popover/95 px-3 py-1.5 text-xs font-medium text-popover-foreground shadow-lg backdrop-blur-md"
      >
        <span>{{ tooltip.label }}</span>
        <kbd v-if="tooltip.shortcut" class="rounded border border-border/60 bg-muted/60 px-1.5 py-0.5 font-sans text-[10px] font-normal text-muted-foreground">{{ tooltip.shortcut }}</kbd>
      </div>
    </Transition>
  </Teleport>
  <button ref="mobileTrigger" type="button" class="rail-mobile-trigger" :aria-label="t('workspaceNav.sectionsLabel')" :aria-expanded="mobileOpen" aria-haspopup="dialog" @click="openMobile"><PanelLeft :size="18" :stroke-width="1.7" /></button>
  <Teleport to="body">
    <dialog ref="drawer" class="rail-drawer" :aria-label="t('workspaceNav.navigation')" @cancel.prevent="closeMobile" @keydown="drawerKeys" @click="event => { if (event.target === drawer) closeMobile() }">
      <div class="drawer-surface">
        <header class="drawer-heading"><WorkspacePicker v-if="mobileOpen" variant="rail" :portal-target="drawer" @select="closeMobile" @manage="action('manage')" /><div v-else><span>{{ t('workspaceNav.workspace') }}</span><h2>{{ workspaceName || t('workspaceNav.sectionsLabel') }}</h2></div><button type="button" class="drawer-close" :aria-label="t('workspaceNav.close')" @click="closeMobile"><X :size="19" /></button></header>
        <nav class="drawer-sections" :aria-label="t('workspaceNav.sectionsLabel')">
          <button v-for="section in sections" :key="section.id" type="button" class="rail-module" :data-section="section.id" :class="{'is-active':activeSection===section.id}" :aria-current="activeSection===section.id?'page':undefined" @click="selectSection(section)"><component :is="icons[section.icon]" :size="19" :stroke-width="1.65" /><span>{{ t(`workspaceNav.sections.${section.id}`) }}</span></button>
        </nav>
        <div class="drawer-community">
          <button type="button" data-drawer-community class="rail-module" :class="{ 'is-active': activePage === 'community' }" :aria-current="activePage === 'community' ? 'page' : undefined" @click="action('community')"><Radio :size="19" :stroke-width="1.65" /><span>{{ t('community.navTitle') }}</span></button>
          <button type="button" data-drawer-chat class="rail-module" :class="{ 'is-active': activePage === 'chat' }" :aria-current="activePage === 'chat' ? 'page' : undefined" @click="action('chat')"><MessageSquare :size="19" :stroke-width="1.65" /><span>{{ t('chat.navTitle') }}</span><span v-if="chatUnreadCount > 0" class="rounded-full bg-primary px-1.5 py-0.2 text-[10px] font-semibold text-primary-foreground">{{ chatUnreadCount > 99 ? '99+' : chatUnreadCount }}</span></button>
        </div>
        <footer class="drawer-footer"><button type="button" @click="action('search')"><Search :size="18" />{{ t('workspaceNav.search') }}</button><button type="button" @click="action('trash')"><Trash2 :size="18" />{{ t('workspaceNav.trash') }}</button><button type="button" :class="{ 'is-active': activePage === 'analytics' }" :aria-current="activePage === 'analytics' ? 'page' : undefined" @click="action('analytics')"><BarChart3 :size="18" />{{ t('app.analytics') }}</button><button type="button" :class="{ 'is-active': activePage === 'settings' }" :aria-current="activePage === 'settings' ? 'page' : undefined" @click="action('settings')"><Settings2 :size="18" />{{ t('app.settings') }}</button></footer>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.workspace-rail{position:fixed;z-index:65;inset:10px auto 10px 10px;display:flex;flex-direction:column;width:60px;overflow:hidden;border:1px solid hsl(var(--border)/.65);border-radius:22px;background:hsl(var(--card)/.96);color:hsl(var(--foreground));box-shadow:0 8px 32px hsl(var(--foreground)/.035);backdrop-filter:blur(24px);transition:width 230ms cubic-bezier(.22,1,.36,1),box-shadow 230ms ease;contain:layout paint}
.workspace-rail.is-expanded{width:var(--workspace-rail-open-width,224px);box-shadow:0 12px 36px hsl(var(--foreground)/.08),0 3px 10px hsl(var(--foreground)/.025)}
.rail-heading{display:flex;align-items:center;flex-shrink:0;height:76px;padding:0 10px;gap:13px;white-space:nowrap}
.rail-mark{display:flex;align-items:center;justify-content:center;flex:0 0 38px;height:38px;border:1px solid hsl(var(--border)/.55);border-radius:13px;background:transparent;color:hsl(var(--muted-foreground));transition:background 150ms,color 150ms,border-color 150ms}
.rail-mark[aria-pressed=true]{background:hsl(var(--muted)/.3)}
.rail-heading-copy{display:flex;flex-direction:column;gap:3px;min-width:0;opacity:0;transition:opacity 130ms ease}
.rail-heading-copy>span,.drawer-heading>div>span{font-size:10px;color:hsl(var(--muted-foreground));font-weight:500;letter-spacing:.035em}
.rail-heading-copy strong{font-size:13px;line-height:18px;font-weight:600;overflow:hidden;text-overflow:ellipsis}
.is-expanded .rail-heading-copy{opacity:1}
.rail-content{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;scrollbar-width:none}
.rail-content::-webkit-scrollbar{display:none}
.rail-categories{display:flex;flex-direction:column;gap:5px;padding:3px 8px 10px}
.workspace-rail .rail-content{padding-block:24px 16px}
.workspace-rail .rail-categories{gap:6px;padding-block:4px}
.rail-community{padding:10px 8px 0;margin-top:8px;border-top:1px solid hsl(var(--border)/.45);display:flex;flex-direction:column;gap:4px}
.rail-category,.rail-community-btn{height:43px;min-height:43px;display:flex;align-items:center;gap:12px;padding:0 3px;width:100%;position:relative;border:1px solid transparent;border-radius:12px;color:hsl(var(--muted-foreground));white-space:nowrap;text-align:left;transition:background 150ms,color 150ms,border-color 150ms}
.rail-category-icon{flex:0 0 36px;display:flex;align-items:center;justify-content:center;height:36px}
.rail-category:hover,.rail-community-btn:hover{background:hsl(var(--secondary)/.7);color:hsl(var(--foreground))}
.rail-category.is-active,.rail-community-btn.is-active{color:hsl(var(--primary));background:hsl(var(--primary)/.09);border-color:hsl(var(--primary)/.1)}
.rail-category.is-drop-target{outline:2px solid hsl(var(--primary)/.55);outline-offset:-2px;background:hsl(var(--primary)/.12)}
.rail-category-label{font-size:12px;font-weight:550;flex:1;opacity:0;transition:opacity 130ms ease}
.is-expanded .rail-category-label{opacity:1}
.rail-module{display:flex;align-items:center;gap:10px;position:relative;width:100%;min-height:38px;padding:8px 10px;border:1px solid transparent;border-radius:10px;color:hsl(var(--muted-foreground));font-size:12px;text-align:left;transition:background 150ms,color 150ms,border-color 150ms}
.rail-module>svg{flex-shrink:0;color:hsl(var(--muted-foreground)/.85)}
.rail-module>span{flex:1;min-width:0;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.rail-module:hover{background:hsl(var(--secondary)/.6);color:hsl(var(--foreground))}
.rail-module.is-active{border-color:hsl(var(--primary)/.12);background:hsl(var(--primary)/.075);color:hsl(var(--foreground));font-weight:550}
.rail-module.is-active>svg{color:hsl(var(--primary))}
.rail-footer{padding:10px 9px;display:flex;flex-direction:column;gap:2px;border-top:1px solid hsl(var(--border)/.5);flex-shrink:0}
.rail-action{display:flex;align-items:center;gap:13px;width:100%;height:37px;padding:0 10px;white-space:nowrap;border-radius:10px;color:hsl(var(--muted-foreground));text-align:left;transition:background 150ms,color 150ms}
.rail-action>svg{flex:0 0 19px}
.rail-action>span{font-size:11px;flex:1;opacity:0}
.rail-action>kbd{font-family:inherit;font-size:9px;line-height:18px;padding:0 5px;border:1px solid hsl(var(--border)/.7);border-radius:5px;opacity:0}
.rail-action.is-active,.rail-action.is-active:hover,.drawer-footer button.is-active,.drawer-footer button.is-active:hover{background:hsl(var(--primary)/.09);color:hsl(var(--primary))}
.rail-action:hover{background:hsl(var(--secondary)/.65);color:hsl(var(--foreground))}
.is-expanded .rail-action>span,.is-expanded .rail-action>kbd{opacity:1;transition:opacity 130ms ease}
.rail-mark:focus-visible,.rail-category:focus-visible,.rail-community-btn:focus-visible,.rail-module:focus-visible,.rail-action:focus-visible,.rail-mobile-trigger:focus-visible,.drawer-close:focus-visible,.drawer-footer button:focus-visible{outline:2px solid hsl(var(--ring)/.65);outline-offset:2px}
.rail-mark:hover{background:hsl(var(--muted)/.55);color:hsl(var(--foreground));border-color:hsl(var(--border))}
.rail-mobile-trigger{position:fixed;z-index:65;top:10px;left:10px;display:none;align-items:center;justify-content:center;width:38px;height:38px;border:1px solid hsl(var(--border)/.65);border-radius:13px;padding:0;background:hsl(var(--card)/.75);color:hsl(var(--muted-foreground));font-size:11px;line-height:16px;white-space:nowrap;transition:background 150ms,color 150ms}
.rail-mobile-trigger:hover{background:hsl(var(--secondary));color:hsl(var(--foreground))}
.rail-drawer{position:fixed;inset:0 auto 0 0;margin:0;padding:0;border:0;width:min(320px,calc(100vw - 32px));max-width:none;max-height:none;height:100dvh;overflow:visible;background:transparent;color:hsl(var(--foreground));outline:none}
.rail-drawer::backdrop{background:hsl(var(--foreground)/.18);backdrop-filter:blur(4px)}
.drawer-surface{display:flex;flex-direction:column;height:100%;overflow:hidden;border-right:1px solid hsl(var(--border)/.7);background:hsl(var(--card));box-shadow:12px 0 54px hsl(var(--foreground)/.1)}
.rail-drawer[open] .drawer-surface{animation:drawer-enter 220ms cubic-bezier(.22,1,.36,1)}
.drawer-heading{display:flex;justify-content:space-between;align-items:center;padding:22px 20px 17px;border-bottom:1px solid hsl(var(--border)/.65)}
.drawer-heading>div{min-width:0}.drawer-heading h2{margin:4px 0 0;font-size:15px;line-height:21px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.drawer-close{display:flex;align-items:center;justify-content:center;border-radius:9px;width:32px;height:32px;flex-shrink:0;color:hsl(var(--muted-foreground))}.drawer-close:hover{background:hsl(var(--secondary))}
.drawer-sections{flex:1;min-height:0;overflow-y:auto;padding:15px 14px;overscroll-behavior:contain;scrollbar-width:thin}
.drawer-sections .rail-module{min-height:44px;font-size:12px;margin-top:3px}
.drawer-community{padding:8px 14px 10px;border-top:1px solid hsl(var(--border)/.45)}
.drawer-community .rail-module{min-height:44px;font-size:12px}
.drawer-footer{display:flex;gap:2px;padding:10px 12px max(12px,env(safe-area-inset-bottom));border-top:1px solid hsl(var(--border)/.65)}
.drawer-footer button{display:flex;flex:1;align-items:center;justify-content:center;flex-direction:column;gap:7px;padding:9px 3px;border-radius:10px;font-size:10px;color:hsl(var(--muted-foreground))}.drawer-footer button:hover{background:hsl(var(--secondary));color:hsl(var(--foreground))}
.rail-tooltip-enter-active,.rail-tooltip-leave-active{transition:opacity 120ms ease,transform 120ms ease}
.rail-tooltip-enter-from,.rail-tooltip-leave-to{opacity:0;transform:translate(-4px,-50%)}
@keyframes drawer-enter{from{opacity:.6;transform:translateX(-20px)}to{opacity:1;transform:translateX(0)}}
@media(max-width:1023px){.workspace-rail{display:none}.rail-mobile-trigger{display:inline-flex}}
@media(prefers-reduced-motion:reduce){.workspace-rail,.workspace-rail *,.rail-mobile-trigger{transition:none!important}.rail-drawer[open] .drawer-surface{animation:none}}
</style>

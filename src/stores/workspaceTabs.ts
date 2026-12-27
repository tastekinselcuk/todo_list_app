import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { useWorkspacesStore } from '@/stores/workspaces'
import { navigationModules } from '@/lib/moduleCatalog'
import { readStoredJSON, writeStoredJSON } from '@/lib/storage'
import { getWorkspaceModuleOptions, promotedSectionTabs, workspaceSections, type WorkspaceSectionId, type WorkspaceModuleOption } from '@/lib/workspaceSections'
import { normalizeTabOrder, reorderVisibleTabs } from '@/lib/workspaceTabOrder'

type Layout = Record<WorkspaceSectionId, string[]>
export interface TabSection {
  id: WorkspaceSectionId
  icon: string
  tabs: WorkspaceModuleOption[]
}

const modules = navigationModules.map(module => module.id)
const defaults = workspaceSections.map(section => ({
  ...section, tabs: getWorkspaceModuleOptions(modules, section.modules[0]),
}))
const allTabs = defaults.flatMap(section => section.tabs)
const byValue = new Map(allTabs.map(tab => [tab.value, tab]))

export function workspaceTab(module: string, view = '') {
  return byValue.get(module + ':' + view) ?? allTabs.find(tab => tab.module === module)
}

// One snapshot prevents a moved tab being lost or duplicated across separate writes.
function loadLayout(prefix: string): Layout {
  const saved = prefix ? readStoredJSON<Partial<Layout> | null>(prefix + 'tab-layout:v2', null,
    value => !!value && typeof value === 'object' && !Array.isArray(value)) : null
  const layout = {} as Layout
  const seen = new Set<string>()
  for (const { id, tabs } of defaults) {
    const home = tabs.map(tab => tab.value)
    if (!saved) {
      const legacy = prefix ? readStoredJSON(prefix + 'section-tab-order:' + id + ':v1', [], Array.isArray) : []
      layout[id] = normalizeTabOrder(home, legacy)
      continue
    }
    const values = saved[id]
    layout[id] = Array.isArray(values) ? values.filter(value => {
      if (!byValue.has(value) || seen.has(value)) return false
      seen.add(value)
      return true
    }) : []
  }
  if (saved) for (const {id, tabs} of defaults) {
    for (const tab of tabs) if (!seen.has(tab.value)) layout[id].push(tab.value)
  }
  return layout
}

export const useWorkspaceTabsStore = defineStore('workspace-tabs', () => {
  const spaces = useWorkspacesStore()
  const scope = computed(() => spaces.userId && spaces.activeId ? 'workspace:' + spaces.userId + ':' + spaces.activeId + ':' : '')
  const layout = shallowRef<Layout>(loadLayout(scope.value))
  const preview = ref<WorkspaceSectionId>()
  const hovered = ref<WorkspaceSectionId>()
  const dragging = ref(false)
  function resetDrag() {
    dragging.value = false
    preview.value = hovered.value = undefined
  }
  watch(scope, key => { resetDrag(); layout.value = loadLayout(key) }, {flush:'sync'})

  function sections(enabled: readonly string[]): TabSection[] {
    return defaults.map(({id, icon}) => ({
      id, icon, tabs: layout.value[id].map(value => byValue.get(value)!).filter(tab => enabled.includes(tab.module)),
    }))
  }
  function sectionOf(value?: string) {
    return value ? defaults.find(section => layout.value[section.id].includes(value))?.id : undefined
  }
  function isModulePromoted(module: string, enabled: readonly string[]) {
    const id = sectionOf(module)
    if (!id) return false
    const visible = layout.value[id].map(value => byValue.get(value)!).filter(tab => enabled.includes(tab.module))
    return Boolean(promotedSectionTabs(visible) && visible[0]?.module === module)
  }
  function save(next: Layout) {
    layout.value = next
    if (scope.value) writeStoredJSON(scope.value + 'tab-layout:v2', next)
    return true
  }
  function reorder(section: TabSection, next: string[]) {
    const updated = reorderVisibleTabs(layout.value[section.id], section.tabs.map(tab => tab.value), next)
    return updated ? save({...layout.value, [section.id]: updated}) : false
  }
  function move(value: string, target: TabSection, index: number) {
    const source = sectionOf(value)
    if (!source || source === target.id || index < 0 || index > target.tabs.length) return false
    const destination = [...layout.value[target.id]]
    const before = target.tabs[index]
    destination.splice(before ? destination.indexOf(before.value) : destination.length, 0, value)
    return save({...layout.value, [source]: layout.value[source].filter(id => id !== value), [target.id]: destination})
  }
  return {scope, sections, sectionOf, isModulePromoted, reorder, move, dragging, preview, hovered, resetDrag}
})

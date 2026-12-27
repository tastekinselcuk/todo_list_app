import { moduleCatalog, type ModuleId } from './moduleCatalog'

export type WorkspaceSectionId = 'notes' | 'planning' | 'learning' | 'life' | 'finance'

export const workspaceSections = [
  { id: 'notes', icon: 'NotebookPen', modules: ['plans', 'detailed', 'secure', 'code'] },
  { id: 'planning', icon: 'CalendarDays', modules: ['tasks', 'periodic'] },
  { id: 'learning', icon: 'BookOpen', modules: ['learning', 'flashcards'] },
  { id: 'life', icon: 'Heart', modules: ['workout', 'activities'] },
  { id: 'finance', icon: 'Wallet', modules: ['finance'] },
] as const satisfies readonly { id: WorkspaceSectionId; icon: string; modules: readonly ModuleId[] }[]

export interface WorkspaceSection {
  id: WorkspaceSectionId
  icon: string
  modules: ModuleId[]
}

/** The registry owns order; the section definitions only assign a home to each module. */
export function getWorkspaceSections(enabled: readonly string[]): WorkspaceSection[] {
  const available = new Set(enabled)
  return workspaceSections.map(section => ({
    id: section.id,
    icon: section.icon,
    modules: moduleCatalog.filter(module => available.has(module.id) && (section.modules as readonly string[]).includes(module.id)).map(module => module.id),
  })).filter(section => section.modules.length > 0)
}

export function workspaceSectionFor(moduleId: string): WorkspaceSectionId | undefined {
  return workspaceSections.find(section => (section.modules as readonly string[]).includes(moduleId))?.id
}

export function chooseWorkspaceSectionModule(section: WorkspaceSection, remembered?: string): ModuleId | undefined {
  if (remembered && section.modules.includes(remembered as ModuleId)) return remembered as ModuleId
  if (section.id === 'planning' && section.modules.includes('tasks')) return 'tasks'
  return section.modules[0]
}

export interface WorkspaceModuleOption {value:string;module:ModuleId;view?:string;label:string;icon:string}

/**
 * Modules whose internal page views may be promoted directly into the top tab bar
 * when they are the sole enabled tab inside their workspace section.
 */
export const soloModuleViews: Partial<Record<ModuleId, readonly { view: string; label: string; icon: string }[]>> = {
  tasks: [
    { view: 'list', label: 'tasks.list', icon: 'List' },
    { view: 'board', label: 'tasks.board', icon: 'Columns3' },
    { view: 'calendar', label: 'tasks.calendar', icon: 'CalendarDays' },
  ],
}

export function promotedSectionTabs(tabs: readonly WorkspaceModuleOption[]): WorkspaceModuleOption[] | null {
  if (tabs.length !== 1 || tabs[0]!.view) return null
  const module = tabs[0]!.module
  const views = soloModuleViews[module]
  if (!views?.length) return null
  return views.map(item => ({ value: `${module}:${item.view}`, module, ...item }))
}

/** The content picker contains only the active section's enabled modules and their existing views. */
export function getWorkspaceModuleOptions(enabled:readonly string[],activeModule:string):WorkspaceModuleOption[] {
  const section=getWorkspaceSections(enabled).find(item=>item.id===workspaceSectionFor(activeModule))
  if(!section)return []
  const views:Partial<Record<ModuleId,{view:string;label:string;icon:string}[]>>={
    learning:[{view:'topics',label:'study.views.topics',icon:'BookOpen'},{view:'mistakes',label:'study.views.mistakes',icon:'NotebookPen'}],
    finance:[{view:'transaction',label:'finance.cashflow',icon:'ArrowLeftRight'},{view:'position',label:'finance.positions',icon:'TrendingUp'}],
  }
  return section.modules.flatMap((module):WorkspaceModuleOption[]=>{
    if(views[module])return views[module]!.map(view=>({value:`${module}:${view.view}`,module,...view}))
    return [{value:module,module,label:module==='tasks'?'tasks.calendar':`workspace.modules.${module}Name`,icon:moduleCatalog.find(item=>item.id===module)!.icon}]
  })
}

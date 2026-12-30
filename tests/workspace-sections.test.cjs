const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript')
const vue = require('vue')
const { parse, compileScript } = require('@vue/compiler-sfc')

function load(source, dependencies = {}, globals = {}) {
  const exports = {}
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, {
    exports, require: name => dependencies[name] || require(name), console, ...globals,
  })
  return exports
}
const registry = load(fs.readFileSync('src/lib/moduleCatalog.ts', 'utf8'))
const navigation = load(fs.readFileSync('src/lib/workspaceSections.ts', 'utf8'), { './moduleCatalog': registry })
const copy = value => JSON.parse(JSON.stringify(value))

test('every registered module has exactly one section and keeps its catalog order', () => {
  const ids = registry.navigationModules.map(module => module.id)
  const groups = copy(navigation.getWorkspaceSections(ids))
  assert.deepEqual(groups.map(group => group.id), ['notes', 'planning', 'learning', 'life', 'finance'])
  assert.equal(navigation.workspaceSectionFor('pomodoro'),undefined)
  const grouped = groups.flatMap(group => group.modules)
  assert.deepEqual([...grouped].sort(), [...ids].sort())
  assert.equal(new Set(grouped).size, ids.length)
  for (const group of groups) {
    assert.deepEqual(group.modules, copy(ids.filter(id => navigation.workspaceSectionFor(id) === group.id)))
  }
  assert.equal(navigation.workspaceSectionFor('not-a-module'), undefined)
})

test('disabled and unknown modules never create navigation entries or empty sections', () => {
  const enabled = ['finance', 'detailed', 'detailed', 'unknown', 'tasks', 'plans']
  const original = [...enabled]
  const groups = navigation.getWorkspaceSections(enabled)
  assert.deepEqual(copy(groups.map(group => [group.id, group.modules])), [
    ['notes', ['plans', 'detailed']], ['planning', ['tasks']], ['finance', ['finance']],
  ])
  assert.deepEqual(enabled, original)
  assert.deepEqual(copy(navigation.getWorkspaceSections([])), [])
  groups[0].modules.push('secure')
  assert.deepEqual(copy(navigation.getWorkspaceSections(enabled)[0].modules), ['plans', 'detailed'])
})

test('category entry returns to an enabled remembered module and otherwise uses its default', () => {
  const groups = navigation.getWorkspaceSections(registry.navigationModules.map(module => module.id))
  const notes = groups.find(group => group.id === 'notes'), planning = groups.find(group => group.id === 'planning')
  assert.equal(navigation.chooseWorkspaceSectionModule(notes, 'detailed'), 'detailed')
  assert.equal(navigation.chooseWorkspaceSectionModule(notes, 'tasks'), 'plans')
  assert.equal(navigation.chooseWorkspaceSectionModule(planning), 'tasks')
  assert.equal(navigation.chooseWorkspaceSectionModule(planning, 'periodic'), 'periodic')
  assert.equal(navigation.chooseWorkspaceSectionModule(navigation.getWorkspaceSections(['periodic'])[0], 'tasks'), 'periodic')
})

function fixture({ selected = 'detailed', enabled = registry.navigationModules.map(module => module.id), finePointer = true, savedMode = 'auto', activePage = 'workspace' } = {}) {
  const events = [], mounted = [], unmounted = [], listeners = new Map(), mediaListeners = new Map()
  const focus = { isConnected: true, focused: 0, focus() { this.focused++; document.activeElement = this } }
  const document = {
    activeElement: focus,
    body: { style: { overflow: 'auto' } },
    documentElement: { style: { overflow: '', scrollbarGutter: '' } },
    addEventListener(name, handler) { listeners.set(name, handler) },
    removeEventListener(name, handler) { if (listeners.get(name) === handler) listeners.delete(name) },
  }
  const window = { matchMedia: query => ({ matches: query.includes('hover:') ? finePointer : false,
    addEventListener(name, handler) { mediaListeners.set(name, handler) },
    removeEventListener(name, handler) { if (mediaListeners.get(name) === handler) mediaListeners.delete(name) },
  }) }
  const props = vue.reactive({ modelValue: selected, enabled: [...enabled], workspaceName: 'Personal', activePage })
  const descriptor = parse(fs.readFileSync('src/components/ui/WorkspaceRail.vue', 'utf8')).descriptor
  const component = load(compileScript(descriptor, { id: 'workspace-rail-test' }).content, {
    vue: { ...vue, onMounted: callback => mounted.push(callback), onBeforeUnmount: callback => unmounted.push(callback) },
    'vue-i18n': { useI18n: () => ({ t: key => key }) }, 'lucide-vue-next': {},
    '@/lib/workspaceSections': navigation,
    '@/stores/workspaceTabs':load(fs.readFileSync('src/stores/workspaceTabs.ts','utf8'),{
      vue,pinia:{defineStore:(_,setup)=>()=>vue.reactive(setup())},
      '@/stores/workspaces':{useWorkspacesStore:()=>({})},
      '@/lib/workspaceSections':navigation,'@/lib/moduleCatalog':registry,'@/lib/storage':{},
      '@/lib/workspaceTabOrder':load(fs.readFileSync('src/lib/workspaceTabOrder.ts','utf8')),
    }),
    './WorkspacePicker.vue':{default:{}},
    '@/lib/workspaceScope': { useWorkspaceDraft: () => vue.ref(savedMode) },
  }, { document, window })
  const scope = vue.effectScope()
  let state
  scope.run(() => { state = component.default.setup(props, { expose() {}, emit: (...args) => events.push(args) }) })
  mounted.forEach(callback => callback())
  return { state, props, events, document, focus, listeners, mediaListeners,
    close() { unmounted.forEach(callback => callback()); scope.stop() },
  }
}

test('fixed sidebar keeps workspace groups on every page and clears their active state outside the workspace',async()=>{
 const f=fixture(),s=f.state
 try{
  const sections=copy(s.sections.value)
  for(const page of ['analytics','settings','workspace']){
   f.props.activePage=page;await vue.nextTick()
   assert.deepEqual(copy(s.sections.value),sections)
   assert.equal(s.activeSection.value,page==='workspace'?'notes':undefined)
   if(page!=='analytics'){
    s.action(page==='workspace'?'search':page)
    assert.deepEqual(f.events.at(-1),[page==='workspace'?'search':page])
   }
  }
  f.props.activePage='analytics';s.selectSection(s.sections.value.find(item=>item.id==='planning'))
  assert.deepEqual(f.events.at(-1),['update:modelValue','tasks'])
 }finally{f.close()}
})

test('collapsed rail shows floating tooltip labels and expands only on explicit toggle button click', async () => {
  const f = fixture({ savedMode: 'closed' }), s = f.state
  assert.equal(s.railMode.value, 'auto')
  assert.equal(s.expanded.value, false)
  assert.equal(s.activeSection.value, 'notes')
  s.showTooltip({ currentTarget: { getBoundingClientRect: () => ({ top: 120, right: 72, height: 43 }) } }, 'workspaceNav.sections.planning')
  assert.equal(s.expanded.value, false, 'tooltip never auto-expands the rail')
  assert.equal(s.tooltip.value.label, 'workspaceNav.sections.planning')
  s.hideTooltip()
  assert.equal(s.tooltip.value, null)
  s.togglePin()
  assert.equal(s.railMode.value, 'open')
  assert.equal(s.expanded.value, true)
  assert.equal(s.pinned.value, true)
  const next = fixture({ savedMode: s.railMode.value })
  assert.equal(next.state.expanded.value, true)
  next.state.togglePin()
  assert.equal(next.state.railMode.value, 'auto')
  assert.equal(next.state.expanded.value, false)
  f.close(); next.close()
})

test('category clicks remember selection per group and deep links update active section', async () => {
  const f = fixture(), s = f.state
  assert.equal(s.activeSection.value, 'notes')
  assert.equal(f.props.modelValue, 'detailed')
  assert.deepEqual(f.events, [])
  s.selectSection(s.sections.value.find(section => section.id === 'planning'))
  assert.deepEqual(f.events.pop(), ['update:modelValue', 'tasks'])
  s.selectSection(s.sections.value.find(section => section.id === 'notes'))
  assert.deepEqual(f.events.pop(), ['update:modelValue', 'detailed'])
  f.props.modelValue = 'code'
  await vue.nextTick()
  assert.equal(s.activeSection.value, 'notes')
  s.selectSection(s.sections.value.find(section => section.id === 'notes'))
  assert.deepEqual(f.events.pop(), ['update:modelValue', 'code'])
  f.props.enabled = ['detailed', 'finance']
  await vue.nextTick()
  s.selectSection(s.sections.value.find(section => section.id === 'notes'))
  assert.deepEqual(f.events.pop(), ['update:modelValue', 'detailed'])
  s.selectModule('secure')
  assert.deepEqual(f.events, [])
  f.close()
})

test('group memory stays isolated between mounted workspaces and picker closes on outside pointer', () => {
  const second = fixture({ selected: 'finance' })
  second.state.selectSection(second.state.sections.value.find(section => section.id === 'notes'))
  assert.deepEqual(second.events, [['update:modelValue', 'plans']])
  second.close()

  const third = fixture({ savedMode: 'open' })
  let closed = false
  third.state.desktop.value = { contains: () => false }
  third.state.desktopPicker.value = { close() { closed = true } }
  third.listeners.get('pointerdown')({ target: {} })
  assert.equal(closed, true)
  assert.equal(third.state.expanded.value, true, 'explicit pin stays open')
  third.close()
  assert.equal(third.listeners.size, 0)
  assert.equal(third.mediaListeners.size, 0)
})

test('mobile drawer traps focus, restores scroll and focus, and footer actions close before emitting', async () => {
  const f = fixture(), s = f.state
  const controls = [0, 1, 2].map(index => ({ index, getClientRects: () => [{}], focus() { f.document.activeElement = this } }))
  let opened = 0, closed = 0
  s.drawer.value = { showModal() { opened++ }, close() { closed++ }, querySelector: () => controls[1], querySelectorAll: () => controls, contains: target => controls.includes(target) }
  await s.openMobile()
  assert.equal(opened, 1)
  assert.equal(f.document.body.style.overflow, 'hidden')
  assert.equal(f.document.activeElement, controls[1])
  f.document.activeElement = controls[2]
  let prevented = 0
  s.drawerKeys({ key: 'Tab', shiftKey: false, preventDefault() { prevented++ } })
  assert.equal(f.document.activeElement, controls[0])
  s.drawerKeys({ key: 'Tab', shiftKey: true, preventDefault() { prevented++ } })
  assert.equal(f.document.activeElement, controls[2])
  assert.equal(prevented, 2)
  s.action('search')
  assert.equal(s.mobileOpen.value, false)
  assert.equal(closed, 1)
  assert.equal(f.document.body.style.overflow, 'auto')
  assert.equal(f.document.documentElement.style.overflow, '')
  assert.equal(f.document.documentElement.style.scrollbarGutter, '')
  assert.equal(f.document.activeElement, f.focus)
  assert.deepEqual(f.events, [['search']])
  await s.openMobile()
  s.selectModule('tasks')
  assert.equal(s.mobileOpen.value, false)
  assert.deepEqual(f.events.at(-1), ['update:modelValue', 'tasks'])
  await s.openMobile()
  f.close()
  assert.equal(f.document.body.style.overflow, 'auto')
})

test('the content picker exposes enabled sibling modules and existing views without mixing sections', () => {
  const enabled=registry.moduleCatalog.map(module=>module.id)
  assert.deepEqual(copy(navigation.getWorkspaceModuleOptions(enabled,'detailed').map(item=>item.value)),['plans','detailed','secure','code'])
  assert.deepEqual(copy(navigation.getWorkspaceModuleOptions(enabled,'finance').map(item=>item.value)),['finance:transaction','finance:position'])
  assert.deepEqual(copy(navigation.getWorkspaceModuleOptions(enabled,'learning').map(item=>item.value)),['learning:topics','learning:mistakes','flashcards'])
  assert.deepEqual(copy(navigation.getWorkspaceModuleOptions(enabled,'tasks').map(item=>item.value)),['tasks','periodic'])
  assert.equal(navigation.getWorkspaceModuleOptions(enabled,'tasks')[0].label,'tasks.calendar')
  assert.deepEqual(copy(navigation.getWorkspaceModuleOptions(['detailed','finance'],'detailed').map(item=>item.value)),['detailed'])
  assert.deepEqual(copy(navigation.getWorkspaceModuleOptions(['detailed'],'finance')),[])
})

test('a failed native drawer open does not leave page scroll locked', async () => {
  const f = fixture()
  f.state.drawer.value = { showModal() { throw new Error('Not supported') }, close() {} }
  await f.state.openMobile()
  assert.equal(f.state.mobileOpen.value, false)
  assert.equal(f.document.body.style.overflow, 'auto')
  assert.equal(f.document.documentElement.style.scrollbarGutter, '')
  assert.equal(f.document.activeElement, f.focus)
  f.close()
})

test('solo-module sub-view promotion expands only a lone tasks tab and returns null with siblings or other modules', () => {
  const enabled = registry.moduleCatalog.map(module => module.id)
  const tasksOnly = navigation.getWorkspaceModuleOptions(['tasks'], 'tasks')
  const promoted = navigation.promotedSectionTabs(tasksOnly)
  assert.deepEqual(copy(promoted.map(item => [item.value, item.module, item.view, item.label])), [
    ['tasks:list', 'tasks', 'list', 'tasks.list'],
    ['tasks:board', 'tasks', 'board', 'tasks.board'],
    ['tasks:calendar', 'tasks', 'calendar', 'tasks.calendar'],
  ])
  assert.equal(navigation.promotedSectionTabs(navigation.getWorkspaceModuleOptions(enabled, 'tasks')), null)
  assert.equal(navigation.promotedSectionTabs(navigation.getWorkspaceModuleOptions(['plans'], 'plans')), null)
  assert.equal(navigation.promotedSectionTabs(navigation.getWorkspaceModuleOptions(['finance'], 'finance')), null)
  assert.equal(navigation.promotedSectionTabs([]), null)
})

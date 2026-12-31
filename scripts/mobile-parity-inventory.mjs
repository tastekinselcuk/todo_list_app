// Deterministic static source inventory. This is not a claim of runtime parity:
// the output is the checklist for manual/native acceptance and contract tests.
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as parseSfc } from '@vue/compiler-sfc'
import { baseParse } from '@vue/compiler-dom'

const root = fileURLToPath(new URL('..', import.meta.url))
const groups = {
  plans: ['src/features/plans', 'src/features/quick_notes'],
  tasks: ['src/features/tasks'],
  detailed: ['src/features/todos'],
  quick: ['src/features/quick_notes'],
  secure: ['src/features/secure_notes'],
  code: ['src/features/code_snippets'],
  pomodoro: ['src/features/pomodoro'],
  learning: ['src/features/learning'],
  flashcards: ['src/features/flashcards'],
  workout: ['src/features/workout'],
  periodic: ['src/features/PeriodicTasks'],
  activities: ['src/features/activity_lists'],
  finance: ['src/features/finance'],
  chat: ['src/views/ChatView.vue', 'src/components/ui/ChatContactInfoPanel.vue', 'src/components/ui/ChatSharedContent.vue', 'src/components/ui/ChatAttachmentComposer.vue'],
  voice: ['src/views/VoiceRoomsView.vue', 'src/components/ui/VoiceRoomLobby.vue', 'src/components/ui/VoiceRoomPanel.vue'],
  globals: ['src/App.vue', 'src/views/WorkspaceTabs.vue','src/views/WorkspaceCustomizer.vue', 'src/components/ui/WorkspaceRail.vue', 'src/components/ui/NotificationCenter.vue', 'src/components/ui/UserProfileMenu.vue','src/components/ui/WorkspaceSearch.vue','src/components/ui/WorkspaceTrash.vue','src/features/ai','src/views/ProfileView.vue','src/views/LoginSignup.vue','src/features/analytics','src/features/mobile/components'],
}

const seenEvents = new Set(['click', 'submit', 'change', 'input', 'keydown', 'keyup', 'dblclick', 'pointerdown', 'touchstart', 'dragstart', 'drop', 'contextmenu'])
function walkFiles(path) {
  const absolute = join(root, path)
  if (path.endsWith('.vue')) return [absolute]
  return readdirSync(absolute, { withFileTypes:true }).sort((a,b)=>a.name.localeCompare(b.name))
    .flatMap(entry => entry.isDirectory() ? walkFiles(join(path,entry.name)) : entry.name.endsWith('.vue') ? [join(absolute,entry.name)] : [])
}
function collect(node, target, component) {
  if (node.type === 1) {
    const labels = node.props.filter(p=>p.type===6 && ['title','aria-label','data-action','data-testid','type'].includes(p.name)).map(p=>`${p.name}:${p.value?.content??''}`)
    for(const prop of node.props) {
      if(prop.type!==7 || prop.name!=='on' || !prop.arg || !prop.arg.isStatic) continue
      const event=prop.arg.content
      if (!seenEvents.has(event) && node.tagType!==1) continue
      const handler=prop.exp?.content?.replace(/\s+/g,' ').trim() || '(empty)'
      target.push({
        component, line: prop.loc.start.line, element:node.tag,
        event, handler, labels,
        mobileAcceptance:'pending-runtime-verification',
      })
    }
  }
  for(const child of node.children || []) collect(child,target,component)
}
function actionsFor(paths) {
  const list=[]
  for(const path of [...new Set(paths.flatMap(walkFiles))]) {
    const { descriptor }=parseSfc(readFileSync(path,'utf8'))
    if(!descriptor.template) continue
    const ast=baseParse(descriptor.template.content)
    collect(ast,list,relative(root,path))
  }
  return list
}
const catalog=readFileSync(join(root,'src/lib/moduleCatalog.ts'),'utf8')
const moduleIds=[...catalog.matchAll(/\{\s*id:'([^']+)'/g)].map(match=>match[1])
for(const id of moduleIds) if(!groups[id]) throw Error('Mobile inventory missing registry module: '+id)
const inventory={
  schemaVersion:1,
  disclaimer:'Static Vue template event inventory (template-relative line numbers). It is not proof that runtime, native, permissions or device UX work. Cross-reference source, validators, server contracts and test coverage before release.',
  storageModules:moduleIds,
  navigationAliases:{quick:'plans/timeless',pomodoro:'global:focus'},
  groups:Object.fromEntries(Object.entries(groups).map(([id,paths])=>[id,{paths,actions:actionsFor(paths)}]))
}
console.log(JSON.stringify(inventory,null,2))

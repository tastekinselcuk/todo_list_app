const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const vm = require('node:vm')
const vue = require('vue')
const pinia = require('pinia')
const { parse, compileScript } = require('@vue/compiler-sfc')

function load(source, deps = {}, globals = {}) {
  const exports = {}
  const env = { exports, require: name => deps[name] || require(name), console, crypto, Intl, Date, setTimeout, clearTimeout, ...globals }
  vm.compileFunction(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, Object.keys(env))(...Object.values(env))
  return exports
}
const accountProfile = load(fs.readFileSync('src/lib/accountProfile.ts', 'utf8'))
const group = (id, overrides = {}) => ({
  id, name: 'Community ' + id, description: 'Study collaboratively', avatar_tone: 'indigo', avatar_url: '', category: 'exam',
  visibility: 'public', join_policy: 'open', group_code: 'DEMO42', tags: [], member_count: 2, max_members: 50,
  is_member: true, my_role: 'owner', has_pending_request: false, pending_requests_count: 0,
  weekly_focus_goal_minutes: 600, weekly_team_focus_seconds: 3600, total_focus_seconds: 115200,
  leaderboard: [{ user_id: 'me', display_name: 'Focused member', focus_seconds: 3600 }, { user_id: 'zero', display_name: 'Zero member', focus_seconds: 0 }],
  members: [{ user_id: 'me', display_name: 'Owner', role: 'owner', username: 'owner', avatar_tone: 'indigo' }],
  projects: [], shared_resources: [], activity_events: [], pinned_announcement: '',
  ...overrides,
})

test('canonical community panel opens real focus room, gates controls, and omits cosmetic state', async () => {
  const { JSDOM } = require('jsdom')
  const dom = new JSDOM('<main></main>', { url: 'http://localhost/' })
  const doc = dom.window.document
  const runtime = require('@vue/runtime-dom')
  const previous = new Map(['Document', 'ShadowRoot'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis,key)]))
  for (const key of previous.keys()) globalThis[key] = dom.window[key]
  const renderer = vue.createRenderer({
    ...runtime.nodeOps, patchProp: runtime.patchProp,
    createElement: (tag, ns) => ns === 'svg' ? doc.createElementNS('http://www.w3.org/2000/svg', tag) : doc.createElement(tag),
    createText: t => doc.createTextNode(t), createComment: t => doc.createComment(t), querySelector: s => doc.querySelector(s),
    insertStaticContent(content, parent, anchor) { const tpl = doc.createElement('template'); tpl.innerHTML = content; const first = tpl.content.firstChild, last = tpl.content.lastChild; parent.insertBefore(tpl.content, anchor); return [first,last] },
  })
  const events = [], errors = [], toasts = []
  const focus = vue.reactive({ busy:false, activeRoom:null, dialogOpen:false, async openRoom(id) { events.push(['openRoom',id]); if (!this.fail) this.activeRoom={id}; return { success: !this.fail, code:'ROOM_NOT_FOUND' } } })
  const store = vue.reactive({
    selectedGroupDetail: group('alpha'), detailBusy:false, joinRequests:[], busy:false, leaderboardPeriod:'week',
    async openGroupFocusRoom(teamId) { events.push(['openGroupFocusRoom',teamId]); return { success:true, room:{id:'room-1'} } },
    async loadGroupDetail(id, period) { events.push(['loadGroupDetail',id,period]) },
    async joinOrRequestGroup(input) { events.push(['join',input.teamId]); return { success:true, status:'pending' } },
  })
  const placeholder = { setup: () => () => vue.h('span') }
  const icons = new Proxy({}, { get: () => placeholder })
  const source = fs.readFileSync('src/views/CommunityGroupsView.vue','utf8')
  const panel = load(compileScript(parse(source).descriptor,{id:'community-hub',inlineTemplate:true}).content,{
    vue, 'vue-i18n':{useI18n:()=>({t:key=>key,locale:vue.ref('en')})},'lucide-vue-next':icons,
    '@/stores/auth':{useAuthStore:()=>({user:{id:'me'}})},
    '@/stores/teams':{useTeamsStore:()=>store},'@/stores/focusRooms':{useFocusRoomsStore:()=>focus},
    '@/stores/ui':{useUIStore:()=>({addToast:(...args)=>toasts.push(args),showConfirm:async()=>false})},
    '@/stores/workspaces':{useWorkspacesStore:()=>({activeId:'workspace'})},
    '@/lib/supabase':{supabase:{rpc:async()=>({error:null})}},'@/lib/accountProfile':accountProfile,
    '@/lib/communityCovers':{isValidGroupAvatarUrl:()=>true},
    '@/components/ui/VoiceRoomLobby.vue':{default:placeholder},'@/components/ui/CustomSelect.vue':{default:placeholder},
    '@/components/ui/GroupAvatar.vue':{default:placeholder},'@/components/ui/GroupImagePicker.vue':{default:placeholder},
    '@/components/ui/UserSearchPicker.vue':{default:placeholder},
  },{document:doc,window:dom.window}).default
  const props=vue.reactive({embedded:true,teamId:'alpha',onOpenChat:id=>events.push(['chat',id])})
  const app=renderer.createApp({ setup:()=>()=>vue.h(panel,props) })
  app.config.errorHandler=error=>errors.push(error)
  const flush=async()=>{await new Promise(setImmediate);await vue.nextTick()}
  try {
    app.mount(doc.querySelector('main'));await flush()
    assert.deepEqual(errors,[])
    assert.equal(doc.querySelectorAll('h1').length,1)
    assert.equal(doc.querySelector('h1').textContent,'Community alpha')
    assert.equal(doc.querySelectorAll('[role="tab"]').length,3)
    assert.equal(doc.body.textContent.includes('Zero member'),false)
    assert.equal(doc.body.textContent.includes('Focused member'),true)
    assert.equal(doc.body.textContent.includes('community.liveDeskTitle'),false)
    assert.equal(doc.querySelector('[data-open-group-focus-room]').textContent.trim(),'community.focusTogether')
    doc.querySelector('[data-open-group-focus-room]').click();await flush()
    assert.deepEqual(events.slice(0,2),[['openGroupFocusRoom','alpha'],['openRoom','room-1']])
    assert.equal(focus.dialogOpen,true)
    focus.dialogOpen=false;focus.activeRoom=null;focus.fail=true
    doc.querySelector('[data-open-group-focus-room]').click();await flush()
    assert.equal(focus.dialogOpen,false,'failed room loading never claims success')
    assert.equal(toasts.at(-1)[1],'error')
    doc.querySelector('[data-open-group-chat]').click();await flush()
    assert.deepEqual(events.at(-1),['chat','alpha'])
    doc.querySelector('[data-community-tab="manage"]').click();await flush()
    assert.ok(doc.querySelector('details'),'admin settings are contextual')
    store.selectedGroupDetail=group('alpha',{is_member:false,my_role:null,has_pending_request:true});await flush()
    assert.equal(doc.querySelectorAll('[role="tab"]').length,1)
    assert.equal(doc.querySelector('[data-open-group-chat]'),null)
    assert.equal(doc.querySelector('[data-open-group-focus-room]'),null)
    assert.ok(doc.body.textContent.includes('community.pendingApproval'))
    assert.equal(doc.querySelector('[data-community-focus-summary]'),null)
    props.teamId='beta';await flush()
    assert.equal(doc.querySelector('h1'),null,'previous group cannot remain visible after navigation')
    assert.ok(doc.querySelector('[role="alert"]'))
    assert.deepEqual(errors,[])
  } finally {
    app.unmount();dom.window.close();for(const [key,descriptor] of previous) { if(descriptor) Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key] }
  }
})

test('out-of-order community detail and join request responses cannot overwrite newer selection', async () => {
  pinia.setActivePinia(pinia.createPinia())
  const auth = vue.reactive({user:{id:'me'}})
  const pending = new Map()
  const rpc = (name,args) => new Promise(resolve => pending.set(name + ':' + args.p_team_id,resolve))
  const teams = load(fs.readFileSync('src/stores/teams.ts','utf8'),{
    vue,pinia,'@/lib/supabase':{supabase:{rpc}},'./auth':{useAuthStore:()=>auth},'@/lib/accountProfile':accountProfile,
  }).useTeamsStore()
  const old=teams.loadGroupDetail('alpha','day')
  pending.get('get_community_group_detail:alpha')({data:group('alpha'),error:null})
  await new Promise(setImmediate)
  assert.ok(pending.has('list_group_join_requests:alpha'))
  const next=teams.loadGroupDetail('beta','week')
  pending.get('get_community_group_detail:beta')({data:group('beta',{my_role:'member'}),error:null})
  await next
  pending.get('list_group_join_requests:alpha')({data:[{id:'old',team_id:'alpha'}],error:null})
  await old
  assert.equal(teams.selectedGroupDetail.id,'beta')
  assert.equal(teams.leaderboardPeriod,'week')
  assert.deepEqual(teams.joinRequests,[])
  assert.equal(teams.detailBusy,false)
  const stale=teams.loadGroupDetail('alpha')
  const active=teams.loadGroupDetail('beta')
  pending.get('get_community_group_detail:beta')({data:group('beta',{my_role:'member'}),error:null})
  await active
  pending.get('get_community_group_detail:alpha')({data:group('alpha'),error:null})
  await stale
  assert.equal(teams.selectedGroupDetail.id,'beta')
  const signingOut=teams.loadGroupDetail('alpha')
  auth.user=null
  pending.get('get_community_group_detail:alpha')({data:group('alpha'),error:null})
  await signingOut
  assert.equal(teams.selectedGroupDetail,null)
  assert.equal(teams.detailBusy,false)
})

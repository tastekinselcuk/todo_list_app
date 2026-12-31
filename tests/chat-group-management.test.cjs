const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const vue = require('vue')
const pinia = require('pinia')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { projectDB } = require('./helpers/project-db.cjs')

const ALICE = '22222222-2222-4222-8222-222222222222'
const BOB = '33333333-3333-4333-8333-333333333333'
const CAROL = '44444444-4444-4444-8444-444444444444'

async function createCommunityFixture() {
  const f = await projectDB([
    '202610110002_pomonotes',
    '202610110003_focus_repair',
    '202610110001_reminder_delivery',
  ])
  await f.db.exec(`
    alter table auth.users add column if not exists raw_user_meta_data jsonb default '{}'::jsonb;
    alter table todos add column if not exists description text;
    alter table code_snippets add column if not exists title text;
    alter table activity_items add column if not exists title text, add column if not exists subtitle text, add column if not exists notes text;
    create or replace function public.session_mfa_satisfied() returns boolean language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.mfa', true), ''), 'true') = 'true';
    $$;
  `)
  for (const name of [
    '202610120003_workspace_search',
    '202610170001_workspace_trash',
    '202610180001_tasks_calendar',
    '202610230001_api_budgets',
    '202611090001_unified_work_details',
    '202611210001_user_profiles_identity',
    '202611210002_social_invitations_and_notifications',
    '202611210003_focus_rooms',
    '202611210004_teams_and_task_assignments',
    '202611220001_collaborative_work_tasks',
    '202611230001_community_study_groups',
    '202611230002_chat_messaging_system',
    '202611300001_chat_filters_and_lists',
    '202611300002_chat_clear_and_group_delete',
    '202612010001_chat_forward_compatibility',
    '202612290101_chat_group_management',
  ]) {
    await f.db.exec(fs.readFileSync(`supabase/migrations/${name}.sql`, 'utf8'))
  }
  await f.db.exec(`
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${ALICE}', 'alice@example.test', '{"full_name":"Alice Lead","avatar_tone":"indigo"}'),
      ('${BOB}', 'bob@example.test', '{"full_name":"Bob Eng","avatar_tone":"emerald"}'),
      ('${CAROL}', 'carol@example.test', '{"full_name":"Carol Study","avatar_tone":"rose"}')
    on conflict (id) do nothing;
  `)
  return f
}

async function asUser(db, uid, fn) {
  await db.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true);`)
  return fn()
}


test('private chat group roles, invitations and ownership remain server enforced', async () => {
  const {db} = await createCommunityFixture()
  const queryAs = async(uid, sql) => {await db.exec('begin'); try{ const out=await asUser(db,uid,()=>db.query(sql));await db.exec('commit');return out.rows[0]?.res }catch(e){await db.exec('rollback');throw e}}
  try {
    for(const [uid,handle] of [[ALICE,'alice.lead'],[BOB,'bob.eng'],[CAROL,'carol.study']]){
      await queryAs(uid,`select public.claim_or_update_username('${handle}') as res`)
    }
    const g=await queryAs(ALICE,"select public.create_team('Private group','Testing') as res")
    const actual=(await db.query(`select visibility,join_policy from public.teams where id='${g.id}'`)).rows[0]
    assert.equal(actual.visibility,'private');assert.equal(actual.join_policy,'invite_only')
    await db.exec(`insert into public.team_members(team_id,user_id,role) values ('${g.id}','${BOB}','member')`)
    await assert.rejects(queryAs(BOB,`select public.set_chat_group_member_role('${g.id}','${BOB}','admin') as res`),/TEAM_OWNER_REQUIRED/)
    await assert.rejects(queryAs(CAROL,`select public.list_chat_group_invitations('${g.id}') as res`),/TEAM_ADMIN_REQUIRED/)
    await queryAs(ALICE,`select public.set_chat_group_member_role('${g.id}','${BOB}','admin') as res`)
    assert.equal((await db.query(`select role from public.team_members where team_id='${g.id}' and user_id='${BOB}'`)).rows[0].role,'admin')
    await assert.rejects(queryAs(BOB,`select public.set_chat_group_member_role('${g.id}','${ALICE}','member') as res`),/TEAM_OWNER_REQUIRED/)
    // Use the canonical invitation RPC, then revoke with group authorization.
    const inv=await queryAs(ALICE,`select public.invite_user_to_team('${g.id}','${CAROL}','member') as res`)
    const invites=await queryAs(ALICE,`select public.list_chat_group_invitations('${g.id}') as res`)
    assert.equal(invites.length,1); assert.equal(invites[0].id,inv.id)
    await assert.rejects(queryAs(BOB,`select public.revoke_chat_group_invitation('${g.id}','${inv.id}') as res`),/INVITE_INVALID/)
    await queryAs(ALICE,`select public.revoke_chat_group_invitation('${g.id}','${inv.id}') as res`)
    assert.deepEqual(await queryAs(ALICE,`select public.list_chat_group_invitations('${g.id}') as res`),[])
    await assert.rejects(queryAs(BOB,`select public.invite_user_to_team('${g.id}','${CAROL}','admin') as res`),/TEAM_ADMIN_REQUIRED/)
    const invite2=await queryAs(BOB,`select public.invite_user_to_team('${g.id}','${CAROL}','member') as res`)
    await queryAs(CAROL,`select public.respond_social_invitation('${invite2.id}','accept') as res`)
    assert.equal((await db.query(`select role from public.team_members where team_id='${g.id}' and user_id='${CAROL}'`)).rows[0].role,'member')
    await queryAs(BOB,`select public.remove_team_member('${g.id}','${CAROL}') as res`)
    assert.equal((await db.query(`select count(*)::int as count from public.team_members where team_id='${g.id}' and user_id='${CAROL}'`)).rows[0].count,0)
    await queryAs(ALICE,`select public.set_chat_group_member_role('${g.id}','${BOB}','owner') as res`)
    const owner=(await db.query(`select owner_id from public.teams where id='${g.id}'`)).rows[0]
    assert.equal(owner.owner_id,BOB)
    await assert.rejects(queryAs(ALICE,`select public.set_chat_group_member_role('${g.id}','${BOB}','member') as res`),/TEAM_OWNER_REQUIRED/)
    await queryAs(BOB,`select public.set_chat_group_member_role('${g.id}','${ALICE}','member') as res`)
    assert.equal((await db.query(`select role from public.team_members where team_id='${g.id}' and user_id='${ALICE}'`)).rows[0].role,'member')
  } finally { await db.close() }
})
test('DM header opens a dismissible info panel; profile CTA uses verified identity',()=>{
 const source=fs.readFileSync('src/views/ChatView.vue','utf8')
 const panel=fs.readFileSync('src/components/ui/ChatContactInfoPanel.vue','utf8')
 assert.match(source,/openContactInfo\(\)/)
 assert.doesNotMatch(source,/openPublicProfile\(selectedConv\.peer_user_id\)/)
 assert.match(panel,/found\.profile\?\.id===id/)
 assert.match(panel,/profile\.value\.id===props\.conversation\.peer_user_id\)emit\('profile',profile\.value\.id\)/)
 assert.match(panel,/@click\.self="\$emit\('close'\)"/)
 for(const file of ['src/views/ChatView.vue','src/components/ui/ChatContactInfoPanel.vue']) {
   const {descriptor,errors}=parse(fs.readFileSync(file,'utf8'));assert.equal(errors.length,0)
   assert.doesNotThrow(()=>compileScript(descriptor,{id:file,inlineTemplate:true}))
 }
})
test('contact drawer renders verified profile, dismisses on backdrop and rejects mismatched identity', async()=>{
 const {JSDOM}=require('jsdom'), dom=new JSDOM('<main></main>',{url:'http://localhost/'})
 const doc=dom.window.document,runtime=require('@vue/runtime-dom')
 const prev=new Map(['Document','ShadowRoot'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]))
 for(const k of prev.keys())globalThis[k]=dom.window[k]
 const renderer=vue.createRenderer({...runtime.nodeOps,patchProp:runtime.patchProp,createElement:(tag,ns)=>ns==='svg'?doc.createElementNS('http://www.w3.org/2000/svg',tag):doc.createElement(tag),createText:t=>doc.createTextNode(t),createComment:t=>doc.createComment(t),querySelector:s=>doc.querySelector(s)})
 const placeholder={setup:()=>()=>vue.h('span')}
 const panelSource=compileScript(parse(fs.readFileSync('src/components/ui/ChatContactInfoPanel.vue','utf8')).descriptor,{id:'contact-info',inlineTemplate:true}).content
 const conv=vue.ref({id:'conversation',peer_user_id:BOB,peer_username:'bob.eng',title:'Bob',avatar_url:'',muted:false})
 const events=[], ex={}, mobile=vue.ref(false)
 const sheetModule={}
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/features/mobile/useMobileSheet.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:sheetModule,require})
 let profileReads=0
 vm.runInNewContext(ts.transpileModule(panelSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports:ex,require:n=>({
   vue,'lucide-vue-next':new Proxy({},{get:(_,name)=>({setup:()=>()=>vue.h('span',{'data-icon':String(name)})})}),'vue-i18n':{useI18n:()=>({locale:vue.ref('en'),t:k=>k})},'@/features/mobile/useMobileSheet':sheetModule,
   '@/stores/profile':{useProfileStore:()=>({getPublicProfile:async()=>{profileReads++;return {profile:{id:BOB,bio:'Approved public bio'}}},getPublicProfileByUsername:async()=>({profile:null})})}
 }[n]||require(n)),console})
 const app=renderer.createApp({setup:()=>()=>vue.h(ex.default,{conversation:conv.value,messages:[],mobile:mobile.value,onProfile:id=>events.push(id),onClose:()=>events.push('closed')})})
 try{
  app.mount(doc.querySelector('main')); await vue.nextTick();await new Promise(setImmediate);await vue.nextTick()
  assert.ok(doc.querySelector('[role=dialog]'))
  const profileButton=Array.from(doc.querySelectorAll('button')).find(b=>b.textContent.includes('View profile'))
  assert.ok(profileButton);assert.equal(profileButton.disabled,false);assert.equal(profileReads,1)
  mobile.value=true;await vue.nextTick();assert.ok(doc.querySelector('[role=dialog].rounded-t-3xl'));assert.equal(profileReads,1)
  const muteButton=doc.querySelector('button[aria-label="Mute notifications"]')
  assert.ok(muteButton.querySelector('[data-icon="Bell"]'))
  conv.value={...conv.value,muted:true};await vue.nextTick();await new Promise(setImmediate);await vue.nextTick()
  assert.equal(muteButton.getAttribute('aria-label'),'Unmute notifications')
  assert.ok(muteButton.querySelector('[data-icon="BellOff"]'))
  assert.equal(profileReads,1);assert.equal(doc.body.contains(profileButton),true);assert.equal(profileButton.disabled,false)
  profileButton.click();assert.deepEqual(events,[BOB])
  doc.querySelector('main > div').click();assert.deepEqual(events,[BOB,'closed'])
  conv.value={...conv.value,peer_user_id:CAROL};await vue.nextTick();await new Promise(setImmediate);await vue.nextTick()
  assert.equal(profileReads,2);assert.equal(doc.body.contains(profileButton),true);assert.equal(profileButton.disabled,true)
  profileButton.click();assert.deepEqual(events,[BOB,'closed'])
 }finally{app.unmount();for(const [k,d] of prev){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]}dom.window.close()}
})

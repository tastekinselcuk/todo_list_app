const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')

const owner = '10000000-0000-0000-0000-000000000001'
const guest = '20000000-0000-0000-0000-000000000002'

async function createFullFixture({ beforeRetirement = false } = {}) {
  const db = new PGlite()
  const contract = JSON.parse(fs.readFileSync('supabase/bootstrap/contract.json', 'utf8'))
  const { baselineTransaction } = await import('../scripts/database-baseline.mjs')
  const { migrationFiles, migrationTransaction } = await import('../scripts/migration-contract.mjs')

  await db.exec("set time zone 'UTC'")
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create role authenticator;
    create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb, updated_at timestamptz);
    create table auth.mfa_factors(user_id uuid, status text);
    create table auth.sessions(id uuid, user_id uuid);
    create function auth.uid() returns uuid language sql as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text);
    alter table storage.objects enable row level security;
    create function storage.foldername(path text) returns text[] language sql immutable as 'select string_to_array(path, ''/'')';
    alter table storage.objects enable row level security;
    create schema cron;
    create table cron.job(jobname text, active boolean, schedule text);
    create schema vault;
    create table vault.secrets(name text);
    create table vault.decrypted_secrets(name text, decrypted_secret text);
    create schema extensions;
    create schema net;
    create schema realtime;
    create table realtime.messages (id uuid default gen_random_uuid(), payload jsonb, event text, topic text, private boolean, extension text default 'broadcast');
    alter table realtime.messages enable row level security;
    grant usage on schema realtime to anon,authenticated;
    grant select,insert on realtime.messages to anon,authenticated;
    create function realtime.topic() returns text language sql stable as 'select current_setting(''realtime.topic'',true)';
    create function realtime.send(p_body jsonb,p_event text,p_topic text,p_private boolean) returns void language sql as
      'insert into realtime.messages(payload,event,topic,private) values(p_body,p_event,p_topic,p_private)';
    create policy synthetic_broad_read on realtime.messages for select to anon,authenticated using(true);
    create policy synthetic_broad_insert on realtime.messages for insert to anon,authenticated with check(true);
    insert into auth.users(id, email, email_confirmed_at) values
      ('${owner}', 'owner@test.invalid', now()),
      ('${guest}', 'guest@test.invalid', now());
  `)

  await db.exec(baselineTransaction())
  await db.exec('set search_path=public; set row_security=on')
  for (const file of migrationFiles().filter(f => f.version > contract.through && (!beforeRetirement || f.version !== "202612290001"))) {
    await db.exec(migrationTransaction(file))
  }

  async function as(id, role = 'authenticated', aal = 'aal2') {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id || ''])
    await db.query("select set_config('request.jwt.claims', $1, false)", [
      id ? JSON.stringify({ sub: id, aal }) : '{}',
    ])
    await db.exec(`set role ${role}`)
  }

  const rpc = async (sql, args = []) => (await db.query(sql, args)).rows[0].result

  await as(owner)
  const wid = await rpc('select ensure_default_workspace() as result')
  await rpc('select ensure_module_bindings($1) as result', [wid])
  await db.exec('reset role')
  await db.query(
    "update public.workspaces set active_modules=array['plans','detailed','quick','secure','code','pomodoro','learning','flashcards','workout','periodic','activities','finance','tasks','calendar'] where id=$1",
    [wid]
  )

  await as(guest)
  const gwid = await rpc('select ensure_default_workspace() as result')
  await rpc('select ensure_module_bindings($1) as result', [gwid])

  return { db, owner, guest, wid, gwid, as, rpc }
}


const THIRD = '30000000-0000-4000-8000-000000000003'
test('additive chat migrations preserve historical membership and workspace behavior before optional retirement', async () => {
  const {db, owner: A, guest: B, wid, as, rpc} = await createFullFixture({beforeRetirement:true})
  const user = async (uid, sql, args = []) => { await as(uid); return rpc(sql, args) }
  const admin = async (sql, args = []) => { await db.exec('reset role'); return (await db.query(sql, args)).rows }
  try {
    await admin("insert into auth.users(id,email,email_confirmed_at) values ($1,'timeline-outsider@example.test',now())", [THIRD])
    for (const [uid, handle] of [[A,'timeline.alice'],[B,'timeline.bob'],[THIRD,'timeline.carol']]) {
      await user(uid,"select public.claim_or_update_username($1) as result",[handle])
    }
    const group = await user(A,"select public.create_community_group('Community Synthetic','Test workspace','indigo','public','open','exam') as result")
    const conversation = await user(A,'select public.open_or_create_team_conversation($1) as result',[group.id])
    await user(A,"select public.send_chat_message($1,'Before membership') as result",[conversation.id])
    const joined = await user(B,"select public.join_or_request_group($1,null,'') as result",[group.id])
    assert.equal(joined.status,'joined')
    assert.equal((await user(B,"select public.join_or_request_group($1,null,'') as result",[group.id])).status,'already_member')
    const activity = await admin("select id,created_at from public.team_activity_events where team_id=$1 and event_type='member_joined'",[group.id])
    assert.equal(activity.length,1)
    const rows = await user(A,'select public.list_chat_timeline($1) as result',[conversation.id])
    assert.deepEqual(rows.map(row=>row.system_event ?? row.body),['Before membership','member_joined'])
    assert.equal(rows[1].id,activity[0].id)
    assert.equal(rows[1].sender_username,'timeline.bob')
    const newest=await user(A,'select public.list_chat_history_page($1,1) as result',[conversation.id])
    assert.equal(newest[0].system_event,'member_joined')
    const older=await user(A,'select public.list_chat_history_page($1,1,\'\',$2,0,$3) as result',[conversation.id,newest[0].created_at,newest[0].id])
    assert.equal(older[0].body,'Before membership')
    assert.deepEqual(await user(A,"select public.list_chat_history_page($1,80,'Before') as result",[conversation.id]),rows.slice(0,1))

    assert.equal(Object.hasOwn(rows[1],'body'),false)
    assert.equal((await user(A,'select public.list_chat_messages($1) as result',[conversation.id])).length,1)
    assert.equal((await admin('select count(*)::int as count from public.chat_messages where conversation_id=$1',[conversation.id]))[0].count,1)
    assert.equal((await admin("select count(*)::int as count from public.notifications where entity_id=$1",[activity[0].id]))[0].count,0)
    assert.deepEqual(await user(A,"select public.list_chat_timeline($1,80,'Before') as result",[conversation.id]),rows.slice(0,1))
    await as(THIRD)
    await assert.rejects(db.query('select public.list_chat_timeline($1)',[conversation.id]),/NOT_AUTHORIZED/)
    await as(null,'anon')
    await assert.rejects(db.query('select public.list_chat_timeline($1)',[conversation.id]),/permission denied/)

    // Reproduce the actual UI's live desk, room, project and shared resource
    // entry-point RPCs against the full current migration chain.
    const status = await user(B,"select public.set_live_focus_status(true,'Calculus',25) as result")
    assert.equal(status.is_focusing,true)
    let detail = await user(A,"select public.get_community_group_detail($1,'week') as result",[group.id])
    assert.equal(detail.members.find(m=>m.user_id===B).is_focusing,true)
    const room = await user(A,"select public.open_or_create_group_focus_room($1) as result",[group.id])
    const joinedRoom = await user(B,"select public.open_or_create_group_focus_room($1) as result",[group.id])
    assert.equal(joinedRoom.id,room.id)
    assert.equal((await user(B,"select public.get_focus_room($1) as result",[room.id])).id,room.id)
    const projectId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    const project = await user(A,"select public.work_mutate($1,'project','create',$2,$3,null) as result",[wid,projectId,{name:'Synthetic shared project',team_id:group.id}])
    assert.equal(project.id,projectId)
    const resource = await user(A,"select public.share_resource_to_group($1,'tasks','Synthetic shared project','',null,$2,'editor') as result",[group.id,projectId])
    assert.equal(resource.project_id,projectId)
    detail = await user(B,"select public.get_community_group_detail($1,'week') as result",[group.id])
    assert.equal(detail.projects.some(p=>p.id===projectId),true)
    assert.equal(detail.shared_resources.some(r=>r.id===resource.id),true)
    await user(B,"select public.set_live_focus_status(false,'',25) as result")

    await user(A,'select public.clear_chat_conversation($1) as result',[conversation.id])
    assert.deepEqual(await user(A,'select public.list_chat_timeline($1) as result',[conversation.id]),[])
    assert.equal((await user(B,'select public.list_chat_timeline($1) as result',[conversation.id])).some(row=>row.system_event==='member_joined'),true)
    await user(B,'select public.leave_community_group($1) as result',[group.id])
    await as(B)
    await assert.rejects(db.query('select public.list_chat_timeline($1)',[conversation.id]),/NOT_AUTHORIZED/)

    // The approval path uses the same canonical activity event.
    const gated = await user(A,"select public.create_community_group('Approval Synthetic','','slate','public','approval','general') as result")
    const gatedConversation = await user(A,'select public.open_or_create_team_conversation($1) as result',[gated.id])
    await user(B,"select public.join_or_request_group($1,null,'') as result",[gated.id])
    assert.deepEqual(await user(A,'select public.list_chat_timeline($1) as result',[gatedConversation.id]),[])
    const pending=(await admin("select id from public.team_join_requests where team_id=$1 and user_id=$2 and status='pending'",[gated.id,B]))[0]
    await user(A,"select public.respond_group_join_request($1,'approved') as result",[pending.id])
    const approvedRows=await user(A,'select public.list_chat_timeline($1) as result',[gatedConversation.id])
    assert.equal(approvedRows.length,1)
    assert.equal(approvedRows[0].system_event,'member_joined')
    await user(A,'select public.block_user($1) as result',[B])
    assert.deepEqual(await user(A,'select public.list_chat_timeline($1) as result',[gatedConversation.id]),[])
  } finally { await db.close() }
})

test('community retirement denies exclusive application RPCs but keeps legacy records and private group messaging intact', async () => {
  const {db, owner:A, guest:B, as, rpc} = await createFullFixture({beforeRetirement:true})
  const user = async (uid,sql,args=[]) => { await as(uid); return rpc(sql,args) }
  const admin = async (sql,args=[]) => {await db.exec('reset role'); return (await db.query(sql,args)).rows}
  const signatures = [
    'create_community_group(text,text,text,text,text,text,text[],integer,integer,text,text)',
    'discover_public_groups(text,text,text,integer)',
    'set_live_focus_status(boolean,text,integer)',
    'record_community_focus_session(integer,text,text)',
    'share_resource_to_group(uuid,text,text,text,uuid,uuid,text)',
    'remove_group_shared_resource(uuid)',
    'open_or_create_group_focus_room(uuid)',
    'get_community_group_detail(uuid,text)'
  ]
  try {
    const old=await user(A,"select public.create_community_group('Existing Synthetic','','indigo','public','open','general') as result")
    const oldConv=await user(A,'select public.open_or_create_team_conversation($1) as result',[old.id])
    await user(A,"select public.send_chat_message($1,'Before archive') as result",[oldConv.id])
    await user(B,"select public.join_or_request_group($1,null,'') as result",[old.id])
    const before=await user(A,'select public.list_chat_timeline($1) as result',[oldConv.id])
    assert.equal(before.length,2)
    await db.exec('reset role')
    const {migrationFiles,migrationTransaction}=await import('../scripts/migration-contract.mjs')
    await db.exec(migrationTransaction(migrationFiles().find(f=>f.version==='202612290001')))
    for (const signature of signatures) {
      const rows=await admin("select has_function_privilege('authenticated',$1,'EXECUTE') as auth_ok,has_function_privilege('anon',$1,'EXECUTE') as anon_ok",['public.'+signature])
      assert.equal(rows[0].auth_ok,false,signature)
      assert.equal(rows[0].anon_ok,false,signature)
    }
    await as(A)
    await assert.rejects(db.query("select public.discover_public_groups()"),/permission denied/)
    await assert.rejects(db.query("select public.create_community_group('Retired')"),/permission denied/)
    assert.deepEqual(await user(A,'select public.list_chat_timeline($1) as result',[oldConv.id]),before)
    const privateGroup=await user(A,"select public.create_team('Private synthetic','','indigo') as result")
    const row=(await admin('select visibility,join_policy from public.teams where id=$1',[privateGroup.id]))[0]
    assert.deepEqual(row,{visibility:'private',join_policy:'invite_only'})
    const invite=await user(A,"select public.invite_user_to_team($1,$2,'member') as result",[privateGroup.id,B])
    await user(B,"select public.respond_social_invitation($1,'accept',null) as result",[invite.id])
    await user(A,"select public.update_community_group_settings($1,p_name=>'Renamed synthetic') as result",[privateGroup.id])
    const conv=await user(A,'select public.open_or_create_team_conversation($1) as result',[privateGroup.id])
    const sent=await user(B,"select public.send_chat_message($1,'Private group chat') as result",[conv.id])
    assert.ok((await user(A,'select public.list_chat_messages($1) as result',[conv.id])).some(m=>m.id===sent.id))
    const dm=await user(A,'select public.open_or_create_dm_conversation($1) as result',[B])
    const direct=await user(A,"select public.send_chat_message($1,'Direct chat') as result",[dm.id])
    assert.ok((await user(B,'select public.list_chat_messages($1) as result',[dm.id])).some(m=>m.id===direct.id))
    await user(B,'select public.leave_community_group($1) as result',[privateGroup.id])
    await as(B)
    await assert.rejects(db.query('select public.list_chat_messages($1)',[conv.id]),/NOT_AUTHORIZED/)
  } finally { await db.close() }
})

test('group chat store renders real membership event but uses only regular message ID for read receipt', async () => {
  const vm=require('node:vm'), ts=require('typescript'), vue=require('vue'), pinia=require('pinia')
  const auth=vue.reactive({user:{id:owner}})
  const calls=[]
  const normal={id:'ordinary-message',conversation_id:'synthetic-chat',body:'Hello',created_at:'2026-01-01T00:00:00Z'}
  const event={id:'canonical-activity',conversation_id:'synthetic-chat',system_event:'member_joined',
    sender_display_name:'New member',created_at:'2026-01-01T01:00:00Z'}
  const supabase={
    async rpc(name,args) {
      calls.push({name,args})
      if(name==='list_chat_conversations')return {data:[{id:'synthetic-chat',kind:'team'}]}
      if(name==='list_chat_history_page')return {data:[normal,event]}
      if(name==='mark_chat_conversation_seen')return {data:{unread_count:0}}
      return {data:[]}
    },
    channel() {return {on(){return this},subscribe(){return this}}},
    async removeChannel(){},
  }
  function load(file,deps={}) {
    const exports={}
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{
      compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
    }).outputText,{
      exports, require:n=>deps[n]||require(n), console,setTimeout,clearTimeout,setInterval,clearInterval,
      document:{visibilityState:'visible'},
    })
    return exports
  }
  pinia.setActivePinia(pinia.createPinia())
  const store=load('src/stores/chat.ts',{vue,pinia,'@/features/mobile/chatOutboxPersistence':{nativeChatOutboxPersistence:null},'./auth':{useAuthStore:()=>auth},'@/lib/supabase':{supabase},'@/lib/accountProfile':load('src/lib/accountProfile.ts'),'@/lib/chatQuality':load('src/lib/chatQuality.ts')}).useChatStore()
  try {
    store.setViewActive(true)
    await store.loadConversations()
    await store.selectConversation('synthetic-chat')
    assert.equal(store.messages.at(-1).system_event,'member_joined')
    const seen=calls.filter(call=>call.name==='mark_chat_conversation_seen')
    assert.equal(seen.length,1)
    assert.equal(seen[0].args.p_message_id,'ordinary-message')
  } finally {store.reset()}
})

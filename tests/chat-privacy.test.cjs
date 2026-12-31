const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')

const owner = '10000000-0000-0000-0000-000000000001'
const guest = '20000000-0000-0000-0000-000000000002'

async function createFullFixture() {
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
  for (const file of migrationFiles().filter(f => f.version > contract.through)) {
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

const CAROL='30000000-0000-4000-8000-000000000003'
const LEASE_A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const LEASE_B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const LEASE_C='cccccccc-cccc-4ccc-8ccc-cccccccccccc'

test('full migrations enforce private invalidations, unified chat visibility, privacy-respecting presence and scope revocation', async () => {
  const {db,owner:A,guest:B,as,rpc}=await createFullFixture()
  const user=async(uid,sql,args=[])=>{await as(uid);return rpc(sql,args)}
  const query=async(uid,sql,args=[])=>{await as(uid);return (await db.query(sql,args)).rows}
  const admin=async(sql,args=[])=>{await db.exec('reset role');return (await db.query(sql,args)).rows}
  const noAccess=async(uid,sql,args=[])=>{await as(uid);await assert.rejects(db.query(sql,args),e=>e.code==='42501' || /permission denied|NOT_AUTHORIZED|USER_BLOCKED/.test(e.message))}
  try {
    await admin("insert into auth.users(id,email,email_confirmed_at) values($1,'synthetic@privacy.invalid',now())",[CAROL])
    for(const [uid,name] of [[A,'privacy.alice'],[B,'privacy.bob'],[CAROL,'privacy.carol']])
      await user(uid,'select public.claim_or_update_username($1) as result',[name])
    const conv=(await user(A,'select public.open_or_create_dm_conversation($1) as result',[B])).id
    const first=await user(A,"select public.send_chat_message($1,'SYNTHETIC_INITIAL') as result",[conv])
    const notice=(await user(B,'select public.list_notifications() as result')).find(n=>n.payload.message_id===first.id)
    assert.equal(notice.payload.preview,'SYNTHETIC_INITIAL')
    assert.equal((await query(B,'select payload from public.notifications where id=$1',[notice.id]))[0].payload.preview,undefined)
    assert.equal((await query(CAROL,'select id from public.chat_messages where id=$1',[first.id])).length,0)
    await noAccess(CAROL,'select private.can_access_chat_conversation($1,$2)',[conv,A])
    // No read mark on fetch; explicit boundary does not include a later incoming message.
    const second=await user(A,"select public.send_chat_message($1,'SYNTHETIC_SECOND') as result",[conv])
    assert.equal((await user(B,'select public.list_chat_messages($1) as result',[conv])).length,2)
    assert.equal((await user(B,'select public.list_notifications() as result')).find(n=>n.id===notice.id).read_at,null)
    const seen=await user(B,'select public.mark_chat_conversation_seen($1,$2) as result',[conv,first.id])
    assert.equal(seen.unread_count,1)
    assert.ok((await user(B,'select public.list_notifications() as result')).find(n=>n.id===notice.id).read_at)
    assert.equal((await user(B,'select public.list_notifications() as result')).find(n=>n.payload.message_id===second.id).read_at,null)
    await user(B,'select public.mark_chat_conversation_read($1) as result',[conv])
    assert.equal((await user(B,'select public.list_chat_conversations() as result'))[0].unread_count,0)
    await user(A,"select public.edit_chat_message($1,'SYNTHETIC_EDITED') as result",[first.id])
    assert.equal((await user(B,'select public.list_notifications() as result')).find(n=>n.id===notice.id).payload.preview,'SYNTHETIC_EDITED')
    await user(B,'select public.clear_chat_conversation($1) as result',[conv])
    assert.deepEqual(await user(B,'select public.list_chat_messages($1) as result',[conv]),[])
    assert.deepEqual(await query(B,'select body from public.chat_messages where id=$1',[first.id]),[])
    assert.deepEqual(await query(B,'select last_message_preview from public.chat_conversations where id=$1',[conv]),[])
    assert.equal((await user(A,'select public.list_chat_messages($1) as result',[conv])).length,2)
    const redacted=(await user(B,'select public.list_notifications() as result')).find(n=>n.id===notice.id)
    assert.deepEqual(redacted.payload,{unavailable:true})
    assert.equal(redacted.actor_id,null)
    assert.equal((await query(B,'select payload from public.notifications where id=$1',[notice.id])).length,0)
    await noAccess(B,"select public.toggle_chat_reaction($1,'👍')",[first.id])
    await noAccess(B,'select public.toggle_pin_chat_message($1)',[first.id])
    const reply=await user(A,"select public.send_chat_message($1,'SYNTHETIC_REPLY',$2) as result",[conv,first.id])
    const messages=await user(B,'select public.list_chat_messages($1) as result',[conv])
    assert.equal(messages.length,1)
    assert.equal(messages[0].id,reply.id)
    assert.equal(messages[0].reply_preview,'')
    assert.equal(messages[0].reply_to_id,null)
    assert.equal((await user(A,'select public.list_chat_messages($1) as result',[conv])).at(-1).reply_preview,'SYNTHETIC_EDITED')
    const noticeReply=(await user(B,'select public.list_notifications() as result')).find(n=>n.payload.message_id===reply.id)
    await user(A,'select public.delete_chat_message($1) as result',[reply.id])
    assert.deepEqual((await user(B,'select public.list_notifications() as result')).find(n=>n.id===noticeReply.id).payload,{unavailable:true})
    const dmSummary=async(uid)=>(await user(uid,'select public.list_chat_conversations() as result')).find(c=>c.id===conv)
    assert.equal((await dmSummary(A)).can_send_message,true)
    assert.equal((await dmSummary(B)).can_send_message,true)
    await user(B,'select public.block_user($1) as result',[A])
    const blockedSummary=await dmSummary(A), blockerSummary=await dmSummary(B)
    assert.equal(blockedSummary.can_send_message,false)
    assert.equal(blockedSummary.is_peer_blocked,false,'no reverse block identity exposed')
    assert.equal(blockerSummary.can_send_message,false)
    assert.equal(blockerSummary.is_peer_blocked,true)
    assert.equal(await dmSummary(CAROL),undefined,'unrelated account cannot see availability')
    assert.equal('blocked_by_peer' in blockedSummary,false)
    await noAccess(B,"select public.send_chat_message($1,'SHOULD_NOT_WRITE')",[conv])
    await noAccess(A,"select public.send_chat_message($1,'SHOULD_NOT_WRITE')",[conv])
    await noAccess(A,"select public.edit_chat_message($1,'SHOULD_NOT_EDIT')",[first.id])
    await noAccess(A,"select public.toggle_chat_reaction($1,'👍')",[first.id])

    // Only current participants receive generic server invalidations; client publish is denied
    // even when a permissive synthetic policy exists. This tests SQL policies, not actual sockets.
    const signals=await admin("select payload,topic,private from realtime.messages where topic like '%-user-v2:%'")
    assert.ok(signals.some(r=>r.topic===`chat-user-v2:${A}`))
    assert.ok(signals.some(r=>r.topic===`chat-user-v2:${B}`))
    assert.ok(signals.every(r=>r.private && JSON.stringify(r.payload)==='{}'))
    await as(CAROL)
    await db.query("select set_config('realtime.topic',$1,false)",[`chat-user-v2:${A}`])
    assert.equal((await db.query('select * from realtime.messages where topic=$1',[`chat-user-v2:${A}`])).rows.length,0)
    await as(A)
    await db.query("select set_config('realtime.topic',$1,false)",[`chat-user-v2:${A}`])
    assert.ok((await db.query('select * from realtime.messages where topic=$1',[`chat-user-v2:${A}`])).rows.length>0)
    await assert.rejects(db.query("insert into realtime.messages(payload,event,topic,private) values('{}','changed',$1,true)",[`chat-user-v2:${A}`]),/row-level security|permission denied/)
    await as(null,'anon')
    assert.equal((await db.query('select * from realtime.messages where topic=$1',[`chat-user-v2:${A}`])).rows.length,0)

    await user(B,'select public.unblock_user($1) as result',[A])
    assert.equal((await dmSummary(A)).can_send_message,true)
    assert.equal((await dmSummary(B)).can_send_message,true)
    const group=await user(A,"select public.create_team('Synthetic','test','indigo') as result")
    const groupInvite=await user(A,"select public.invite_user_to_team($1,$2,'member') as result",[group.id,CAROL])
    await user(CAROL,"select public.respond_social_invitation($1,'accept',null) as result",[groupInvite.id])
    const channel=(await user(A,'select public.open_or_create_team_conversation($1) as result',[group.id])).id
    const teamMessage=await user(A,"select public.send_chat_message($1,'@privacy.carol SYNTHETIC_TEAM') as result",[channel])
    const teamNotice=(await user(CAROL,'select public.list_notifications() as result')).find(n=>n.payload.message_id===teamMessage.id)
    assert.ok(teamNotice.payload.preview.includes('SYNTHETIC_TEAM'))
    await user(CAROL,'select public.leave_community_group($1) as result',[group.id])
    assert.deepEqual((await user(CAROL,'select public.list_notifications() as result')).find(n=>n.id===teamNotice.id).payload,{unavailable:true})
    await noAccess(CAROL,'select public.list_chat_messages($1)',[channel])
    await admin("delete from realtime.messages where topic like '%-user-v2:%'")
    await user(A,"select public.send_chat_message($1,'SYNTHETIC_AFTER_LEAVE') as result",[channel])
    assert.equal((await admin('select * from realtime.messages where topic=$1',[`chat-user-v2:${CAROL}`])).length,0)

    // Presence: only server-authoritative eligible principals and boolean caller-scoped results.
    await user(A,'select public.heartbeat_my_online_presence($1) as result',[LEASE_A])
    await user(B,'select public.heartbeat_my_online_presence($1) as result',[LEASE_B])
    await user(CAROL,'select public.heartbeat_my_online_presence($1) as result',[LEASE_C])
    assert.deepEqual(await user(CAROL,'select public.visible_online_user_ids($1::uuid[]) as result',[[A,B]]),[])
    assert.deepEqual(await user(B,'select public.visible_online_user_ids($1::uuid[]) as result',[[A]]),[A])
    await noAccess(CAROL,'select * from private.online_presence_leases')
    await user(A,"select public.update_social_visibility('everyone','everyone',false,false) as result")
    assert.deepEqual(await user(B,'select public.visible_online_user_ids($1::uuid[]) as result',[[A]]),[])
    assert.equal(await user(A,'select public.heartbeat_my_online_presence($1) as result',[LEASE_A]),false)
    await user(A,"select public.update_social_visibility('everyone','everyone',false,true) as result")
    assert.equal(await user(A,'select public.heartbeat_my_online_presence($1) as result',[LEASE_A]),true)
    await user(A,'select public.heartbeat_my_online_presence($1) as result',[LEASE_B])
    await user(A,'select public.drop_my_online_presence($1) as result',[LEASE_A])
    assert.deepEqual(await user(B,'select public.visible_online_user_ids($1::uuid[]) as result',[[A]]),[A])
    // Another user's same lease ID cannot remove A's presence.
    await user(B,'select public.drop_my_online_presence($1) as result',[LEASE_B])
    assert.deepEqual(await user(B,'select public.visible_online_user_ids($1::uuid[]) as result',[[A]]),[A])
    await admin("update private.online_presence_leases set expires_at=now()-interval '1 second' where user_id=$1",[A])
    assert.deepEqual(await user(B,'select public.visible_online_user_ids($1::uuid[]) as result',[[A]]),[])
    await user(A,'select public.heartbeat_my_online_presence($1) as result',[LEASE_A])
    await user(B,'select public.block_user($1) as result',[A])
    assert.deepEqual(await user(B,'select public.visible_online_user_ids($1::uuid[]) as result',[[A]]),[])
    await user(B,'select public.unblock_user($1) as result',[A])
    // Focus labels are projected only for legitimate viewers; no raw helper grants.
    const room=await user(A,"select public.create_focus_room('Test',25,5,'link_only') as result")
    await user(B,'select public.join_focus_room_by_code($1) as result',[room.invite_code])
    await user(A,"select public.update_focus_room_label($1,'SYNTHETIC_HIDDEN_FOCUS') as result",[room.id])
    const snap=await user(B,'select public.get_focus_room($1) as result',[room.id])
    assert.equal(snap.members.find(m=>m.user_id===A).focus_label,'')
    assert.equal((await query(B,'select focus_label from public.focus_room_members where room_id=$1 and user_id=$2',[room.id,A])).length,0)
    assert.ok(snap.online_user_ids.includes(A))
    await noAccess(CAROL,'select public.get_focus_room($1)',[room.id])
    await user(B,'select public.leave_focus_room($1) as result',[room.id])
    await admin("delete from realtime.messages where topic like '%-user-v2:%'")
    await user(A,"select public.update_focus_room_label($1,'AFTER_LEAVE') as result",[room.id])
    assert.equal((await admin('select * from realtime.messages where topic=$1',[`focus-user-v2:${B}`])).length,0)

    // Additional role/MFA gate; the account with a verified factor requires aal2.
    await admin("insert into auth.mfa_factors(user_id,status) values($1,'verified')",[A])
    await as(A,'authenticated','aal1')
    await assert.rejects(db.query('select public.visible_online_user_ids($1::uuid[])',[[B]]),/AUTH_REQUIRED/)
    await as(A,'authenticated','aal2')
    await db.query('select public.visible_online_user_ids($1::uuid[])',[[B]])
  } finally { await db.close() }
})

const vm=require('node:vm')
const ts=require('typescript')
const vue=require('vue')
const pinia=require('pinia')
const crypto=require('node:crypto').webcrypto

function sourceModule(file,deps={},globals={}) {
  const exports={}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
  }).outputText,{
    exports,require:name=>deps[name]||require(name),console,setTimeout,clearTimeout,setInterval,clearInterval,crypto,...globals,
  })
  return exports
}
function fakeTransport(rpc){
  const channels=[]
  const supabase={
    rpc,
    channel(topic,config){
      const handlers=[], sent=[]
      const ch={topic,config,handlers,sent,
        on(type,filter,cb){handlers.push({type,filter,cb});return this},
        subscribe(cb){this.status=cb;return this},
        send(event){sent.push(event);return Promise.resolve('ok')},
      };channels.push(ch);return ch
    },
    removeChannel:async()=>true,
  }
  return {supabase,channels}
}
async function delay(ms=230){await new Promise(r=>setTimeout(r,ms))}
function storeDeps(auth,supabase){
  return {vue,pinia,'@/features/mobile/chatOutboxPersistence':{nativeChatOutboxPersistence:null},'./auth':{useAuthStore:()=>auth},'@/lib/supabase':{supabase},'@/lib/accountProfile':sourceModule('src/lib/accountProfile.ts'),'@/lib/chatQuality':sourceModule('src/lib/chatQuality.ts')}
}

test('chat and social stores consume only authorized RPC state, reject stale account callbacks and purge denied history', async()=>{
  const auth=vue.reactive({user:{id:'A'}})
  let revoked=false, resolvePending
  const calls=[]
  const rpc=async(name,args)=>{
    calls.push({uid:auth.user?.id,name,args})
    if(name==='list_chat_conversations')return {data:auth.user.id==='A'&&!revoked?[{id:'TEAM',kind:'team'},{id:'OTHER',kind:'dm'}]:[{id:'OTHER',kind:'dm'}]}
    if(name==='list_chat_history_page'){
      if(args.p_conversation_id==='TEAM')return revoked?{error:{code:'42501',message:'NOT_AUTHORIZED'}}:{data:[{id:'VERIFIED',conversation_id:'TEAM',body:'SYNTHETIC_VERIFIED'}]}
      return {data:[]}
    }
    if(name==='mark_chat_conversation_seen')return{data:{unread_count:0}}
    if(name==='send_chat_message_reliable')return new Promise(resolve=>resolvePending=resolve)
    if(name==='list_my_invitations')return{data:{incoming:[],outgoing:[]}}
    if(name==='list_notifications')return{data:[]}
    return{data:[]}
  }
  const {supabase,channels}=fakeTransport(rpc)
  pinia.setActivePinia(pinia.createPinia())
  const deps=storeDeps(auth,supabase)
  const chat=sourceModule('src/stores/chat.ts',deps).useChatStore()
  const social=sourceModule('src/stores/social.ts',{...deps,'./workspaces':{useWorkspacesStore:()=>({})}}).useSocialStore()
  try {
    await chat.loadConversations()
    await chat.selectConversation('TEAM')
    assert.equal(chat.messages[0].body,'SYNTHETIC_VERIFIED')
    assert.equal(calls.some(c=>c.name==='mark_chat_conversation_seen'),false)
    const ch=channels.find(c=>c.topic==='chat-user-v2:A')
    assert.equal(ch.config.config.private,true)
    const event=ch.handlers.find(h=>h.type==='broadcast').cb
    event({payload:{kind:'message_sent',message:{id:'FORGED',body:'SYNTHETIC_FORGED'}}})
    assert.deepEqual(Array.from(chat.messages,m=>m.id),['VERIFIED'])
    await social.load(true)
    const socialCh=channels.find(c=>c.topic==='social-user-v2:A')
    assert.equal(socialCh.config.config.private,true)
    socialCh.handlers[0].cb({payload:{notification:{id:'FORGED'}}})
    assert.equal(social.notifications.length,0)

    chat.setViewActive(true)
    revoked=true
    await chat.loadMessages('TEAM','',{silent:true})
    assert.equal(chat.selectedConversationId,null)
    assert.equal(chat.messages.length,0)
    await chat.selectConversation('OTHER')
    await chat.selectConversation('TEAM')
    assert.equal(chat.messages.length,0)
    assert.equal(chat.selectedConversationId,null)

    revoked=false
    await chat.selectConversation('TEAM')
    const pending=chat.sendMessage({conversationId:'TEAM',body:'SYNTHETIC_A_QUEUED'})
    auth.user={id:'B'}
    await vue.nextTick()
    await chat.loadConversations()
    await chat.selectConversation('OTHER')
    const b=channels.find(c=>c.topic==='chat-user-v2:B')
    const count=calls.length
    resolvePending({data:{id:'OLD_A',conversation_id:'TEAM',body:'SYNTHETIC_A_QUEUED',sender_id:'A'}})
    const old=await pending
    assert.equal(old.success,false)
    assert.equal(old.code,'SESSION_CHANGED')
    assert.equal(chat.messages.length,0)
    assert.equal(b.sent.length,0)
    assert.ok(channels.every(c=>c.sent.length===0))
    event({payload:{message:{body:'OLD_SOCKET'}}})
    await delay()
    assert.equal(calls.length,count)
    assert.equal(chat.messages.length,0)
  } finally {chat.reset();social.reset()}
})

test('online presence and focus store never publish user identity; response is scoped and revoked room is discarded',async()=>{
  const auth=vue.reactive({user:{id:'A'}})
  let hidden=false, visibilityListener, denyRoom=false, oldRefresh
  const document={get visibilityState(){return hidden?'hidden':'visible'},addEventListener(_,cb){visibilityListener=cb},removeEventListener(){}}
  const rpc=async(name,args)=>{
    if(name==='heartbeat_my_online_presence'||name==='drop_my_online_presence')return{data:true}
    if(name==='visible_online_user_ids'){
      if(args.p_user_ids.includes('SLOW'))return new Promise(resolve=>oldRefresh=resolve)
      return{data:['VISIBLE','FORGED_UNREQUESTED']}
    }
    if(name==='get_focus_room')return denyRoom?{error:{code:'42501',message:'ROOM_ACCESS_DENIED'}}:{data:{id:args.p_room_id,status:'idle',members:[{user_id:'VISIBLE'}],online_user_ids:['VISIBLE','FORGED_UNREQUESTED']}}
    return{data:[]}
  }
  const {supabase,channels}=fakeTransport(rpc)
  pinia.setActivePinia(pinia.createPinia())
  const deps=storeDeps(auth,supabase)
  const presence=sourceModule('src/stores/presence.ts',deps,{document}).usePresenceStore()
  const focus=sourceModule('src/stores/focusRooms.ts',deps,{document}).useFocusRoomsStore()
  try{
    presence.start('A')
    presence.setTargets('profile',['VISIBLE'])
    await delay()
    assert.equal(presence.isOnline('VISIBLE'),true)
    assert.equal(presence.isOnline('FORGED_UNREQUESTED'),false)
    assert.equal(channels.length,0)
    hidden=true;visibilityListener()
    assert.equal(presence.onlineUserIds.size,0)
    assert.equal(presence.connected,false)
    hidden=false;visibilityListener()
    presence.setTargets('profile',['SLOW'])
    await delay()
    assert.equal(typeof oldRefresh,'function')
    auth.user={id:'B'}
    presence.start('B')
    oldRefresh({data:['SLOW']})
    await delay()
    assert.equal(presence.isOnline('SLOW'),false)
    await focus.openRoom('ROOM')
    const ch=channels.find(c=>c.topic==='focus-user-v2:B')
    assert.equal(ch.config.config.private,true)
    await focus.refreshActiveRoom()
    assert.deepEqual(focus.onlineUserIds,['VISIBLE'])
    assert.equal(ch.sent.length,0)
    denyRoom=true
    await focus.refreshActiveRoom()
    assert.equal(focus.activeRoom,null)
    assert.equal(focus.onlineUserIds.length,0)
  } finally {presence.stop();focus.resetAll()}
})

test('ordinary group notifications respect membership, mute, mention deduplication and revoked history while unread stays independent', async () => {
  const {db, owner:A, guest:B, as, rpc}=await createFullFixture()
  const D='40000000-0000-4000-8000-000000000004'
  const user=async(uid,sql,args=[])=>{await as(uid);return rpc(sql,args)}
  const admin=async(sql,args=[])=>{await db.exec('reset role');return (await db.query(sql,args)).rows}
  const notices=async(uid,id)=>(await user(uid,'select public.list_notifications() as result')).filter(n=>n.payload.message_id===id)
  try {
    await admin("insert into auth.users(id,email,email_confirmed_at) values($1,'third@test.invalid',now()),($2,'fourth@test.invalid',now())",[CAROL,D])
    for(const [uid,name] of [[A,'group.alice'],[B,'group.bob'],[CAROL,'group.carol'],[D,'group.unrelated']])
      await user(uid,'select public.claim_or_update_username($1) as result',[name])
    const group=await user(A,"select public.create_team('Synthetic Study','fixture','indigo') as result")
    for (const recipient of [B,CAROL]) {
      const invite=await user(A,"select public.invite_user_to_team($1,$2,'member') as result",[group.id,recipient])
      await user(recipient,"select public.respond_social_invitation($1,'accept',null) as result",[invite.id])
    }
    const conv=(await user(A,'select public.open_or_create_team_conversation($1) as result',[group.id])).id
    const dm=(await user(B,'select public.open_or_create_dm_conversation($1) as result',[D])).id
    await user(B,'select public.list_chat_messages($1) as result',[dm])
    await user(CAROL,'select public.update_chat_conversation_state($1,true) as result',[conv])
    const sent=await user(A,"select public.send_chat_message($1,'SYNTHETIC_GROUP') as result",[conv])
    const inbox=await notices(B,sent.id)
    assert.equal(inbox.length,1)
    assert.equal(inbox[0].kind,'chat_message')
    assert.equal(inbox[0].actor_id,A)
    assert.equal(inbox[0].payload.actor_username,'group.alice')
    assert.equal(inbox[0].payload.team_id,group.id)
    assert.equal(inbox[0].payload.conversation_id,conv)
    assert.equal(inbox[0].payload.conversation_title,'Synthetic Study')
    assert.equal(inbox[0].payload.preview,'SYNTHETIC_GROUP')
    assert.equal(inbox[0].read_at,null)
    assert.equal((await notices(A,sent.id)).length,0)
    assert.equal((await notices(CAROL,sent.id)).length,0)
    assert.equal((await notices(D,sent.id)).length,0)
    assert.equal((await user(CAROL,'select public.list_chat_conversations() as result')).find(c=>c.id===conv).unread_count,1)
    assert.deepEqual((await admin('select payload from public.notifications where id=$1',[inbox[0].id]))[0].payload,{conversation_id:conv,message_id:sent.id})
    await user(B,'select public.list_chat_messages($1) as result',[conv])
    assert.equal((await notices(B,sent.id))[0].read_at,null,'fetch alone does not mark read')
    await user(B,'select public.mark_chat_conversation_seen($1,$2) as result',[conv,sent.id])
    assert.ok((await notices(B,sent.id))[0].read_at)
    await user(A,"select public.edit_chat_message($1,'SYNTHETIC_EDITED') as result",[sent.id])
    assert.equal((await notices(B,sent.id))[0].payload.preview,'SYNTHETIC_EDITED')
    const mention=await user(A,"select public.send_chat_message($1,'@group.bob @group.bob @group.carol SYNTHETIC_MENTION') as result",[conv])
    assert.equal((await notices(B,mention.id)).length,1)
    assert.equal((await notices(B,mention.id))[0].kind,'chat_mention')
    assert.equal((await notices(CAROL,mention.id)).length,0,'mute also preserves existing mention behavior')
    await user(CAROL,'select public.update_chat_conversation_state($1,false) as result',[conv])
    const unmuted=await user(A,"select public.send_chat_message($1,'SYNTHETIC_UNMUTED') as result",[conv])
    assert.equal((await notices(CAROL,unmuted.id)).length,1)
    await user(A,'select public.delete_chat_message($1) as result',[sent.id])
    assert.deepEqual((await user(B,'select public.list_notifications() as result')).find(n=>n.id===inbox[0].id).payload,{unavailable:true})
    await user(B,'select public.leave_community_group($1) as result',[group.id])
    assert.equal((await notices(B,unmuted.id)).length,0)
    const after=await user(A,"select public.send_chat_message($1,'SYNTHETIC_AFTER_LEAVE') as result",[conv])
    assert.equal((await admin("select count(*)::int count from public.notifications where user_id=$1 and payload->>'message_id'=$2",[B,after.id]))[0].count,0)
    const direct=await user(D,"select public.send_chat_message($1,'SYNTHETIC_DIRECT') as result",[dm])
    assert.equal((await notices(B,direct.id)).length,1)
    assert.equal((await notices(B,direct.id))[0].payload.conversation_kind,'dm')
  } finally {await db.close()}
})

test('DM composer availability follows authorized summaries and invalidation; blocked sends never reach RPC',async()=>{
  const auth=vue.reactive({user:{id:'A'}})
  let available=true, own=false, sends=0, rejectNext=false
  const rpc=async(name,args)=>{
    if(name==='list_chat_conversations')return{data:[{id:'DM',kind:'dm',is_peer_blocked:own,can_send_message:available},{id:'GROUP',kind:'team',can_send_message:true}]}
    if(name==='list_chat_history_page')return{data:[]}
    if(name==='send_chat_message_reliable'){
      sends++
      if(rejectNext){available=false;return{error:{code:'42501',message:'USER_BLOCKED'}}}
      return{data:{id:'synthetic-message',conversation_id:args.p_conversation_id,body:args.p_body}}
    }
    return{data:[]}
  }
  const {supabase,channels}=fakeTransport(rpc)
  pinia.setActivePinia(pinia.createPinia())
  const chat=sourceModule('src/stores/chat.ts',storeDeps(auth,supabase)).useChatStore()
  try {
    await chat.loadConversations()
    await chat.selectConversation('DM')
    assert.equal(chat.selectedConversation.can_send_message,true)
    const event=channels.find(c=>c.topic==='chat-user-v2:A').handlers[0].cb
    available=false;own=true;event({payload:{}});await delay()
    assert.equal(chat.selectedConversation.is_peer_blocked,true)
    assert.equal(chat.selectedConversation.can_send_message,false)
    assert.equal((await chat.sendMessage({conversationId:'DM',body:'synthetic draft'})).success,false)
    assert.equal(sends,0)
    assert.equal((await chat.sendMessage({conversationId:'GROUP',body:'synthetic group'})).success,true)
    assert.equal(sends,1)
    available=true;own=false;event({payload:{}});await delay()
    assert.equal(chat.selectedConversation.can_send_message,true)
    rejectNext=true
    assert.equal((await chat.sendMessage({conversationId:'DM',body:'synthetic race'})).success,false)
    assert.equal(chat.selectedConversation.can_send_message,false)
    assert.equal(chat.selectedConversation.is_peer_blocked,false)
    assert.equal(sends,2)
    assert.equal((await chat.sendMessage({conversationId:'DM',body:'synthetic retry'})).success,false)
    assert.equal(sends,2)
    rejectNext=false;available=true
    event({payload:{}});await delay()
    assert.equal((await chat.sendMessage({conversationId:'DM',body:'synthetic restored'})).success,true)
    assert.equal(sends,3)
  }finally{chat.reset()}
})

test('reliable send and history cursor preserve exact order, replay once, and retain authorization', async()=>{
  const {db, owner:A, guest:B, as, rpc}=await createFullFixture()
  const user=async(uid,sql,args=[])=>{await as(uid);return rpc(sql,args)}
  const admin=async(sql,args=[])=>{await db.exec('reset role');return (await db.query(sql,args)).rows}
  try {
    for(const [uid,name] of [[A,'alice.history'],[B,'bob.history']])
      await user(uid,'select public.claim_or_update_username($1) as result',[name])
    await admin("insert into auth.users(id,email,email_confirmed_at) values($1,'history3@test.invalid',now())",[CAROL])
    const conv=(await user(A,'select public.open_or_create_dm_conversation($1) as result',[B])).id
    const send="select public.send_chat_message_reliable($1,$2,$3) as result"
    const a=await user(A,send,[conv,LEASE_A,'reliable first'])
    const b=await user(A,send,[conv,LEASE_A,'reliable first'])
    assert.equal(a.id,b.id)
    // The retry ledger is default-deny at both the RLS and privilege layers.
    // Its owner-matched SECURITY DEFINER RPC must still replay successfully.
    const ledger=(await admin(`select c.relrowsecurity as rls,c.relforcerowsecurity as forced,
      c.relowner=(select proowner from pg_proc where oid='public.send_chat_message_reliable(uuid,uuid,text,uuid,text,uuid,text,text)'::regprocedure) as same_owner,
      not has_table_privilege('anon',c.oid,'select') and not has_table_privilege('authenticated',c.oid,'select') as private_read,
      not has_table_privilege('anon',c.oid,'insert') and not has_table_privilege('authenticated',c.oid,'insert') as private_write,
      not exists(select 1 from pg_policy p where p.polrelid=c.oid) as default_deny
      from pg_class c where c.oid='private.chat_send_keys'::regclass`))[0]
    assert.deepEqual(ledger,{rls:true,forced:false,same_owner:true,private_read:true,private_write:true,default_deny:true})
    assert.equal((await admin('select count(*)::int n from private.chat_send_keys'))[0].n,1)
    await as(A);await assert.rejects(db.query('select * from private.chat_send_keys'),/permission denied/)
    await as(null,'anon');await assert.rejects(db.query('select * from private.chat_send_keys'),/permission denied/)
    assert.equal((await admin("select count(*)::int n from public.chat_messages where conversation_id=$1",[conv]))[0].n,1)
    assert.equal((await admin("select count(*)::int n from public.notifications where payload->>'message_id'=$1",[a.id]))[0].n,1)
    await as(A); await assert.rejects(db.query(send,[conv,LEASE_A,'different']),/CLIENT_KEY_CONFLICT/)
    await as(CAROL);await assert.rejects(db.query(send,[conv,LEASE_A,'reliable first']),/NOT_AUTHORIZED/)
    await admin("insert into public.chat_messages(conversation_id,sender_id,body,created_at) select $1,$2,'history marker '||i,'2025-01-01'::timestamptz from generate_series(1,209) as i",[conv,A])
    const all=[]
    let before
    while(true){
      const rows=await user(B,'select public.list_chat_history_page($1,80,$2,$3,$4,$5) as result',[conv,'',before?.created_at??null,before?1:null,before?.id??null])
      all.unshift(...rows)
      if(rows.length<80)break
      before=rows[0]
    }
    assert.equal(all.length,210)
    assert.equal(new Set(all.map(m=>m.id)).size,210)
    assert.deepEqual(all.slice(0,209).map(m=>m.id),all.slice(0,209).map(m=>m.id).sort())
    const search=await user(B,"select public.list_chat_history_page($1,80,'history marker') as result",[conv])
    assert.equal(search.length,80)
    await as(CAROL);await assert.rejects(db.query('select public.list_chat_history_page($1)',[conv]),/NOT_AUTHORIZED/)
    await user(B,'select public.clear_chat_conversation($1) as result',[conv])
    assert.deepEqual(await user(B,'select public.list_chat_history_page($1) as result',[conv]),[])
    await user(A,'select public.delete_chat_message($1) as result',[a.id])
    await as(A);await assert.rejects(db.query(send,[conv,LEASE_A,'reliable first']),/MESSAGE_NOT_FOUND/)
  } finally {await db.close()}
})

test('chat outbox keeps id on uncertain failure, paginates older history, purges on account change', async()=>{
  const auth=vue.reactive({user:{id:'A'}})
  const keys=[]
  let fail=true
  const network={onLine:true}
  const sample=Array.from({length:210},(_,i)=>({id:String(i).padStart(5,'0'),conversation_id:'DM',body:'message',created_at:'2025-01-01T00:00:00Z'}))
  const rpc=async(name,args)=>{
    if(name==='list_chat_conversations')return{data:[{id:'DM',kind:'dm',can_send_message:true}]}
    if(name==='list_chat_history_page'){
      const found=args.p_before_id?sample.filter(m=>m.id<args.p_before_id):sample
      return{data:found.slice(-80)}
    }
    if(name==='send_chat_message_reliable'){
      keys.push(args.p_client_key)
      if(fail)return{error:{message:'Network failure'}}
      return{data:{id:'new-message',conversation_id:'DM',body:args.p_body,created_at:'2025-02-01T00:00:00Z'}}
    }
    return{data:[]}
  }
  const {supabase}=fakeTransport(rpc)
  pinia.setActivePinia(pinia.createPinia())
  const chat=sourceModule('src/stores/chat.ts',storeDeps(auth,supabase),{navigator:network}).useChatStore()
  try{
    await chat.loadConversations()
    await chat.selectConversation('DM')
    assert.equal(chat.messages.length,80)
    assert.equal(await chat.loadOlderMessages(),true)
    assert.equal(await chat.loadOlderMessages(),true)
    assert.equal(chat.messages.length,210)
    assert.equal(chat.hasOlderMessages,false)
    await chat.loadMessages('DM','',{silent:true})
    assert.equal(chat.messages.length,210)
    // Simulate >2 pages missed during a disconnect; refresh reconciles the
    // entire loaded authorized window rather than keeping a gap.
    sample.push(...Array.from({length:165},(_,i)=>({id:String(210+i).padStart(5,'0'),conversation_id:'DM',body:'catch-up',created_at:'2025-01-01T00:00:00Z'})))
    await chat.loadMessages('DM','',{silent:true})
    assert.equal(chat.messages.length,375)
    assert.equal(new Set(chat.messages.map(m=>m.id)).size,375)
    network.onLine=false
    const offline=await chat.sendMessage({conversationId:'DM',body:'offline cancel'})
    assert.equal(offline.code,'OFFLINE')
    assert.equal(chat.selectedOutbox[0].state,'queued')
    assert.equal(keys.length,0)
    chat.cancelQueued(chat.selectedOutbox[0].key)
    assert.equal(chat.selectedOutbox.length,0)
    network.onLine=true
    const sent=await chat.sendMessage({conversationId:'DM',body:'new text'})
    assert.equal(sent.queued,true)
    assert.equal(chat.selectedOutbox[0].state,'failed')
    fail=false
    await chat.retryQueued(chat.selectedOutbox[0].key)
    assert.equal(keys[0],keys[1])
    assert.equal(chat.selectedOutbox.length,0)
    assert.equal(chat.messages.filter(m=>m.id==='new-message').length,1)
    fail=true
    await chat.sendMessage({conversationId:'DM',body:'discard on account change'})
    auth.user={id:'B'}
    assert.equal(chat.selectedOutbox.length,0)
    assert.equal(chat.messages.length,0)
  }finally{chat.reset()}
})

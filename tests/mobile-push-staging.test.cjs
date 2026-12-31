const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')

const owner = '10000000-0000-0000-0000-000000000001'
const guest = '20000000-0000-0000-0000-000000000002'
const SESSION_A='11111111-1111-4111-8111-111111111111'
const SESSION_B='22222222-2222-4222-8222-222222222222'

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
    insert into auth.sessions(id,user_id) values('${SESSION_A}','${owner}'),('${SESSION_B}','${guest}');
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
      id ? JSON.stringify({ sub: id, aal, session_id:id===owner?SESSION_A:SESSION_B }) : '{}',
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


const ID='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const TWO='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const TOKEN='synthetic-provider-token-only-one'
const TOKEN2='synthetic-provider-token-only-two'

test('native push leases are private, scoped, fenced and revalidated; only generic notice ids leave the claim',async()=>{
 const {db,owner:A,guest:B,as,rpc}=await createFullFixture()
 const user=async(uid,sql,args=[])=>{await as(uid);return rpc(sql,args)}
 const service=async(sql,args=[])=>{await as(null,'service_role');return rpc(sql,args)}
 const admin=async(sql,args=[])=>{await db.exec('reset role');return (await db.query(sql,args)).rows}
 const register=(uid,id,token,generation,expected=uid)=>user(uid,'select register_mobile_push($1,$2,$3,$4,$5) as result',[id,'android',token,generation,expected])
 const revoke=(uid,id,generation,expected=uid)=>user(uid,'select revoke_mobile_push($1,$2,$3) as result',[id,generation,expected])
 const claim=()=>service('select claim_mobile_push(50) as result')
 const valid=c=>service('select authorize_mobile_push($1,$2) as result',[c.delivery_id,c.lease_id])
 const finish=(c,result)=>service('select finish_mobile_push($1,$2,$3) as result',[c.delivery_id,c.lease_id,result])
 try{
  for(const [uid,name] of [[A,'push.alice'],[B,'push.bob']])await user(uid,'select claim_or_update_username($1) as result',[name])
  const conv=(await user(A,'select open_or_create_dm_conversation($1) as result',[B])).id
  await as(B)
  await assert.rejects(db.query('select * from private.mobile_push_devices'),e=>e.code==='42501')
  await assert.rejects(db.query('select claim_mobile_push(50)'),e=>e.code==='42501')
  await assert.rejects(db.query('select finish_mobile_push($1,$2,$3)',[ID,TWO,'sent']),e=>e.code==='42501')
  await as(null,'anon');await assert.rejects(db.query('select register_mobile_push($1,$2,$3,$4,$5)',[ID,'android',TOKEN,1,B]),e=>e.code==='42501')
  // Real MFA predicate: a verified factor makes aal1 insufficient.
  await admin("insert into auth.mfa_factors(user_id,status) values($1,'verified')",[B])
  await as(B,'authenticated','aal1')
  await assert.rejects(db.query('select register_mobile_push($1,$2,$3,$4,$5)',[ID,'android',TOKEN,1,B]),e=>e.code==='42501')
  assert.equal(await register(B,ID,'short',1),false)
  assert.equal(await register(B,ID,TOKEN,1,A),false)
  assert.equal(await register(B,ID,TOKEN,1),true)
  assert.equal(await register(B,ID,TOKEN,1),true)
  assert.equal(await register(A,TWO,TOKEN,1),false)
  assert.equal(await revoke(A,ID,2),false)
  assert.equal(await register(A,ID,TOKEN2,1),false)
  // Revoke before initial registration, then stale network request fails.
  assert.equal(await revoke(A,TWO,2),true)
  assert.equal(await register(A,TWO,TOKEN2,1),false)
  const m=await user(A,"select send_chat_message($1,'SYNTHETIC_PRIVATE_TEXT') as result",[conv])
  const notice=(await user(B,'select list_notifications() as result')).find(n=>n.payload.message_id===m.id)
  assert.deepEqual(await service('select claim_mobile_push(50,$1,$2) as result',['ios',[ID]]),[])
  assert.deepEqual(await service('select claim_mobile_push(50,$1,$2) as result',['android',[TWO]]),[])
  const batch=await service('select claim_mobile_push(50,$1,$2) as result',['android',[ID]]);assert.equal(batch.length,1)
  const first=batch[0];assert.equal(first.token,TOKEN)
  assert.deepEqual(first.payload,{notification_id:notice.id})
  assert.equal(JSON.stringify(first).includes('SYNTHETIC_PRIVATE_TEXT'),false)
  assert.equal(await valid(first),true)
  assert.deepEqual(await claim(),[])
  assert.equal(await finish({...first,lease_id:TWO},'sent'),false)
  assert.equal(await finish(first,'retry'),true)
  assert.equal(await valid(first),false)
  assert.deepEqual(await claim(),[])
  await admin("update private.mobile_push_deliveries set next_attempt=clock_timestamp()-interval '1 second'")
  const retry=(await claim())[0]
  assert.equal(retry.delivery_id,first.delivery_id)
  assert.notEqual(retry.lease_id,first.lease_id)
  // Read and mute after claim are enforced at dispatch, not merely enqueue.
  await admin("insert into public.chat_participant_states(conversation_id,user_id,muted) values($1,$2,true) on conflict(conversation_id,user_id) do update set muted=true",[conv,B])
  assert.equal(await valid(retry),false)
  assert.equal(await finish(retry,'cancelled'),true)
  await admin("update public.chat_participant_states set muted=false where conversation_id=$1 and user_id=$2",[conv,B])
  await user(A,"select send_chat_message($1,'SYNTHETIC_ROTATION') as result",[conv])
  const pending=(await claim())[0]
  assert.ok(pending)
  assert.equal(await register(B,ID,TOKEN2,2),true)
  assert.equal(await valid(pending),false)
  assert.equal(await finish(pending,'sent'),false)
  await user(A,"select send_chat_message($1,'SYNTHETIC_SWITCH') as result",[conv])
  const switchPending=(await claim())[0]
  assert.equal(switchPending.token,TOKEN2)
  assert.equal(await register(A,ID,TOKEN2,3),true)
  assert.equal(await valid(switchPending),false)
  assert.equal(await register(B,ID,TOKEN,2),false)
  assert.equal(await revoke(B,ID,4),false)
  assert.equal(await revoke(A,ID,4),true)
  assert.equal(await register(A,ID,TOKEN2,3),false)
  assert.equal(await register(A,ID,TOKEN2,4),false)
  assert.equal(await register(A,ID,TOKEN2,5),true)
  await user(B,"select send_chat_message($1,'SYNTHETIC_BLOCK') as result",[conv])
  const blocked=(await claim())[0]
  assert.ok(blocked)
  await user(A,'select block_user($1) as result',[B])
  assert.equal(await valid(blocked),false)
  await admin("insert into public.notifications(user_id,kind,payload) values($1,'system',jsonb_build_object('private','SYNTHETIC'))",[A])
  assert.deepEqual(await claim(),[])
  assert.equal(await finish(blocked,'cancelled'),true)
  await user(A,'select unblock_user($1) as result',[B])
  const group=await user(A,"select create_team('Synthetic Group','fixture','indigo') as result")
  const invite=await user(A,"select invite_user_to_team($1,$2,'member') as result",[group.id,B])
  await user(B,"select respond_social_invitation($1,'accept',null) as result",[invite.id])
  const groupConv=(await user(A,'select open_or_create_team_conversation($1) as result',[group.id])).id
  assert.equal(await register(B,TWO,TOKEN,3),true)
  await user(A,"select send_chat_message($1,'SYNTHETIC_GROUP') as result",[groupConv])
  const groupClaim=(await claim())[0];assert.ok(groupClaim)
  // Removing current membership invalidates a claim, even if notice persists.
  await user(B,'select leave_community_group($1) as result',[group.id])
  assert.equal(await valid(groupClaim),false)
  assert.equal(await finish(groupClaim,'cancelled'),true)
  assert.deepEqual(await claim(),[])
  // A read event after claim and before transport suppresses delivery.
  await user(A,"select send_chat_message($1,'SYNTHETIC_READ') as result",[conv])
  const readClaim=(await claim())[0];assert.ok(readClaim)
  await admin('update public.notifications set read_at=clock_timestamp() where id=$1',[readClaim.payload.notification_id])
  assert.equal(await valid(readClaim),false)
  assert.equal(await finish(readClaim,'cancelled'),true)
  // Invalid provider result clears only the current registration generation.
  await user(A,"select send_chat_message($1,'SYNTHETIC_INVALID') as result",[conv])
  const invalidClaim=(await claim())[0];assert.ok(invalidClaim)
  assert.equal(await finish(invalidClaim,'invalid'),true)
  assert.equal((await admin('select token from private.mobile_push_devices where installation_id=$1',[TWO]))[0].token,null)
  assert.equal(await register(B,TWO,TOKEN,3),false)
  assert.equal(await register(B,TWO,TOKEN,4),true)
  await user(A,"select send_chat_message($1,'SYNTHETIC_SESSION') as result",[conv])
  const sessionClaim=(await claim())[0];assert.ok(sessionClaim)
  await admin('delete from auth.sessions where id=$1',[SESSION_B])
  assert.equal(await valid(sessionClaim),false)
  assert.equal(await register(B,TWO,TOKEN,5),false)
  await service('select cleanup_mobile_push() as result')
  assert.equal((await admin('select token from private.mobile_push_devices where installation_id=$1',[TWO]))[0].token,null)
 }finally{await db.close()}
})

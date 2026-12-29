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
const DAVE='40000000-0000-4000-8000-000000000004'
test('chat reports are bounded, private, group-scoped and preserve normal group/DM permissions', async()=>{
 const {db,owner:A,guest:B,as,rpc}=await createFullFixture()
 const user=async(uid,sql,args=[])=>{await as(uid);return rpc(sql,args)}
 const rejected=async(uid,sql,args=[])=>{await as(uid);await assert.rejects(db.query(sql,args))}
 try{
  await db.exec('reset role')
  for(const id of [CAROL,DAVE])await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())",[id,id+'@test.invalid'])
  const group=await user(A,"select create_team('Reports group','','indigo') as result")
  await db.exec('reset role')
  await db.query("insert into team_members(team_id,user_id,role) values($1,$2,'member'),($1,$3,'admin')",[group.id,B,CAROL])
  const conv=(await user(A,'select open_or_create_team_conversation($1) as result',[group.id])).id
  const msg=await user(B,"select send_chat_message($1,'SYNTHETIC_REPORT') as result",[conv])
  const r=await user(A,"select submit_chat_report($1,$2,'message','spam','fixture note') as result",[conv,msg.id])
  assert.equal(r.group_review,true)
  assert.equal((await user(A,"select submit_chat_report($1,$2,'message','spam','second note') as result",[conv,msg.id])).duplicate,true)
  const rows=await user(CAROL,'select list_chat_reports($1,true) as result',[conv])
  assert.equal(rows.length,1);assert.equal(rows[0].subject_user_id,B);assert.equal(rows[0].note,'fixture note');assert.ok(!('reporter_id' in rows[0]));assert.ok(!('body' in rows[0]))
  await rejected(B,'select list_chat_reports($1,true)',[conv])
  await rejected(DAVE,'select list_chat_reports($1,false)',[conv])
  await rejected(B,"select submit_chat_report($1,$2,'message','spam','')",[conv,msg.id])
  await rejected(A,"select submit_chat_report($1,$2,'message','invalid','')",[conv,msg.id])
  await rejected(A,"select submit_chat_report($1,$2,'person','other',repeat('x',281))",[conv,msg.id])
  await as(B);assert.equal((await rpc('select list_chat_reports($1,false) as result',[conv])).length,0)
  await rejected(B,"select review_chat_report($1,'dismissed')",[r.id])
  const adminMsg=await user(CAROL,"select send_chat_message($1,'SYNTHETIC_ADMIN') as result",[conv])
  const againstAdmin=await user(B,"select submit_chat_report($1,$2,'person','spam','') as result",[conv,adminMsg.id])
  assert.equal((await user(CAROL,'select list_chat_reports($1,true) as result',[conv])).some(row=>row.id===againstAdmin.id),false)
  await rejected(CAROL,"select review_chat_report($1,'dismissed')",[againstAdmin.id])
  assert.equal(await user(CAROL,"select review_chat_report($1,'reviewed') as result",[r.id]),true)
  assert.equal((await user(A,'select list_chat_reports($1,false) as result',[conv]))[0].status,'reviewed')
  await db.exec('reset role');await db.query("delete from team_members where team_id=$1 and user_id=$2",[group.id,CAROL])
  await rejected(CAROL,'select list_chat_reports($1,true)',[conv])
  await rejected(DAVE,"select submit_chat_report($1,$2,'person','spam','')",[conv,msg.id])
  await as(A);await assert.rejects(db.query('select * from private.chat_reports'))
  const dm=(await user(A,'select open_or_create_dm_conversation($1) as result',[B])).id
  const dr=await user(A,"select submit_chat_report($1,null,'person','harassment','') as result",[dm])
  assert.equal(dr.group_review,false)
  await rejected(A,'select list_chat_reports($1,true)',[dm])
  await rejected(A,"select review_chat_report($1,'reviewed')",[dr.id])
  await as(null,'anon');await assert.rejects(db.query('select list_chat_reports($1,false)',[dm]))
  const still=await user(A,"select send_chat_message($1,'SYNTHETIC_NORMAL') as result",[dm]);assert.ok(still.id)
 }finally{await db.close()}
})

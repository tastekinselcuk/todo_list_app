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
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb, unique(bucket_id,name));
    grant usage on schema storage to authenticated;
    grant select,insert,delete on storage.objects to authenticated;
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


test('attachment reservation is bounded, finalized once, scoped to current chat and cleared after deletion; typing is opt-in ephemeral',async()=>{
 const {db,owner:A,guest:B,as,rpc}=await createFullFixture()
 try{
 const user=async(uid,sql,args=[])=>{await as(uid);return rpc(sql,args)}
 const conv=await user(A,'select open_or_create_dm_conversation($1) as result',[B])
 const id=conv.id
 await assert.rejects(user(A,'select reserve_chat_attachment($1,$2,$3,$4) as result',[id,'bad.svg','image/svg+xml',10]),/INVALID_ATTACHMENT/)
 const attachment=await user(A,'select reserve_chat_attachment($1,$2,$3,$4) as result',[id,'photo.png','image/png',10])
 await as(A)
 await assert.rejects(db.query("insert into storage.objects(bucket_id,name,metadata) values('chat-attachments',$1,$2)",[attachment,JSON.stringify({size:11,mimetype:'image/png'})]),/row-level security/)
 await db.query("insert into storage.objects(bucket_id,name,metadata) values('chat-attachments',$1,$2)",[attachment,JSON.stringify({size:10,mimetype:'image/png'})])
 assert.equal(await user(B,'select chat_attachment_storage_access($1,$2) as result',[attachment,'read']),false)
 const msg=await user(A,'select finalize_chat_attachment($1) as result',[attachment])
 const again=await user(A,'select finalize_chat_attachment($1) as result',[attachment])
 assert.equal(msg.id,again.id)
 const files=await user(B,'select list_chat_attachments($1) as result',[id])
 assert.equal(files.length,1);assert.equal(files[0].message_id,msg.id)
 assert.equal(await user(B,'select chat_attachment_storage_access($1,$2) as result',[attachment,'read']),true)
 assert.equal(await user(B,'select chat_attachment_storage_access($1,$2) as result',[attachment,'delete']),false)
 await user(A,'select set_chat_typing($1,true) as result',[id])
 assert.equal(await user(B,'select count_chat_typing($1) as result',[id]),1)
 await user(A,'select set_chat_typing($1,false) as result',[id])
 assert.equal(await user(B,'select count_chat_typing($1) as result',[id]),0)
 await user(A,'select delete_chat_message($1) as result',[msg.id])
 assert.equal((await user(B,'select list_chat_attachments($1) as result',[id])).length,0)
 assert.equal(await user(B,'select chat_attachment_storage_access($1,$2) as result',[attachment,'read']),false)
 assert.equal(await user(A,'select chat_attachment_storage_access($1,$2) as result',[attachment,'delete']),true)
 await as(A);await db.query("delete from storage.objects where bucket_id='chat-attachments' and name=$1",[attachment])
 assert.equal(await user(A,'select release_chat_attachment($1) as result',[attachment]),true)
 }finally{await db.close()}
})

test('attachment components compile and expose opt-in typing, secure downloads and explicit send/retry',()=>{
 const {parse,compileScript,compileTemplate}=require('@vue/compiler-sfc')
 for(const file of ['ChatAttachmentComposer','ChatAttachmentItem','ChatSharedContent','ChatTypingIndicator','ChatContactInfoPanel']){
   const filename='src/components/ui/'+file+'.vue'
   const {descriptor,errors}=parse(fs.readFileSync(filename,'utf8'),{filename})
   assert.equal(errors.length,0)
   compileScript(descriptor,{id:file})
   assert.equal(compileTemplate({source:descriptor.template.content,filename,id:file}).errors.length,0)
 }
 assert.match(fs.readFileSync('src/components/ui/ChatTypingIndicator.vue','utf8'),/useChatTypingPreference\(\)/)
 assert.match(fs.readFileSync('src/lib/chatTypingPreference.ts','utf8'),/if\(!id\)return false/)
 assert.doesNotMatch(fs.readFileSync('src/components/ui/ChatTypingIndicator.vue','utf8'),/type="checkbox"/)
 assert.match(fs.readFileSync('src/components/ui/ChatContactInfoPanel.vue','utf8'),/watch\(\[\(\)=>props.conversation.id,\(\)=>props.conversation.peer_user_id\]/)
 assert.match(fs.readFileSync('src/components/ui/ChatAttachmentItem.vue','utf8'),/application\/octet-stream/)
})

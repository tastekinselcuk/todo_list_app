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

test('unified mutation RPCs, note write modes, digest, read, execute_actions and undo work end-to-end across modules', async () => {
  const f = await createFullFixture()
  const { db, wid, gwid, owner, guest, as, rpc } = f
  try {
    await as(owner)

    // 1. Detailed notes & categories via notes_mutate
    const catId = '30000000-0000-0000-0000-000000000001'
    const noteId = '30000000-0000-0000-0000-000000000002'
    const cat = await rpc("select notes_mutate($1,'category','create',$2,$3) as result", [
      wid,
      catId,
      JSON.stringify({ name: 'Yapay Zeka', color: '#6366f1', icon: 'sparkles' }),
    ])
    assert.equal(cat.name, 'Yapay Zeka')

    const noteCreated = await rpc("select notes_mutate($1,'note','create',$2,$3) as result", [
      wid,
      noteId,
      JSON.stringify({
        title: 'Mimari Notlar',
        description: '<p>İlk paragraf.</p>',
        category_id: catId,
        priority: 'high',
      }),
    ])
    assert.equal(noteCreated.title, 'Mimari Notlar')
    assert.equal(noteCreated.version, 1)

    // Append mode via notes_mutate
    const noteAppended = await rpc("select notes_mutate($1,'note','append',$2,$3,$4) as result", [
      wid,
      noteId,
      JSON.stringify({ description: '<p>AI tarafından eklenen özet.</p>', target_format: 'html' }),
      noteCreated.version,
    ])
    assert.equal(noteAppended.version, 2)
    assert.match(noteAppended.description, /İlk paragraf/)
    assert.match(noteAppended.description, /AI tarafından eklenen özet/)

    // 2. Plans mutation with rich notes
    const planId = '30000000-0000-0000-0000-000000000003'
    const planCreated = await rpc("select plans_mutate($1,'create',$2,$3) as result", [
      wid,
      planId,
      JSON.stringify({
        title: 'Haftalık Sprint Planı',
        period: 'weekly',
        period_date: '2026-11-09',
        notes: 'Başlangıç notu',
      }),
    ])
    assert.equal(planCreated.title, 'Haftalık Sprint Planı')
    assert.equal(planCreated.notes, 'Başlangıç notu')
    assert.equal('reason' in planCreated, false)

    const planSectionAdded = await rpc("select plans_mutate($1,'insert_section',$2,$3,$4) as result", [
      wid,
      planId,
      JSON.stringify({ notes: '- Madde 1\n- Madde 2', section_heading: 'AI Önerileri' }),
      planCreated.version,
    ])
    assert.match(planSectionAdded.notes, /## AI Önerileri/)
    assert.match(planSectionAdded.notes, /- Madde 1/)

    // 3. Periodic tasks mutation with notes
    const periodicId = '30000000-0000-0000-0000-000000000004'
    const periodicCreated = await rpc("select periodic_mutate($1,'create',$2,$3) as result", [
      wid,
      periodicId,
      JSON.stringify({
        title: 'Günlük Okuma',
        frequency: 'daily',
        category: 'habit',
        notes: 'En az 20 sayfa',
      }),
    ])
    assert.equal(periodicCreated.notes, 'En az 20 sayfa')

    // 4. Code snippets mutation
    const codeId = '30000000-0000-0000-0000-000000000005'
    const codeCreated = await rpc("select code_mutate($1,'create',$2,$3) as result", [
      wid,
      codeId,
      JSON.stringify({ title: 'Edge Handler', language: 'typescript', code: 'export const ok = true;' }),
    ])
    assert.equal(codeCreated.language, 'typescript')

    // 5. Activity item notes & Finance transaction note
    const actId = '30000000-0000-0000-0000-000000000006'
    await rpc("select activity_library_mutate($1,'item.add',$2,$3) as result", [
      wid,
      actId,
      JSON.stringify({ title: 'Dune', type: 'book', notes: 'Harika bilimkurgu' }),
    ])
    const actUpdated = await rpc("select activity_library_mutate($1,'item.notes',$2,$3,1) as result", [
      wid,
      actId,
      JSON.stringify({ notes: 'İkinci kitap da okunacak', write_mode: 'append' }),
    ])
    assert.match(actUpdated.item.notes, /Harika bilimkurgu/)
    assert.match(actUpdated.item.notes, /İkinci kitap da okunacak/)

    const finId = '30000000-0000-0000-0000-000000000007'
    const financePeriod = (
      await db.query(
        "select current_date::text as occurred_on, date_trunc('month', current_date)::date::text as month_start"
      )
    ).rows[0]
    const finCreated = await rpc("select finance_mutate($1,'transaction','create',$2,$3) as result", [
      wid,
      finId,
      JSON.stringify({
        title: 'Bulut Sunucu',
        kind: 'expense',
        amount: 450,
        occurred_on: financePeriod.occurred_on,
        note: 'Kasım ayı GPU faturası',
      }),
    ])
    assert.equal(finCreated.note, 'Kasım ayı GPU faturası')
    const finQuery = await rpc('select finance_query($1,$2::date,$3) as result', [
      wid,
      financePeriod.month_start,
      JSON.stringify({ search: 'GPU faturası' }),
    ])
    assert.equal(finQuery.items.length, 1)
    assert.equal(finQuery.items[0].note, 'Kasım ayı GPU faturası')

    // 6. AI Workspace Digest & AI Read Records
    const digest = await rpc('select ai_workspace_digest($1) as result', [wid])
    assert.equal(digest.workspace.id, wid)
    assert.equal(digest.plans.active_count, 1)
    assert.equal(digest.detailed_notes.total_count, 1)
    assert.equal(digest.periodic.total_count, 1)
    assert.equal(digest.finance.month_expense, 450)
    assert.equal('secure' in digest, false)

    const readRes = await rpc('select ai_read_records($1,$2) as result', [
      wid,
      JSON.stringify([
        { module: 'detailed', id: noteId },
        { module: 'plans', id: planId },
        { module: 'periodic', id: periodicId },
        { module: 'activities', id: actId },
        { module: 'finance', id: finId },
      ]),
    ])
    assert.equal(readRes.items.length, 5)

    // Reading secure module must be strictly rejected
    await assert.rejects(
      rpc('select ai_read_records($1,$2) as result', [
        wid,
        JSON.stringify([{ module: 'secure', id: noteId }]),
      ]),
      /AI_SECURE_MODULE_FORBIDDEN/
    )

    // Guest cannot read or digest owner's workspace
    await as(guest)
    await assert.rejects(rpc('select ai_workspace_digest($1) as result', [wid]), /AI_ACCESS_DENIED/)
    await assert.rejects(
      rpc('select ai_read_records($1,$2) as result', [wid, JSON.stringify([{ module: 'plans', id: planId }])]),
      /AI_ACCESS_DENIED/
    )

    // 7. Batch AI Execute Actions + Undo
    await as(owner)
    const aiTaskId = '30000000-0000-0000-0000-000000000008'
    const aiDeckId = '30000000-0000-0000-0000-000000000009'
    const execResult = await rpc('select ai_execute_actions($1,$2,$3) as result', [
      wid,
      JSON.stringify([
        {
          module: 'detailed',
          operation: 'append',
          target_id: noteId,
          expected_version: noteAppended.version,
          payload: { description: '<p>Üçüncü paragraf (geri alınacak).</p>', target_format: 'html' },
        },
        {
          module: 'tasks',
          operation: 'create',
          target_id: aiTaskId,
          payload: {
            title: 'AI Tarafından Oluşturulan Görev',
            description: 'Detaylı görev açıklaması',
            priority: 'high',
            status: 'todo',
          },
        },
        {
          module: 'flashcards',
          operation: 'create',
          target_id: aiDeckId,
          payload: {
            title: 'AI Tekrar Kartları',
            color: '#10b981',
            cards: [{ id: 'card-1', front: 'RAG nedir?', back: 'Retrieval-Augmented Generation' }],
          },
        },
      ]),
      JSON.stringify({
        prompt: 'Notumu genişlet, görev ve kart ekle',
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        write_mode: 'ask_before_write',
      }),
    ])
    assert.equal(execResult.status, 'applied')
    assert.equal(execResult.applied_count, 3)

    // Idempotency is transactional and rejects changed payloads on a reused ID.
    const retryAction = [{module:'detailed',operation:'create',payload:{title:'Idempotent test'}}]
    const retryMeta = {request_id:'idempotency-test-request'}
    const first = await rpc('select ai_execute_actions($1,$2,$3) as result',[wid,JSON.stringify(retryAction),JSON.stringify(retryMeta)])
    const second = await rpc('select ai_execute_actions($1,$2,$3) as result',[wid,JSON.stringify(retryAction),JSON.stringify(retryMeta)])
    assert.equal(first.run_id,second.run_id)
    assert.equal(second.replayed,true)
    await assert.rejects(rpc('select ai_execute_actions($1,$2,$3) as result',[wid,JSON.stringify([{...retryAction[0],payload:{title:'different'}}]),JSON.stringify(retryMeta)]),/AI_REQUEST_ID_CONFLICT/)
    await assert.rejects(rpc('select ai_execute_actions($1,$2) as result',[wid,JSON.stringify([{module:'activities',operation:'collection.delete',target_id:actId,expected_version:1,payload:{}}])]),/AI_ACTION_NOT_SUPPORTED/)
    await assert.rejects(rpc('select ai_execute_actions($1,$2) as result',[wid,JSON.stringify([{module:'detailed',operation:'update',target_id:noteId,payload:{title:'Unsafe'}}])]),/SHARING_CONFLICT/)
    const retryNote = first.results[0].id
    const changed = await rpc("select notes_mutate($1,'note','update',$2,$3,$4) as result",[wid,retryNote,JSON.stringify({title:'Later manual edit'}),1])
    assert.equal(changed.title,'Later manual edit')
    await assert.rejects(rpc('select ai_undo_action_run($1,$2) as result',[wid,first.run_id]),/AI_UNDO_CONFLICT/)
    assert.equal((await rpc('select ai_read_records($1,$2) as result',[wid,JSON.stringify([{module:'detailed',id:retryNote}])])).items[0].title,'Later manual edit')

    // Verify changes took effect before undo
    const afterNote = (
      await rpc('select ai_read_records($1,$2) as result', [
        wid,
        JSON.stringify([{ module: 'detailed', id: noteId }]),
      ])
    ).items[0]
    assert.match(afterNote.description, /Üçüncü paragraf/)

    const historyBeforeUndo = await rpc('select ai_action_history($1) as result', [wid])
    assert.equal(historyBeforeUndo.length, 2)
    assert.equal(historyBeforeUndo.find(r=>r.id===execResult.run_id).status, 'applied')

    // Undo the AI action run
    const undoResult = await rpc('select ai_undo_action_run($1,$2) as result', [wid, execResult.run_id])
    assert.equal(undoResult.status, 'undone')
    assert.equal(undoResult.restored_count, 3)

    // Verify note reverted to previous content and created task/deck are soft-deleted
    const revertedNote = (
      await rpc('select ai_read_records($1,$2) as result', [
        wid,
        JSON.stringify([{ module: 'detailed', id: noteId }]),
      ])
    ).items[0]
    assert.doesNotMatch(revertedNote.description, /Üçüncü paragraf/)
    assert.match(revertedNote.description, /AI tarafından eklenen özet/)

    const deletedTaskRead = await rpc('select ai_read_records($1,$2) as result', [
      wid,
      JSON.stringify([
        { module: 'tasks', id: aiTaskId },
        { module: 'flashcards', id: aiDeckId },
      ]),
    ])
    assert.equal(deletedTaskRead.items.length, 0)

    // Legitimate soft/hard-delete undo should still produce an actual effect.
    const currentNote=(await rpc('select ai_read_records($1,$2) as result',[wid,JSON.stringify([{module:'detailed',id:noteId}])])).items[0]
    const noteDelete=await rpc('select ai_execute_actions($1,$2) as result',[wid,JSON.stringify([{module:'detailed',operation:'delete',target_id:noteId,expected_version:currentNote.version,payload:{}}])])
    assert.equal((await rpc('select ai_read_records($1,$2) as result',[wid,JSON.stringify([{module:'detailed',id:noteId}])])).items.length,0)
    assert.equal((await rpc('select ai_undo_action_run($1,$2) as result',[wid,noteDelete.run_id])).restored_count,1)
    assert.equal((await rpc('select ai_read_records($1,$2) as result',[wid,JSON.stringify([{module:'detailed',id:noteId}])])).items.length,1)
    const finCurrent=(await rpc('select ai_read_records($1,$2) as result',[wid,JSON.stringify([{module:'finance',id:finId}])])).items[0]
    const finDelete=await rpc('select ai_execute_actions($1,$2) as result',[wid,JSON.stringify([{module:'finance',operation:'delete',target_id:finId,expected_version:finCurrent.version,payload:{}}])])
    assert.equal((await rpc('select ai_read_records($1,$2) as result',[wid,JSON.stringify([{module:'finance',id:finId}])])).items.length,0)
    assert.equal((await rpc('select ai_undo_action_run($1,$2) as result',[wid,finDelete.run_id])).restored_count,1)
    assert.equal((await rpc('select ai_read_records($1,$2) as result',[wid,JSON.stringify([{module:'finance',id:finId}])])).items.length,1)
    await assert.rejects(rpc('select ai_execute_actions_legacy_internal($1,$2,$3) as result',[wid,JSON.stringify(retryAction),'{}']),/permission denied/)
    await assert.rejects(rpc('select ai_execute_actions($1,$2,$3) as result',[wid,JSON.stringify(retryAction),JSON.stringify({write_mode:'auto_apply',request_mode:'analyze'})]),/AI_CONFIRMATION_REQUIRED/)

  } finally {
    await db.close()
  }
})

test('AI credentials are encrypted in the Edge isolate, masked, service-only and migrated atomically', async () => {
  const f = await createFullFixture()
  const {db,owner,guest,as,rpc}=f
  const vm=require('node:vm'), ts=require('typescript'), {webcrypto}=require('node:crypto')
  const mod={exports:{}}
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('supabase/functions/ai-assistant/credentials.ts','utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}
  }).outputText,{module:mod,exports:mod.exports,crypto:webcrypto,btoa,atob,TextEncoder,TextDecoder})
  const {sealAiCredential,openAiCredential,resolveProtectedRuntimeCredentials,saveProtectedAiCredential}=mod.exports
  const secret=Buffer.alloc(32,11).toString('base64'), otherSecret=Buffer.alloc(32,12).toString('base64')
  const oldKey='SYNTHETIC_LEGACY_OPENAI_TEST', newKey='SYNTHETIC_NEW_GEMINI_TEST'
  const adminRpc=async(name,p)=>{
    if(name==='ai_resolve_runtime_credentials')return rpc('select ai_resolve_runtime_credentials($1) as result',[p.uid])
    if(name==='ai_credentials_migrate_encrypted')return rpc('select ai_credentials_migrate_encrypted($1,$2,$3,$4) as result',[p.uid,p.expected_revision,JSON.stringify(p.ciphertexts),JSON.stringify(p.hints)])
    if(name==='ai_credentials_store_encrypted')return rpc('select ai_credentials_store_encrypted($1,$2,$3,$4,$5,$6) as result',[p.uid,p.provider,p.model,p.write_mode,p.ciphertext,p.hint])
    throw Error('UNEXPECTED_RPC')
  }
  try {
    await as(owner)
    assert.equal((await rpc('select ai_settings_get() as result')).configured_providers.openai,false)
    await assert.rejects(rpc('select ai_settings_save($1,$2,$3,$4,$5) as result',['openai','gpt-4.1-mini','auto_apply',oldKey,null]),/AI_CREDENTIAL_ENCRYPTION_REQUIRED/)
    await assert.rejects(db.query('select * from private.user_ai_credentials'),/permission denied/)
    await assert.rejects(rpc('select ai_resolve_runtime_credentials($1) as result',[owner]),/permission denied/)
    await assert.rejects(rpc('select ai_credentials_store_encrypted($1,$2,$3,$4,$5,$6) as result',[owner,'openai','gpt-4.1-mini','auto_apply','fake','••••TEST']),/permission denied/)

    // Seed old data exactly as it existed before this additive migration.
    await db.exec('reset role')
    await db.query("insert into private.user_ai_credentials(user_id,provider,model,write_mode,api_keys) values($1,'openai','gpt-4.1-mini','auto_apply',$2)",[owner,JSON.stringify({openai:oldKey})])
    await as(owner)
    const settings=await rpc('select ai_settings_get() as result')
    assert.equal(settings.configured_providers.openai,true)
    assert.equal(settings.key_hints.openai,'••••TEST')
    assert.ok(!JSON.stringify(settings).includes(oldKey))
    await as(guest)
    assert.equal((await rpc('select ai_settings_get() as result')).configured_providers.openai,false)

    await as(owner,'service_role')
    await assert.rejects(resolveProtectedRuntimeCredentials(owner,undefined,adminRpc),/AI_CREDENTIAL_ENCRYPTION_REQUIRED/)
    const unmigrated=await adminRpc('ai_resolve_runtime_credentials',{uid:owner})
    assert.equal(unmigrated.api_keys.openai,oldKey,'missing encryption secret must not erase legacy data')
    const runtime=await resolveProtectedRuntimeCredentials(owner,secret,adminRpc)
    assert.equal(runtime.api_key,oldKey)
    const migrated=await adminRpc('ai_resolve_runtime_credentials',{uid:owner})
    assert.equal(Object.keys(migrated.api_keys).length,0)
    assert.ok(migrated.encrypted_keys.openai.startsWith('v1.'))
    assert.ok(!JSON.stringify(migrated).includes(oldKey))
    assert.equal(await openAiCredential(migrated.encrypted_keys.openai,secret,owner,'openai'),oldKey)
    await assert.rejects(openAiCredential(migrated.encrypted_keys.openai,secret,guest,'openai'),/AI_CREDENTIAL_DECRYPTION_FAILED/)
    await assert.rejects(openAiCredential(migrated.encrypted_keys.openai,secret,owner,'gemini'),/AI_CREDENTIAL_DECRYPTION_FAILED/)
    await assert.rejects(resolveProtectedRuntimeCredentials(owner,otherSecret,adminRpc),/AI_CREDENTIAL_DECRYPTION_FAILED/)
    assert.notEqual(await sealAiCredential(oldKey,secret,owner,'openai'),migrated.encrypted_keys.openai,'fresh IV')
    assert.equal(await adminRpc('ai_credentials_migrate_encrypted',{uid:owner,expected_revision:0,ciphertexts:{openai:migrated.encrypted_keys.openai},hints:{openai:'••••TEST'}}),false)

    const saved=await saveProtectedAiCredential(owner,{provider:'gemini',model:'gemini-2.5-flash',write_mode:'ask_before_write',api_key:newKey},secret,adminRpc)
    assert.equal(saved.configured_providers.gemini,true)
    assert.ok(!JSON.stringify(saved).includes(newKey))
    const savedRow=await adminRpc('ai_resolve_runtime_credentials',{uid:owner})
    assert.ok(!JSON.stringify(savedRow).includes(newKey))
    assert.equal((await resolveProtectedRuntimeCredentials(owner,secret,adminRpc)).api_key,newKey)
    await as(owner)
    const cleared=await rpc('select ai_settings_save($1,$2,$3,$4,$5) as result',['gemini','gemini-2.5-flash','ask_before_write',null,'gemini'])
    assert.equal(cleared.configured_providers.gemini,false)
    assert.equal(cleared.configured_providers.openai,true)
  } finally {await db.close()}
})

test('typed extended actions use scoped canonical RPCs, replay safely and undo complete effects',async()=>{
 const f=await createFullFixture();const {db,wid,gwid,as,rpc}=f
 const ids=Array.from({length:10},(_,i)=>'40000000-0000-0000-0000-'+String(i+1).padStart(12,'0'))
 const run=(action,request_id='')=>rpc('select ai_execute_actions($1,$2,$3) as result',[wid,JSON.stringify([action]),JSON.stringify({write_mode:'ask_before_write',...(request_id?{request_id}:{})})])
 const undo=(run)=>rpc('select ai_undo_action_run($1,$2) as result',[wid,run.run_id])
 const read=async(t,id)=>(await db.query('select to_jsonb(x) as r from '+t+' x where id=$1',[id])).rows[0]?.r
 try{
  await as(owner)
  const position={module:'finance',entity:'position',operation:'create',target_id:ids[0],payload:{title:'Test holding',kind:'other',instrument:'',price_source:'manual',quantity:2,buy_price:50,purchased_on:'2026-01-01',manual_price:55}}
  const first=await run(position,'phase2-position');assert.equal((await read('finance_positions',ids[0])).buy_price,50)
  assert.equal((await run(position,'phase2-position')).run_id,first.run_id)
  const find=await rpc("select ai_find_entities($1,'finance','position','Test holding',10) as result",[wid]);assert.equal(find.items[0].id,ids[0])
  await assert.rejects(rpc('select ai_execute_actions($1,$2,$3) as result',[wid,JSON.stringify([position]),JSON.stringify({write_mode:'auto_apply'})]),/AI_CONFIRMATION_REQUIRED/)
  await as(guest);await assert.rejects(rpc("select ai_find_entities($1,'finance','position','holding',10) as result",[wid]),/AI_ACCESS_DENIED/);await as(owner)
  const upd=await run({...position,operation:'update',expected_version:1,payload:{quantity:3}})
  assert.equal((await read('finance_positions',ids[0])).quantity,3);await undo(upd);assert.equal((await read('finance_positions',ids[0])).quantity,2)
  const pos=await read('finance_positions',ids[0]);const deletion=await run({...position,operation:'delete',expected_version:pos.version,payload:{}});assert.equal(await read('finance_positions',ids[0]),undefined);await undo(deletion);assert.equal((await read('finance_positions',ids[0])).quantity,2)
  const cat=await rpc("select finance_category_mutate($1,'create',$2,$3) as result",[wid,ids[1],JSON.stringify({name:'Test category'})]);const budget=await run({module:'finance',entity:'budget',operation:'budget.set',target_id:ids[1],expected_version:cat.budget_version,payload:{month:'2026-01-01',amount:100,scope:'forward'}})
  assert.equal((await db.query('select amount from finance_budget_limits where category_id=$1',[ids[1]])).rows.length,1);await undo(budget);assert.equal((await db.query('select amount from finance_budget_limits where category_id=$1',[ids[1]])).rows.length,0)
  const rec={module:'finance',entity:'recurring',operation:'create',target_id:ids[2],payload:{title:'Test subscription',kind:'expense',amount:10,cadence:'monthly',starts_on:'2099-01-01',timezone:'UTC'}}
  const schedule=await run(rec);assert.equal((await read('finance_recurring',ids[2])).title,'Test subscription');await undo(schedule);assert.equal(await read('finance_recurring',ids[2]),undefined)
  await assert.rejects(run({...rec,target_id:ids[3],payload:{...rec.payload,starts_on:'2000-01-01'}}),/AI_RECURRING_BACKFILL/)
  const createWorkout=await run({module:'workout',operation:'create',target_id:ids[4],payload:{title:'Strength day',day_of_week:'Monday',exercises:[{name:'Row',sets:3,reps:'12',restSeconds:90,weightKg:25}]}})
  let routine=await read('workout_routines',ids[4]);assert.equal(routine.exercises[0].restSeconds,90);assert.equal(routine.exercises[0].weightKg,25)
  const ex=routine.exercises[0];const edit=await run({module:'workout',entity:'exercise',operation:'exercise.update',target_id:ids[4],expected_version:routine.version,payload:{child_id:ex.id,child_version:ex._version,sets:4}})
  routine=await read('workout_routines',ids[4]);assert.equal(routine.exercises[0].sets,4);assert.equal(routine.exercises[0].restSeconds,90);await undo(edit);routine=await read('workout_routines',ids[4]);assert.equal(routine.exercises[0].sets,3)
  const item=routine.exercises[0];const remove=await run({module:'workout',entity:'exercise',operation:'exercise.remove',target_id:ids[4],expected_version:routine.version,payload:{child_id:item.id,child_version:item._version}});assert.equal((await read('workout_routines',ids[4])).exercises.length,0);await undo(remove);assert.equal((await read('workout_routines',ids[4])).exercises.length,1)
  await assert.rejects(undo(createWorkout),/AI_UNDO_CONFLICT/)
  const collection=await run({module:'activities',entity:'collection',operation:'collection.create',target_id:ids[5],payload:{name:'Test list'}});const list=await rpc("select ai_find_entities($1,'activities','collection','Test list',10) as result",[wid]);assert.equal(list.items[0].id,ids[5]);await undo(collection);assert.equal(await read('activity_collections',ids[5]),undefined)
  const custom=await run({module:'activities',entity:'category',operation:'category.create',target_id:ids[6],payload:{name:'Test custom'}});await undo(custom);assert.equal(await read('activity_custom_categories',ids[6]),undefined)
  const deckRun=await run({module:'flashcards',operation:'create',target_id:ids[7],payload:{title:'Cards',cards:[{front:'One',back:'First'}]}})
  const deck=await read('flashcard_decks',ids[7]);const c=deck.cards[0];const cardEdit=await run({module:'flashcards',entity:'card',operation:'card.update',target_id:ids[7],expected_version:deck.version,payload:{child_id:c.id,child_version:c._version,back:'Changed'}});assert.equal((await read('flashcard_decks',ids[7])).cards[0].back,'Changed');await undo(cardEdit);assert.equal((await read('flashcard_decks',ids[7])).cards[0].back,'First')
  const subjectRun=await run({module:'learning',operation:'create',target_id:ids[8],payload:{title:'Test subject',topics:['Alpha']}});const subject=await read('learning_subjects',ids[8]);const topic=subject.topics[0];const topicEdit=await run({module:'learning',entity:'topic',operation:'topic.update',target_id:ids[8],expected_version:subject.version,payload:{child_id:topic.id,child_version:topic._version,title:'Beta'}});assert.equal((await read('learning_subjects',ids[8])).topics[0].title,'Beta');await undo(topicEdit);assert.equal((await read('learning_subjects',ids[8])).topics[0].title,'Alpha')
 }finally{await db.close()}
})

test('AI context is metadata-only and explicit workspace preferences are private, editable and clearable',async()=>{
 const {db,owner,guest,wid,gwid,as,rpc}=await createFullFixture()
 try {
  await as(owner)
  const before=await rpc('select ai_workspace_access($1) as result',[wid])
  assert.deepEqual(Object.keys(before).sort(),['preferences','workspace'])
  assert.deepEqual(Object.keys(before.workspace).sort(),['active_modules','writable_modules'])
  assert.ok(!before.workspace.active_modules.includes('secure'))
  assert.equal(before.preferences.report_destination,'auto')
  const selected=await rpc("select ai_set_workspace_preferences($1,'detailed','concise') as result",[wid])
  assert.deepEqual(selected,{report_destination:'detailed',answer_style:'concise'})
  assert.deepEqual((await rpc('select ai_workspace_access($1) as result',[wid])).preferences,selected)
  await assert.rejects(()=>rpc("select ai_set_workspace_preferences($1,'secret text','auto') as result",[wid]))
  await assert.rejects(()=>db.query('select * from private.ai_workspace_preferences'))
  await as(guest)
  await assert.rejects(()=>rpc('select ai_workspace_access($1) as result',[wid]))
  await assert.rejects(()=>rpc("select ai_set_workspace_preferences($1,'auto','auto') as result",[wid]))
  assert.equal((await rpc('select ai_workspace_access($1) as result',[gwid])).preferences.report_destination,'auto')
  await as(owner)
  await rpc("select ai_set_workspace_preferences($1,'auto','auto') as result",[wid])
  assert.equal((await rpc('select ai_workspace_access($1) as result',[wid])).preferences.report_destination,'auto')
  await db.exec('reset role')
  assert.equal(Number((await db.query('select count(*) as count from private.ai_workspace_preferences')).rows[0].count),0)
  // Scoped query does not rely on the older global search's missing finance rows.
  const id='40000000-0000-0000-0000-000000000004'
  await db.query("insert into public.finance_transactions(id,workspace_id,user_id,kind,title,category,amount,occurred_on) values($1,$2,$3,'expense','SYNTHETIC_SCOPED_FINANCE','Food',30,'2026-12-28')",[id,wid,owner])
  await as(owner)
  const result=await rpc("select ai_search_records_scoped($1,'SYNTHETIC_SCOPED_FINANCE','finance','transaction',8,0) as result",[wid])
  assert.equal(result.groups[0].items[0].record_id,id)
  assert.ok(!JSON.stringify(result).includes(owner))
  await assert.rejects(()=>rpc("select ai_search_records_scoped($1,'test','secure',null,8,0) as result",[wid]))
  await assert.rejects(()=>rpc("select ai_search_records_scoped($1,'test','finance','position',8,0) as result",[wid]))
  await as(guest)
  await assert.rejects(()=>rpc("select ai_search_records_scoped($1,'SYNTHETIC_SCOPED_FINANCE','finance','transaction',8,0) as result",[wid]))
 }finally{await db.close()}
})

test('metric ranges use workspace isolation, local dates, actual focus session start and bounded dates',async()=>{
 const {db,as,rpc,wid,gwid}=await createFullFixture()
 try{
 await db.exec('reset role')
 await db.query("insert into public.analytics_focus_sessions(id,user_id,workspace_id,started_at,planned_seconds,revision,status,credited_completed) values(gen_random_uuid(),$1,$2,now()-interval '1 hour',1500,1,'completed',true),(gen_random_uuid(),$1,$2,now()-interval '40 days',1500,1,'completed',true),(gen_random_uuid(),$3,$4,now(),1500,1,'completed',true)",[owner,wid,guest,gwid])
 const dates=(await db.query("select (current_date-6)::text as a,(current_date+1)::text as b")).rows[0]
 const params={timezone:'UTC',date_from:dates.a,date_to:dates.b}
 await as(owner)
 const summary=await rpc("select ai_query_metrics($1,'focus_summary',$2) as result",[wid,JSON.stringify(params)])
 assert.equal(summary.sessions_count,1);assert.equal(summary.completed_sessions,1);assert.equal(summary.days,7)
 assert.equal(summary.basis,'sessions_started_in_range')
 await assert.rejects(()=>rpc("select ai_query_metrics($1,'focus_summary',$2) as result",[wid,JSON.stringify({...params,date_from:'2000-01-01'})]))
 const task=await rpc("select ai_query_metrics($1,'task_load',$2) as result",[wid,JSON.stringify(params)])
 assert.equal(task.basis,'current_status_of_tasks_due_in_range')
 const learning=await rpc("select ai_query_metrics($1,'learning_summary',$2) as result",[wid,JSON.stringify(params)])
 assert.equal(learning.basis,'current_state_of_mistakes_created_in_range')
 await as(guest)
 await assert.rejects(()=>rpc("select ai_query_metrics($1,'focus_summary',$2) as result",[wid,JSON.stringify(params)]))
 }finally{await db.close()}
})

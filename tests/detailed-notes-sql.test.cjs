const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {PGlite}=require('@electric-sql/pglite')

test('detailed note revisions follow parent permissions and concurrent imports cannot duplicate data',async()=>{
 const db=new PGlite()
 try{
  await db.exec(`
   create role anon;
   create role authenticated;
   create table public.module_collections(id uuid primary key);
   insert into module_collections values('00000000-0000-0000-0000-000000000001');
   create function public.session_mfa_satisfied() returns boolean language sql as $f$
     select coalesce(current_setting('test.mfa',true),'yes')='yes'
   $f$;
   create function public.collection_write(uuid) returns boolean language sql as $f$
     select current_setting('test.role') in ('editor','owner')
   $f$;
   create table todos(id uuid primary key default gen_random_uuid(), collection_id uuid default '00000000-0000-0000-0000-000000000001',
     version integer default 1, title text, description text,category_id uuid);
   grant select,insert,update on todos to authenticated;
   alter table todos enable row level security;
   create policy visible on todos for select to authenticated using(current_setting('test.role')<>'removed');
   create policy editable on todos for all to authenticated using(collection_write(collection_id)) with check(collection_write(collection_id));
  `)
  await db.exec(fs.readFileSync('supabase/migrations/202612260001_detailed_notes.sql','utf8'))
  await db.exec("set role authenticated;set test.role='owner';insert into todos(title) values ('first');set test.role='editor'")
  const update="update todos set title='second',version=version+1,note_import_key=repeat('b',64)"
  await db.exec(update+" where version=1")
  assert.equal((await db.query(update+" where version=1 returning id")).rows.length,0)
  await assert.rejects(db.exec(update),/NOTE_ALREADY_IMPORTED/)
  await assert.rejects(db.exec("insert into todos(title,note_import_key) values('dup',repeat('b',64))"),/NOTE_ALREADY_IMPORTED/)
  assert.equal((await db.query('select title from todo_revisions')).rows[0].title,'first')
  await db.exec("set test.mfa='no'")
  assert.equal((await db.query('select * from todo_revisions')).rows.length,0)
  await db.exec("set test.mfa='yes';set test.role='viewer'")
  assert.equal((await db.query('select * from todo_revisions')).rows.length,0)
  assert.equal((await db.query("update todos set title='x' returning id")).rows.length,0)
  await assert.rejects(db.exec('delete from todo_revisions'),/permission denied/)
  await db.exec("set test.role='removed'")
  assert.equal((await db.query('select * from todos')).rows.length,0)
  await db.exec("set test.role='owner'")
  assert.equal((await db.query('select * from todos')).rows.length,1)
  assert.equal((await db.query('select * from todo_revisions')).rows.length,1)
 }finally{await db.close()}
})

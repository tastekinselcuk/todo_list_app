const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs')
const {projectDB}=require('./helpers/project-db.cjs')
const migration=fs.readFileSync('supabase/migrations/202610240001_activity_collections.sql','utf8')
const uuid=n=>`94000000-0000-0000-0000-${String(n).padStart(12,'0')}`
async function fixture(){
 const f=await projectDB(['202610110002_pomonotes','202610110003_focus_repair','202610110001_reminder_delivery'])
 await f.db.exec("alter table todos add column description text;alter table code_snippets add column title text;alter table activity_items add column title text,add column subtitle text,add column notes text,add column type text,add column status text default 'want',add column image_url text,add column external_source text,add column meta jsonb default '{}',add column updated_at timestamptz default now();create unique index activity_external_scoped on activity_items(collection_id,type,external_source,external_id) where external_id is not null and external_source is not null;")
 for(const name of ['202610120003_workspace_search','202610170001_workspace_trash'])await f.db.exec(fs.readFileSync(`supabase/migrations/${name}.sql`,'utf8'))
 await f.db.exec(migration);await f.as(f.owner)
 f.mutate=(operation,rid,payload={},version=null,wid=f.wid)=>f.rpc('select activity_library_mutate($1,$2,$3,$4::jsonb,$5) as result',[wid,operation,rid,JSON.stringify(payload),version])
 f.load=(wid=f.wid)=>f.rpc('select activity_library_load($1) as result',[wid])
 return f
}
test('activity collections mix types, reuse one card across collections and retain status and memberships through trash',async()=>{
 const f=await fixture(),{db,mutate,load,rpc,wid}=f
 try{
  const a=(await mutate('collection.create',uuid(1),{name:'Favorites',color:'#64748B'})).collection,b=(await mutate('collection.create',uuid(2),{name:'Science'})).collection
  const payload={group_id:a.id,type:'book',title:'Cosmos',external_source:'openlibrary',external_id:'/works/cosmos',meta:{}}
  let result=await mutate('item.add',uuid(3),payload),item=result.item
  await mutate('item.add',uuid(4),{...payload,type:'movie',title:'Arrival',external_source:'tmdb',external_id:'329865'})
  result=await mutate('item.add',uuid(5),{...payload,group_id:b.id});assert.equal(result.item.id,item.id);assert.equal(result.already_exists,false);assert.equal(result.group_ids.length,2)
  result=await mutate('item.add',uuid(5),{...payload,group_id:b.id});assert.equal(result.already_exists,true)
  item=(await mutate('item.status',item.id,{status:'done'},result.item.version)).item
  assert.equal((await load()).items.length,2);assert.equal((await load()).items.find(i=>i.id===item.id).status,'done')
  await assert.rejects(mutate('item.status',item.id,{status:'want'},item.version-1),/SHARING_CONFLICT/)
  await rpc("select trash_change($1,'activities',$2,'move',$3) as result",[wid,item.id,item.version]);assert.equal((await load()).memberships.length,1)
  await rpc("select trash_change($1,'activities',$2,'restore',$3) as result",[wid,item.id,item.version+1]);assert.equal((await load()).memberships.length,3)
  item=(await load()).items.find(i=>i.id===item.id)
  result=await mutate('item.collections',item.id,{group_ids:[]},item.version);assert.equal(result.group_ids.length,0);assert.equal(result.item.status,'done')
  await f.as(f.owner,'postgres');await db.exec(migration);await f.as(f.owner);assert.equal((await load()).items.length,2)
 }finally{await db.close()}
})
test('collection archive is reversible, preserves cards and rejects stale versions and invalid inputs',async()=>{
 const f=await fixture(),{mutate,load}=f
 try{
  let group=(await mutate('collection.create',uuid(10),{name:'Movies'})).collection
  assert.equal((await mutate('collection.create',group.id,{name:'Retry'})).collection.name,'Movies')
  group=(await mutate('collection.update',group.id,{name:'Action films',color:'#478564'},group.version)).collection
  const item=(await mutate('item.add',uuid(11),{group_id:group.id,type:'movie',title:'Film'})).item
  const duplicate=await mutate('item.add',uuid(19),{group_id:group.id,type:'movie',title:' film '})
  assert.equal(duplicate.item.id,item.id);assert.equal(duplicate.already_exists,true)
  group=(await mutate('collection.archive',group.id,{},group.version)).collection
  assert.ok(group.archived_at);assert.equal((await load()).items.length,1);assert.equal((await load()).memberships.length,1)
  await assert.rejects(mutate('item.add',uuid(12),{group_id:group.id,type:'book',title:'Book'}),/ACTIVITY_COLLECTION_ARCHIVED/)
  await mutate('collection.restore',group.id,{},group.version)
  for(const bad of [{type:'bad',title:'X'},{type:'book',title:''},{type:'book',title:'X',image_url:'javascript:bad'},{type:'book',title:'X',meta:[]}])await assert.rejects(mutate('item.add',uuid(12),bad),/INVALID_ACTIVITY_INPUT/)
  await assert.rejects(mutate('collection.update',group.id,{name:'Stale'},1),/SHARING_CONFLICT/)
  await assert.rejects(mutate('item.collections',item.id,{group_ids:[null]},item.version),/ACTIVITY_COLLECTION_ARCHIVED/)
  assert.equal((await load()).items.length,1)
 }finally{await f.db.close()}
})
test('shared viewers can browse collections but cannot mutate or link foreign cards, and revoked access is fenced',async()=>{
 const f=await fixture(),{mutate,load,db,as,owner,guest,wid,gwid,rpc}=f
 try{
  const group=(await mutate('collection.create',uuid(20),{name:'Shared'})).collection
  const item=(await mutate('item.add',uuid(21),{type:'book',title:'Private book',group_id:group.id})).item
  await as(guest);assert.equal((await load(gwid)).collections.length,0);assert.equal((await db.query('select * from activity_collections')).rows.length,0)
  await assert.rejects(mutate('item.collections',item.id,{group_ids:[group.id]},item.version,gwid),/ACTIVITY_ACCESS_DENIED/)
  await assert.rejects(load(wid),/ACTIVITY_ACCESS_DENIED/)
  await as(owner);const invitation=await rpc("select create_collection_invite($1,'activities','viewer') as result",[wid])
  await as(guest);await rpc('select accept_collection_invite($1,$2) as result',[invitation.token,gwid])
  assert.equal((await load(gwid)).collections.length,1)
  await assert.rejects(mutate('collection.update',group.id,{name:'No'},group.version,gwid),/ACTIVITY_ACCESS_DENIED/)
  await assert.rejects(db.query('delete from activity_collection_items where item_id=$1',[item.id]),/permission denied/)
  await as(owner);await rpc("select manage_collection($1,'remove_member',$2) as result",[group.collection_id,guest])
  await as(guest);assert.equal((await load(gwid)).items.length,0)
  await as(owner,'anon');await assert.rejects(load(),/permission denied/)
 }finally{await db.close()}
})
test('google places migration allows google_places source and place-search/place-photo edge budgets',async()=>{
 const f=await fixture(),{db,mutate}=f
 try{
  const budgets=fs.readFileSync('supabase/migrations/202610230001_api_budgets.sql','utf8')
  await f.as(f.owner,'postgres')
  await db.exec(budgets.slice(0,budgets.indexOf('-- Register as a PostgREST'))+'commit;')
  await db.exec("create or replace function public.ai_apply_note_write_mode(existing_text text,incoming_text text,write_mode text default 'replace',section_heading text default null,target_format text default 'plain') returns text language sql immutable as $$ select coalesce(incoming_text,'') $$;")
  await db.exec("create or replace function public.session_mfa_satisfied() returns boolean language sql stable as $$ select true $$;")
  await db.exec(fs.readFileSync('supabase/migrations/202612040003_google_places_activities.sql','utf8'))

  await f.as(f.owner)
  const place=(await mutate('item.add',uuid(30),{type:'place',title:'Moda Kahve',subtitle:'Kadıköy',external_source:'google_places',external_id:'ChIJ123456',meta:{googleMapsUri:'https://maps.google.com/?cid=123'}})).item
  assert.equal(place.external_source,'google_places')
  assert.equal(place.external_id,'ChIJ123456')

  const ttPlace=(await mutate('item.add',uuid(31),{type:'place',title:'Tepe Lounge',subtitle:'Kadıköy, İstanbul',external_source:'tomtom',external_id:'tt-poi-31',meta:{lat:40.99,lon:29.03,website:'https://tepelounge.example.com'}})).item
  assert.equal(ttPlace.external_source,'tomtom')
  assert.equal(ttPlace.external_id,'tt-poi-31')

  const updatedPlace=(await mutate('item.collections',ttPlace.id,{group_ids:[],image_url:'https://lh5.googleusercontent.com/p/photo-updated'},ttPlace.version)).item
  assert.equal(updatedPlace.image_url,'https://lh5.googleusercontent.com/p/photo-updated')
  await assert.rejects(mutate('item.collections',ttPlace.id,{group_ids:[],image_url:'http://insecure.example.com/a.jpg'},updatedPlace.version),/INVALID_ACTIVITY_INPUT/)

  await f.rpc("select trash_change($1,'activities',$2,'move',$3) as result",[f.wid,updatedPlace.id,updatedPlace.version])
  const readdedPlace=(await mutate('item.add',uuid(32),{type:'place',title:'Tepe Lounge',subtitle:'Kadıköy, İstanbul',external_source:'tomtom',external_id:'tt-poi-31',meta:{lat:40.99,lon:29.03}})).item
  assert.notEqual(readdedPlace.id,updatedPlace.id)
  assert.equal(readdedPlace.external_id,'tt-poi-31')
  await f.rpc("select trash_change($1,'activities',$2,'restore',$3) as result",[f.wid,updatedPlace.id,updatedPlace.version+1])
  assert.equal((await f.load()).items.filter(i=>i.title==='Tepe Lounge').length,2)

  await f.as(f.owner,'service_role')
  for(const op of ['place-search','place-photo']){
   const {rows:[res]}=await db.query('select public.consume_edge_budget($1::uuid,$2::text) as ok',[f.owner,op])
   assert.equal(res.ok,true)
  }
 }finally{await db.close()}
})
test('custom categories, collection duplication and collection deletion respect memberships and permissions',async()=>{
 const f=await fixture(),{db,mutate,load,as,owner,guest,wid,gwid,rpc}=f
 try{
  const budgets=fs.readFileSync('supabase/migrations/202610230001_api_budgets.sql','utf8')
  await as(owner,'postgres')
  await db.exec(budgets.slice(0,budgets.indexOf('-- Register as a PostgREST'))+'commit;')
  await db.exec("create or replace function public.ai_apply_note_write_mode(existing_text text,incoming_text text,write_mode text default 'replace',section_heading text default null,target_format text default 'plain') returns text language sql immutable as $$ select coalesce(incoming_text,'') $$;")
  await db.exec("create or replace function public.session_mfa_satisfied() returns boolean language sql stable as $$ select true $$;")
  await db.exec(fs.readFileSync('supabase/migrations/202612040003_google_places_activities.sql','utf8'))
  await db.exec(fs.readFileSync('supabase/migrations/202612050002_activity_custom_categories.sql','utf8'))

  await as(owner)
  const cat=(await mutate('category.create',uuid(40),{name:'Oyunlar',color:'#8265A7',want_label:'Oynanacak',done_label:'Bitti'})).category
  assert.equal(cat.name,'Oyunlar')
  assert.equal((await load()).categories.length,1)

  const colA=(await mutate('collection.create',uuid(41),{name:'Wishlist',color:'#4C809F'})).collection
  const customItem=(await mutate('item.add',uuid(42),{
   group_id:colA.id,
   type:'custom',
   title:'Hades II',
   subtitle:'Roguelike',
   image_url:'https://cdn.example.com/hades2.jpg',
   meta:{customCategoryId:cat.id,customCategoryName:cat.name,linkUrl:'https://supergiantgames.com'}
  })).item
  assert.equal(customItem.type,'custom')
  assert.equal(customItem.meta.linkUrl,'https://supergiantgames.com')

  await assert.rejects(mutate('item.add',uuid(43),{type:'custom',title:'Bad link',meta:{linkUrl:'javascript:alert(1)'}}),/INVALID_ACTIVITY_INPUT/)

  const updatedCustom=(await mutate('item.collections',customItem.id,{group_ids:[colA.id],subtitle:'Action Roguelike',link_url:'https://store.steampowered.com/app/1145350'},customItem.version)).item
  assert.equal(updatedCustom.subtitle,'Action Roguelike')
  assert.equal(updatedCustom.meta.linkUrl,'https://store.steampowered.com/app/1145350')

  const dupRes=await mutate('collection.duplicate',colA.id,{new_id:uuid(44)},colA.version)
  assert.equal(dupRes.collection.name,'Wishlist (Kopya)')
  assert.equal(dupRes.memberships.length,1)
  assert.equal(dupRes.memberships[0].item_id,customItem.id)

  const dupRetry=await mutate('collection.duplicate',colA.id,{new_id:uuid(44)},colA.version)
  assert.equal(dupRetry.collection.id,uuid(44))

  const dupSecond=await mutate('collection.duplicate',colA.id,{new_id:uuid(45)},colA.version)
  assert.equal(dupSecond.collection.name,'Wishlist (Kopya) 2')

  const invite=await rpc("select create_collection_invite($1,'activities','viewer') as result",[wid])
  await as(guest);await rpc('select accept_collection_invite($1,$2) as result',[invite.token,gwid])
  await assert.rejects(mutate('collection.duplicate',colA.id,{new_id:uuid(46)},colA.version,gwid),/ACTIVITY_ACCESS_DENIED/)
  await assert.rejects(mutate('collection.delete',colA.id,{},colA.version,gwid),/ACTIVITY_ACCESS_DENIED/)
  await assert.rejects(mutate('category.create',uuid(47),{name:'Guest'},null,gwid),/ACTIVITY_ACCESS_DENIED/)
  await assert.rejects(mutate('category.delete',cat.id,{},null,gwid),/ACTIVITY_ACCESS_DENIED/)

  await as(owner)
  await mutate('collection.delete',dupSecond.collection.id,{},dupSecond.collection.version)
  await mutate('collection.delete',dupRes.collection.id,{},dupRes.collection.version)
  await mutate('collection.delete',colA.id,{},colA.version)
  const afterDelete=await load()
  assert.equal(afterDelete.collections.length,0)
  assert.equal(afterDelete.memberships.length,0)
  assert.equal(afterDelete.items.length,1)

  await mutate('category.delete',cat.id,{})
  assert.equal((await load()).categories.length,0)
 }finally{await db.close()}
})


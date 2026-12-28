begin;
-- The existing validated executor retains its original responsibility. New
-- entity types enter this versioned dispatch only as a single reviewed action.
alter function public.ai_execute_actions(uuid,jsonb,jsonb) rename to ai_execute_actions_phase1_internal;
do $$ begin
  execute replace(pg_get_functiondef('public.ai_execute_actions_phase1_internal(uuid,jsonb,jsonb)'::regprocedure),'ai_execute_actions.actions','ai_execute_actions_phase1_internal.actions');
end $$;
revoke all on function public.ai_execute_actions_phase1_internal(uuid,jsonb,jsonb) from public,anon,authenticated,service_role;
alter function public.ai_undo_action_run(uuid,uuid) rename to ai_undo_phase1_internal;
revoke all on function public.ai_undo_phase1_internal(uuid,uuid) from public,anon,authenticated,service_role;
alter table public.ai_action_runs add column if not exists extended_receipt jsonb;

create or replace function public.ai_extended_kind(a jsonb) returns text
language sql immutable set search_path=public,pg_temp as $$
 select case
 when a->>'module'='finance' and a->>'entity'='position' then 'position'
 when a->>'module'='finance' and a->>'entity'='recurring' then 'recurring'
 when a->>'module'='finance' and a->>'entity'='budget' then 'budget'
 when a->>'module'='workout' and a->>'entity'='exercise' then 'exercise'
 when a->>'module'='flashcards' and a->>'entity'='card' then 'card'
 when a->>'module'='learning' and a->>'entity'='topic' then 'topic'
 when a->>'module'='activities' and a->>'entity'='collection' then 'collection'
 when a->>'module'='activities' and a->>'entity'='category' then 'category'
 when a->>'module'='workout' and coalesce(a->>'entity','')='' and a->>'operation'='create' then 'workout_create'
 else null end;
$$;
revoke all on function public.ai_extended_kind(jsonb) from public,anon,authenticated,service_role;

-- Snapshot exactly the target and dependent rows, recheck ownership/collection
-- binding on every call. Called only in a transaction holding workspace and
-- (for shared records) module collection locks.
create or replace function public.ai_extended_state(wid uuid,k text,rid uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); m text; t text; cid uuid; row_data jsonb; deps jsonb:='[]'::jsonb;
begin
 m:=case when k in ('position','budget','recurring') then 'finance'
   when k in ('exercise','workout_create') then 'workout' when k='card' then 'flashcards' when k='topic' then 'learning'
   when k in ('collection','category') then 'activities' end;
 t:=case k when 'position' then 'finance_positions' when 'recurring' then 'finance_recurring' when 'budget' then 'finance_categories'
   when 'exercise' then 'workout_routines' when 'workout_create' then 'workout_routines' when 'card' then 'flashcard_decks'
   when 'topic' then 'learning_subjects' when 'collection' then 'activity_collections' when 'category' then 'activity_custom_categories' end;
 if t is null or uid is null or not public.session_mfa_satisfied() or not exists(select 1 from public.workspaces w where w.id=wid and w.user_id=uid and w.archived_at is null and m=any(w.active_modules)) then
   raise exception 'AI_ACCESS_DENIED' using errcode='42501';
 end if;
 if m<>'finance' then
   select b.collection_id into cid from public.workspace_module_bindings b where b.workspace_id=wid and b.module=m;
   if cid is null or not public.collection_write(cid) then raise exception 'AI_ACCESS_DENIED' using errcode='42501';end if;
   perform 1 from public.module_collections c where c.id=cid for update;
 end if;
 execute format('select to_jsonb(r) from public.%I r where r.id=$1 for update',t) into row_data using rid;
 if row_data is not null then
   if m='finance' and (row_data->>'workspace_id' is distinct from wid::text or row_data->>'user_id' is distinct from uid::text) then
     raise exception 'AI_ACCESS_DENIED' using errcode='42501';
   elsif m<>'finance' and row_data->>'collection_id' is distinct from cid::text then
     raise exception 'AI_ACCESS_DENIED' using errcode='42501';
   end if;
   if k='budget' then
     select coalesce(jsonb_agg(to_jsonb(x) order by x.month,x.scope),'[]') into deps from finance_budget_limits x where x.workspace_id=wid and x.user_id=uid and x.category_id=rid;
   elsif k='recurring' then
     select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') into deps from finance_transactions x where x.workspace_id=wid and x.user_id=uid and x.recurring_id=rid;
   elsif k in ('exercise','card','topic','workout_create') then
     execute format('select coalesce(jsonb_agg(to_jsonb(x) order by x.id),''[]'') from public.%I x where x.parent_id=$1',t||'_items') into deps using rid;
   elsif k='collection' then
     select coalesce(jsonb_agg(to_jsonb(x) order by x.item_id),'[]') into deps from activity_collection_items x where x.group_id=rid and x.collection_id=cid;
   elsif k='category' then
     select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') into deps from activity_items x where x.collection_id=cid and x.meta->>'customCategoryId'=rid::text;
   end if;
 end if;
 -- Bound snapshot size rather than recording arbitrarily large histories.
 if octet_length(deps::text)>500000 then raise exception 'AI_ACTION_EFFECT_TOO_LARGE';end if;
 return jsonb_build_object('row',row_data,'children',deps,'collection_id',cid);
end $$;
revoke all on function public.ai_extended_state(uuid,text,uuid) from public,anon,authenticated,service_role;

create or replace function public.ai_execute_actions(wid uuid,actions jsonb,meta jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); a jsonb; k text; op text; payload jsonb; keys text[]; required text[]; rid uuid; cid uuid; ver integer;
 before_state jsonb; after_state jsonb; old_row jsonb; answer jsonb; result jsonb; prior public.ai_action_runs; req text:=nullif(meta->>'request_id',''); run uuid:=gen_random_uuid();
 create_target boolean; child_id text; child_ver integer; child_row jsonb; child_item jsonb; module_id text; child_op text; row_limit integer; tz text;
begin
 if uid is null or not public.session_mfa_satisfied() then raise exception 'AI_ACCESS_DENIED' using errcode='42501';end if;
 if actions is null or jsonb_typeof(actions)<>'array' or jsonb_array_length(actions) not between 1 and 15 then raise exception 'INVALID_AI_ACTIONS';end if;
 if not exists(select 1 from jsonb_array_elements(actions) x where public.ai_extended_kind(x) is not null) then
   -- Existing list-item and mistake contracts have an explicit default entity.
   return public.ai_execute_actions_phase1_internal(wid,
     (select jsonb_agg(case when x->>'module'='activities' and x->>'entity'='item' then x-'entity' else x end order by ord)
      from jsonb_array_elements(actions) with ordinality e(x,ord)),meta);
 end if;
 if jsonb_array_length(actions)<>1 or coalesce(meta->>'write_mode','ask_before_write')<>'ask_before_write' then raise exception 'AI_CONFIRMATION_REQUIRED';end if;
 perform 1 from public.workspaces w where w.id=wid and w.user_id=uid and w.archived_at is null for update;
 if not found then raise exception 'AI_ACCESS_DENIED' using errcode='42501';end if;
 if req is not null and length(req) not between 8 and 128 then raise exception 'INVALID_AI_REQUEST_ID';end if;
 if req is not null then
   select * into prior from public.ai_action_runs r where r.workspace_id=wid and r.user_id=uid and r.request_id=req;
   if prior.id is not null then
     if prior.actions is distinct from actions or prior.safe_receipt is null then raise exception 'AI_REQUEST_ID_CONFLICT';end if;
     return prior.safe_receipt||jsonb_build_object('status',prior.status,'replayed',true);
   end if;
 end if;
 a:=actions->0;k:=public.ai_extended_kind(a);op:=a->>'operation';payload:=a->'payload';module_id:=a->>'module';
 if k is null or jsonb_typeof(payload) is distinct from 'object' then raise exception 'AI_ACTION_NOT_SUPPORTED';end if;
 -- Approved UI transport metadata is not an entity field.
 payload:=payload - array['write_mode','section_heading'];
 keys:=case k
 when 'position' then array['title','kind','instrument','price_source','quantity','buy_price','purchased_on','manual_price']
 when 'recurring' then array['title','kind','amount','cadence','starts_on','timezone','category_id']
 when 'budget' then array['month','amount','scope']
 when 'exercise' then array['child_id','child_version','name','sets','reps','notes','restSeconds','weightKg','isCompleted','tempo','alternative']
 when 'card' then array['child_id','child_version','front','back']
 when 'topic' then array['child_id','child_version','titles','title']
 when 'collection' then array['name','color']
 when 'category' then array['name','color','want_label','done_label']
 when 'workout_create' then array['title','day_of_week','exercises'] end;
 if payload-keys<>'{}'::jsonb or octet_length(payload::text)>150000 then raise exception 'INVALID_AI_ACTION_FIELDS';end if;
 if not (case k when 'position' then op in ('create','update','delete') when 'recurring' then op in ('create','update','pause','resume','delete')
  when 'budget' then op='budget.set' when 'exercise' then op in ('exercise.add','exercise.update','exercise.remove')
  when 'card' then op in ('card.add','card.update','card.remove') when 'topic' then op in ('topic.add','topic.update','topic.archive','topic.restore')
  when 'collection' then op in ('collection.create','collection.update','collection.archive','collection.restore')
  when 'category' then op='category.create' when 'workout_create' then op='create' else false end) then raise exception 'AI_ACTION_NOT_SUPPORTED';end if;
 create_target:=op in ('create','collection.create','category.create');
 required:=case when k='position' and create_target then array['title','kind','price_source','quantity','buy_price','purchased_on']
  when k='recurring' and create_target then array['title','kind','amount','cadence','starts_on','timezone']
  when k='budget' then array['month','amount','scope']
  when k='workout_create' then array['title','exercises']
  when k in ('category','collection') and op in ('category.create','collection.create','collection.update') then array['name']
  when op='exercise.add' then array['name','sets','reps'] when op='card.add' then array['front','back']
  when op='topic.add' then array['titles'] when op='topic.update' then array['child_id','child_version','title']
  when op in ('exercise.update','exercise.remove','card.update','card.remove','topic.archive','topic.restore') then array['child_id','child_version']
  else array[]::text[] end;
 if not (payload ?& required) then raise exception 'INVALID_AI_ACTION_FIELDS';end if;
 if op in ('delete','pause','resume','collection.archive','collection.restore') and payload<>'{}'::jsonb then raise exception 'INVALID_AI_ACTION_FIELDS';end if;
 if op in ('exercise.remove','card.remove','topic.archive','topic.restore') and payload-array['child_id','child_version']<>'{}'::jsonb then raise exception 'INVALID_AI_ACTION_FIELDS';end if;
 rid:=nullif(a->>'target_id','')::uuid;if create_target and rid is null then rid:=gen_random_uuid();end if;
 if rid is null then raise exception 'AI_ACTION_TARGET_REQUIRED';end if;
 before_state:=public.ai_extended_state(wid,k,rid);old_row:=before_state->'row';cid:=nullif(before_state->>'collection_id','')::uuid;
 if create_target then
   if old_row<>'null'::jsonb or a ? 'expected_version' then raise exception 'SHARING_CONFLICT';end if;
 else
   if old_row='null'::jsonb or old_row->>'deleted_at' is not null or jsonb_typeof(a->'expected_version') is distinct from 'number' then raise exception 'SHARING_CONFLICT';end if;
   ver:=(a->>'expected_version')::integer;
   if ver<1 or ver is distinct from (old_row->>case when k='budget' then 'budget_version' else 'version' end)::integer then raise exception 'SHARING_CONFLICT';end if;
 end if;
 if k='position' then
   answer:=public.finance_mutate(wid,'position',op,rid,payload,ver);
 elsif k='budget' then
   if jsonb_typeof(payload->'amount') not in ('number','null') or jsonb_typeof(payload->'month')<>'string' then raise exception 'INVALID_AI_ACTION_FIELDS';end if;
   answer:=public.finance_budget_set(wid,rid,(payload->>'month')::date,(payload->>'amount')::numeric,payload->>'scope',ver);
 elsif k='recurring' then
   -- The canonical RPC materializes every due schedule. Do not implicitly touch
   -- unrelated finances or execute unbounded historic backfill as an AI side effect.
   if exists(select 1 from finance_recurring r where r.workspace_id=wid and r.user_id=uid and r.active and r.deleted_at is null and public.finance_occurrence(r.starts_on,r.cadence,r.next_index)<=(now() at time zone r.timezone)::date) then raise exception 'AI_RECURRING_PENDING_MATERIALIZATION';end if;
   tz:=coalesce(payload->>'timezone',old_row->>'timezone');
   if payload?'starts_on' and (payload->>'starts_on')::date<(now() at time zone tz)::date then raise exception 'AI_RECURRING_BACKFILL_REQUIRES_MANUAL';end if;
   answer:=public.finance_schedule_mutate(wid,op,rid,payload,ver);
 elsif k='collection' or k='category' then
   answer:=public.activity_library_mutate(wid,op,rid,payload,ver);
 elsif k='workout_create' then
   if jsonb_typeof(payload->'exercises') is distinct from 'array' or jsonb_array_length(payload->'exercises') not between 1 and 100 or coalesce(length(btrim(payload->>'title')),0) not between 1 and 160 then raise exception 'INVALID_AI_ACTION_FIELDS';end if;
   insert into workout_routines(id,user_id,workspace_id,collection_id,title,day_of_week)
   values(rid,uid,wid,cid,btrim(payload->>'title'),payload->>'day_of_week');
   for child_item in select value from jsonb_array_elements(payload->'exercises') loop
     if jsonb_typeof(child_item)<>'object' or child_item-array['id','name','sets','reps','notes','restSeconds','weightKg','tempo','alternative','isCompleted']<>'{}'::jsonb or not (child_item ?& array['name','sets','reps']) or coalesce(length(btrim(child_item->>'name')),0) not between 1 and 160 or (child_item->>'sets')::integer not between 1 and 99 or coalesce(length(btrim(child_item->>'reps')),0) not between 1 and 80 or (child_item->>'restSeconds')::integer not between 0 and 3600 or (child_item->>'weightKg')::numeric not between 0 and 1000 then raise exception 'INVALID_AI_ACTION_FIELDS';end if;
     answer:=public.mutate_collection_item(cid,rid,'workout','add',child_item||jsonb_build_object('id',gen_random_uuid()::text,'isCompleted',false),null);
   end loop;
 else
   child_id:=payload->>'child_id';child_ver:=(payload->>'child_version')::integer;
   if op not like '%.add' then
     select x into child_row from jsonb_array_elements(before_state->'children') x where x->>'id'=child_id;
     if child_row is null or child_ver is distinct from (child_row->>'version')::integer then raise exception 'SHARING_CONFLICT';end if;
   end if;
   if k='topic' then
     answer:=public.learning_mutate(wid,op,rid,child_id,payload-array['child_id','child_version'],child_ver);
   else
     child_op:=case when op like '%.add' then 'add' when op like '%.update' then 'update' else 'delete' end;
     child_item:=payload-array['child_id','child_version'];
     if k='card' and child_op<>'delete' then
       if child_item='{}'::jsonb or (child_item?'front' and (jsonb_typeof(child_item->'front')<>'string' or length(btrim(child_item->>'front')) not between 1 and 10000)) or (child_item?'back' and (jsonb_typeof(child_item->'back')<>'string' or length(btrim(child_item->>'back')) not between 1 and 10000)) then raise exception 'INVALID_AI_ACTION_FIELDS';end if;
     elsif k='exercise' and child_op<>'delete' then
       if child_item='{}'::jsonb or (child_item?'name' and coalesce(length(btrim(child_item->>'name')),0) not between 1 and 160) or (child_item?'reps' and coalesce(length(btrim(child_item->>'reps')),0) not between 1 and 80) or (child_item?'sets' and (child_item->>'sets')::integer not between 1 and 99) or (child_item->>'restSeconds')::integer not between 0 and 3600 or (child_item->>'weightKg')::numeric not between 0 and 1000 then raise exception 'INVALID_AI_ACTION_FIELDS';end if;
     end if;
     if child_op='add' then child_id:=gen_random_uuid()::text;if k='exercise' then child_item:=child_item||jsonb_build_object('isCompleted',false);end if;end if;
     answer:=public.mutate_collection_item(cid,rid,module_id,child_op,child_item||jsonb_build_object('id',child_id),child_ver);
   end if;
 end if;
 after_state:=public.ai_extended_state(wid,k,rid);
 if after_state=before_state or (after_state->'row'='null'::jsonb and not (k='position' and op='delete')) then raise exception 'AI_ACTION_EFFECT_NOT_VERIFIED';end if;
 result:=jsonb_build_object('run_id',run,'status','applied','applied_count',1,'results',jsonb_build_array(jsonb_build_object('module',module_id,'operation',op,'id',rid,'record',answer)),'created_at',clock_timestamp());
 insert into public.ai_action_runs(id,workspace_id,user_id,prompt,provider,model,write_mode,status,actions,before_snapshots,after_snapshots,request_id,safe_receipt,extended_receipt)
 values(run,wid,uid,left(coalesce(meta->>'prompt',''),10000),case when meta->>'provider' in ('gemini','openai','anthropic') then meta->>'provider' else 'local' end,left(coalesce(meta->>'model',''),120),'ask_before_write','applied',actions,jsonb_build_array(before_state),jsonb_build_array(after_state),req,result,jsonb_build_object('kind',k,'id',rid,'before',before_state,'after',after_state));
 return result;
end $$;
revoke all on function public.ai_execute_actions(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.ai_execute_actions(uuid,jsonb,jsonb) to authenticated,service_role;

create or replace function public.ai_undo_action_run(wid uuid,run_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); run_row public.ai_action_runs; k text; rid uuid; before_state jsonb; after_state jsonb; actual jsonb; old_row jsonb; old_child jsonb; dep jsonb; t text; cid uuid; prev_trash text;
 cols text; vals text; changes text; cmp jsonb; child_cmp jsonb;
begin
 if uid is null or not public.session_mfa_satisfied() then raise exception 'AI_ACCESS_DENIED' using errcode='42501';end if;
 perform 1 from public.workspaces w where w.id=wid and w.user_id=uid and w.archived_at is null for update;
 if not found then raise exception 'AI_ACCESS_DENIED' using errcode='42501';end if;
 select * into run_row from public.ai_action_runs r where r.id=run_id and r.workspace_id=wid and r.user_id=uid for update;
 if run_row.id is null then raise exception 'AI_RUN_NOT_FOUND';end if;
 if run_row.extended_receipt is null then return public.ai_undo_phase1_internal(wid,run_id);end if;
 if run_row.status<>'applied' then raise exception 'AI_RUN_ALREADY_UNDONE';end if;
 k:=run_row.extended_receipt->>'kind';rid:=(run_row.extended_receipt->>'id')::uuid;
 before_state:=run_row.extended_receipt->'before';after_state:=run_row.extended_receipt->'after';old_row:=before_state->'row';
 actual:=public.ai_extended_state(wid,k,rid);
 if actual is distinct from after_state then raise exception 'AI_UNDO_CONFLICT';end if;
 cid:=nullif(actual->>'collection_id','')::uuid;
 if k='budget' then
   delete from finance_budget_limits x where x.workspace_id=wid and x.user_id=uid and x.category_id=rid;
   insert into finance_budget_limits select * from jsonb_populate_recordset(null::finance_budget_limits,before_state->'children');
   update finance_categories set budget_version=budget_version+1 where id=rid;
 elsif k in ('exercise','card','topic') then
   t:=case k when 'exercise' then 'workout_routines_items' when 'card' then 'flashcard_decks_items' else 'learning_subjects_items' end;
   execute format('delete from public.%I x where x.parent_id=$1 and not exists(select 1 from jsonb_array_elements($2) j where j->>''id''=x.id)',t) using rid,before_state->'children';
   for dep in select value from jsonb_array_elements(before_state->'children') loop
     execute format('select to_jsonb(x) from public.%I x where x.parent_id=$1 and x.id=$2',t) into old_child using rid,dep->>'id';
     if old_child is null then
       execute format('insert into public.%I select * from jsonb_populate_record(null::public.%I,$1)',t,t) using dep||jsonb_build_object('version',(dep->>'version')::integer+1);
     elsif old_child is distinct from dep then
       execute format('update public.%I x set data=$1,position=$2,version=x.version+1 where x.parent_id=$3 and x.id=$4',t) using dep->'data',(dep->>'position')::integer,rid,dep->>'id';
     end if;
   end loop;
 elsif k='workout_create' then
   prev_trash:=coalesce(current_setting('app.trash_write',true),'off');perform set_config('app.trash_write','on',true);
   update workout_routines set deleted_at=clock_timestamp(),deleted_by=uid where id=rid and collection_id=cid and deleted_at is null;
   perform set_config('app.trash_write',prev_trash,true);
 elsif k in ('position','recurring','collection','category') then
   t:=case k when 'position' then 'finance_positions' when 'recurring' then 'finance_recurring' when 'collection' then 'activity_collections' else 'activity_custom_categories' end;
   if k='recurring' then
     delete from finance_transactions x where x.workspace_id=wid and x.user_id=uid and x.recurring_id=rid and not exists(select 1 from jsonb_array_elements(before_state->'children') j where j->>'id'=x.id::text);
   end if;
   if old_row='null'::jsonb then
     if k in ('category','collection') and jsonb_array_length(actual->'children')>0 then raise exception 'AI_UNDO_CONFLICT';end if;
     execute format('delete from public.%I where id=$1',t) using rid;
   else
     select string_agg(quote_ident(a.attname),',' order by a.attnum),string_agg(format('x.%I',a.attname),',' order by a.attnum),
       string_agg(format('%I=x.%I',a.attname,a.attname),',' order by a.attnum) filter(where a.attname not in ('id','collection_id','workspace_id','user_id','version','created_at','updated_at'))
       into cols,vals,changes from pg_attribute a where a.attrelid=to_regclass('public.'||t) and a.attnum>0 and not a.attisdropped and a.attgenerated='' and a.attidentity='';
     if actual->'row'='null'::jsonb then
       if k<>'position' then raise exception 'AI_UNDO_UNSUPPORTED';end if;
       execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I,$1) x',t,cols,vals,t) using old_row||jsonb_build_object('version',(old_row->>'version')::integer+1);
     else
       execute format('update public.%I r set %s,version=r.version+1 from jsonb_populate_record(null::public.%I,$1) x where r.id=$2',t,changes,t) using old_row,rid;
     end if;
   end if;
   if k in ('collection','category') then perform public.sharing_notify('collection:'||cid::text||':'||(select c.epoch from module_collections c where c.id=cid)::text,jsonb_build_object('table','activity_items','id',rid,'operation','UPDATE'));end if;
 else raise exception 'AI_UNDO_UNSUPPORTED';end if;
 actual:=public.ai_extended_state(wid,k,rid);
 if k='workout_create' then
   if actual->'row'='null'::jsonb or actual->'row'->>'deleted_at' is null then raise exception 'AI_UNDO_EFFECT_NOT_VERIFIED';end if;
 elsif k in ('exercise','card','topic') then
   select coalesce(jsonb_agg(x-'version' order by x->>'id'),'[]') into cmp from jsonb_array_elements(actual->'children') x;
   select coalesce(jsonb_agg(x-'version' order by x->>'id'),'[]') into child_cmp from jsonb_array_elements(before_state->'children') x;
   if cmp is distinct from child_cmp or (actual->'row')-array['version','updated_at','topics','cards','exercises'] is distinct from old_row-array['version','updated_at','topics','cards','exercises'] then raise exception 'AI_UNDO_EFFECT_NOT_VERIFIED';end if;
 else
   if (case when old_row='null'::jsonb then actual->'row' is distinct from old_row else (actual->'row')-array['version','budget_version','updated_at'] is distinct from old_row-array['version','budget_version','updated_at'] end) or actual->'children' is distinct from before_state->'children' then raise exception 'AI_UNDO_EFFECT_NOT_VERIFIED';end if;
 end if;
 update public.ai_action_runs set status='undone',undone_at=clock_timestamp() where id=run_id;
 return jsonb_build_object('run_id',run_id,'status','undone','restored_count',1,'undone_at',clock_timestamp());
end $$;
revoke all on function public.ai_undo_action_run(uuid,uuid) from public,anon;
grant execute on function public.ai_undo_action_run(uuid,uuid) to authenticated,service_role;

-- Typed, bounded read-only lookup for entities absent from the generic search.
-- No schema/table name supplied by a model is interpolated.
create or replace function public.ai_find_entities(wid uuid,module_name text,entity_name text,query_text text,limit_count integer default 10)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();t text;cid uuid;label text;extra text:='';result jsonb;
begin
 if uid is null or not public.session_mfa_satisfied() or not exists(select 1 from workspaces w where w.id=wid and w.user_id=uid and w.archived_at is null and (module_name=any(w.active_modules) or (module_name='calendar' and 'tasks'=any(w.active_modules)))) then raise exception 'AI_ACCESS_DENIED' using errcode='42501';end if;
 if length(trim(coalesce(query_text,''))) not between 1 and 120 or limit_count not between 1 and 15 then raise exception 'INVALID_AI_QUERY';end if;
 t:=case when module_name='finance' and entity_name='position' then 'finance_positions'
  when module_name='finance' and entity_name='recurring' then 'finance_recurring'
  when module_name='finance' and entity_name='budget' then 'finance_categories'
  when module_name='activities' and entity_name='collection' then 'activity_collections'
  when module_name='activities' and entity_name='category' then 'activity_custom_categories'
  when module_name='calendar' and entity_name='block' then 'work_blocks' end;
 if t is null then raise exception 'AI_ACTION_NOT_SUPPORTED';end if;
 label:=case when t in ('finance_categories','activity_collections','activity_custom_categories') then 'name' else 'title' end;
 if t in ('finance_recurring','work_blocks') then extra:=' and r.deleted_at is null';end if;
 if module_name='activities' then
   select b.collection_id into cid from workspace_module_bindings b where b.workspace_id=wid and b.module='activities';
   if cid is null or not public.collection_access(cid) then raise exception 'AI_ACCESS_DENIED' using errcode='42501';end if;
   execute format('select coalesce(jsonb_agg(to_jsonb(s)-array[''workspace_id'',''user_id'',''collection_id'',''created_by'']),''[]'') from (select r.* from public.%I r where r.collection_id=$1 and strpos(lower(r.%I),lower($2))>0 order by r.%I,r.id limit $3)s',t,label,label) into result using cid,trim(query_text),limit_count;
 else
   execute format('select coalesce(jsonb_agg(to_jsonb(s)-array[''workspace_id'',''user_id'',''collection_id'',''created_by'']),''[]'') from (select r.* from public.%I r where r.workspace_id=$1 and r.user_id=$2 and strpos(lower(r.%I),lower($3))>0 %s order by r.%I,r.id limit $4)s',t,label,extra,label) into result using wid,uid,trim(query_text),limit_count;
 end if;
 return jsonb_build_object('module',module_name,'entity',entity_name,'items',result);
end $$;
revoke all on function public.ai_find_entities(uuid,text,text,text,integer) from public,anon;
grant execute on function public.ai_find_entities(uuid,text,text,text,integer) to authenticated,service_role;
-- Do not advertise disabled, inaccessible or read-only collections as writable.
alter function public.ai_workspace_digest(uuid,jsonb) rename to ai_workspace_digest_phase1_internal;
revoke all on function public.ai_workspace_digest_phase1_internal(uuid,jsonb) from public,anon,authenticated,service_role;
create or replace function public.ai_workspace_digest(wid uuid,options jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare digest jsonb;ws public.workspaces; readable text[]; writable text[];
begin
 digest:=public.ai_workspace_digest_phase1_internal(wid,options);
 select * into ws from public.workspaces w where w.id=wid and w.user_id=auth.uid() and w.archived_at is null;
 if ws.id is null then raise exception 'AI_ACCESS_DENIED' using errcode='42501';end if;
 select coalesce(array_agg(b.module order by b.module),'{}') into readable from workspace_module_bindings b where b.workspace_id=wid and b.module not in ('secure') and (b.module=any(ws.active_modules) or (b.module='quick' and 'plans'=any(ws.active_modules))) and public.collection_access(b.collection_id);
 select coalesce(array_agg(b.module order by b.module),'{}') into writable from workspace_module_bindings b where b.workspace_id=wid and b.module not in ('secure','pomodoro') and (b.module=any(ws.active_modules) or (b.module='quick' and 'plans'=any(ws.active_modules))) and public.collection_write(b.collection_id);
 if 'tasks'=any(ws.active_modules) then readable:=array_append(readable,'tasks');writable:=array_append(writable,'tasks');end if;
 if 'finance'=any(ws.active_modules) then readable:=array_append(readable,'finance');writable:=array_append(writable,'finance');end if;
 return jsonb_set(jsonb_set(digest,'{workspace,active_modules}',to_jsonb(readable)), '{workspace,writable_modules}',to_jsonb(writable));
end $$;
revoke all on function public.ai_workspace_digest(uuid,jsonb) from public,anon;
grant execute on function public.ai_workspace_digest(uuid,jsonb) to authenticated,service_role;
notify pgrst,'reload schema';
commit;

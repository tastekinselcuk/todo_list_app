begin;
-- Keep the previously deployed implementation private. All callers must use the
-- validated, transactionally idempotent entry point below.
alter function public.ai_execute_actions(uuid, jsonb, jsonb) rename to ai_execute_actions_legacy_internal;
revoke all on function public.ai_execute_actions_legacy_internal(uuid, jsonb, jsonb) from public, anon, authenticated, service_role;
alter table public.ai_action_runs add column if not exists safe_receipt jsonb;
alter table public.ai_action_runs add column if not exists undo_guard jsonb;

-- Restrict row inspection to the exact tables used by the execution contract.
-- This is only invoked by the security-definer entry points, never by clients.
create or replace function public.ai_checked_snapshot(wid uuid, tbl text, rid uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid := auth.uid();
  row_data jsonb;
  mod_name text;
  child_data jsonb := '[]'::jsonb;
begin
  mod_name := case tbl
    when 'todos' then 'detailed' when 'categories' then 'detailed'
    when 'plans' then 'plans' when 'quick_notes' then 'quick'
    when 'periodic_tasks' then 'periodic' when 'code_snippets' then 'code'
    when 'activity_items' then 'activities' when 'learning_subjects' then 'learning'
    when 'flashcard_decks' then 'flashcards' when 'workout_routines' then 'workout'
    when 'learning_mistakes' then 'learning' when 'finance_transactions' then 'finance'
    when 'work_tasks' then 'tasks' when 'work_blocks' then 'calendar' else null end;
  if mod_name is null then raise exception 'AI_ACTION_NOT_SUPPORTED'; end if;
  execute format('select to_jsonb(r) from public.%I r where r.id=$1 for update',tbl)
    into row_data using rid;
  if row_data is not null then
    if tbl in ('work_tasks','work_blocks','finance_transactions','learning_mistakes') then
      if row_data->>'workspace_id' is distinct from wid::text or row_data->>'user_id' is distinct from uid::text then
        raise exception 'AI_ACCESS_DENIED' using errcode='42501';
      end if;
    elsif not exists (
      select 1 from public.workspace_module_bindings b
      where b.workspace_id=wid and b.module=mod_name and b.collection_id=(row_data->>'collection_id')::uuid
        and public.collection_write(b.collection_id)
    ) then
      raise exception 'AI_ACCESS_DENIED' using errcode='42501';
    end if;
    -- Child-only changes must also invalidate the undo. Collection mutations
    -- lock the parent collection, so the enclosing transaction holds it first.
    case tbl
      when 'flashcard_decks' then
        select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]') into child_data from public.flashcard_decks_items i where i.parent_id=rid;
      when 'workout_routines' then
        select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]') into child_data from public.workout_routines_items i where i.parent_id=rid;
      when 'learning_subjects' then
        select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]') into child_data from public.learning_subjects_items i where i.parent_id=rid;
      when 'activity_items' then
        select coalesce(jsonb_agg(to_jsonb(i) order by i.group_id),'[]') into child_data from public.activity_collection_items i where i.item_id=rid;
      when 'categories' then
        select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]') into child_data from public.todos i where i.category_id=rid;
      when 'work_tasks' then
        select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]') into child_data from public.work_blocks i where i.task_id=rid;
      else null;
    end case;
  end if;
  return jsonb_build_object('row',row_data,'children',child_data);
end $$;
revoke all on function public.ai_checked_snapshot(uuid,text,uuid) from public,anon,authenticated,service_role;

create or replace function public.ai_execute_actions(wid uuid, actions jsonb, meta jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid := auth.uid();
  ws public.workspaces;
  req text := nullif(meta->>'request_id','');
  prior public.ai_action_runs;
  act jsonb;
  mod_name text;
  op_name text;
  entity_name text;
  tbl text;
  rid uuid;
  payload jsonb;
  before_data jsonb;
  prepared jsonb := '[]'::jsonb;
  seen text[] := '{}';
  is_create boolean;
  res jsonb;
  run_id uuid;
  run_row public.ai_action_runs;
  snap jsonb;
  after_data jsonb;
  guards jsonb := '[]'::jsonb;
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AI_ACCESS_DENIED' using errcode='42501'; end if;
  select * into ws from public.workspaces where id=wid and user_id=uid and archived_at is null for update;
  if ws.id is null then raise exception 'AI_ACCESS_DENIED' using errcode='42501'; end if;
  if actions is null or jsonb_typeof(actions)<>'array' or jsonb_array_length(actions) not between 1 and 15 then raise exception 'INVALID_AI_ACTIONS'; end if;
  if req is not null and length(req) not between 8 and 128 then raise exception 'INVALID_AI_REQUEST_ID'; end if;
  -- Workspace row lock serializes equal request IDs and their writes, including
  -- the receipt insertion. Same ID/different payload is a conflict, never a retry.
  if req is not null then
    select * into prior from public.ai_action_runs r where r.workspace_id=wid and r.user_id=uid and r.request_id=req;
    if prior.id is not null then
      if prior.actions is distinct from actions or prior.safe_receipt is null then raise exception 'AI_REQUEST_ID_CONFLICT'; end if;
      return prior.safe_receipt || jsonb_build_object('status',prior.status,'replayed',true);
    end if;
  end if;
  perform public.ensure_module_bindings(wid);
  perform 1 from public.module_collections c
    join public.workspace_module_bindings b on b.collection_id=c.id
    where b.workspace_id=wid order by c.id for update of c;

  for act in select value from jsonb_array_elements(actions) loop
    if jsonb_typeof(act)<>'object' or jsonb_typeof(act->'payload') is distinct from 'object' then raise exception 'INVALID_AI_ACTIONS'; end if;
    mod_name := act->>'module'; op_name := act->>'operation'; entity_name := coalesce(act->>'entity',''); payload := act->'payload';
    if mod_name in ('secure','secure_notes','vault') then raise exception 'AI_SECURE_MODULE_FORBIDDEN' using errcode='42501'; end if;
    if mod_name is null or op_name is null or not (mod_name=any(ws.active_modules)
         or (mod_name='quick' and 'plans'=any(ws.active_modules))
         or (mod_name='calendar' and 'tasks'=any(ws.active_modules))) then
      raise exception 'AI_ACTION_NOT_SUPPORTED';
    end if;
    -- Exact operation/entity contracts. Dotted operations targeting collections
    -- or learning topics are deliberately not forwarded to the general RPC.
    tbl := case mod_name
      when 'plans' then case when entity_name='' and op_name in ('create','update','notes','append','prepend','insert_section','complete','toggle','delete') and coalesce(payload->>'source','plans')='plans' then 'plans' end
      when 'quick' then case when entity_name='' and op_name in ('update','notes','append','prepend','insert_section','complete','toggle','delete') then 'quick_notes' end
      when 'detailed' then case when entity_name='category' and op_name in ('create','update') then 'categories'
        when entity_name in ('','note') and op_name in ('create','update','append','prepend','insert_section','complete','toggle','delete') then 'todos' end
      when 'tasks' then case when entity_name='' and op_name in ('create','update','append','prepend','insert_section','complete','delete') then 'work_tasks' end
      when 'calendar' then case when entity_name='' and op_name in ('create','update','delete') then 'work_blocks' end
      when 'periodic' then case when entity_name='' and op_name in ('create','update','notes','append','prepend','insert_section','toggle','delete') then 'periodic_tasks' end
      when 'code' then case when entity_name='' and op_name in ('create','update','append','prepend','delete') then 'code_snippets' end
      when 'activities' then case when entity_name='' and op_name in ('create','update','notes','append','prepend','insert_section','item.add','item.notes','item.status') then 'activity_items' end
      when 'finance' then case when entity_name in ('','transaction') and op_name in ('create','update','delete')
          and not exists(select 1 from jsonb_object_keys(payload) k where k not in
          ('title','kind','category','category_id','amount','occurred_on','note','id','write_mode','section_heading')) then 'finance_transactions' end
      when 'learning' then case when entity_name in ('','mistake') and op_name in ('mistake.create','mistake.update','mistake.archive') then 'learning_mistakes'
          when entity_name='' and op_name in ('create','update','subject.create','subject.update') then 'learning_subjects' end
      when 'flashcards' then case when entity_name='' and op_name in ('create','update') then 'flashcard_decks' end
      when 'workout' then case when entity_name='' and op_name in ('create','update') then 'workout_routines' end
      else null end;
    if tbl is null or (tbl='flashcard_decks' and payload ? 'card_patch')
      or (tbl='workout_routines' and payload ? 'exercise_patch')
      or (tbl='work_tasks' and payload ? 'checklist_append') then raise exception 'AI_ACTION_NOT_SUPPORTED'; end if;
    is_create := op_name in ('create','item.add','subject.create','mistake.create');
    if jsonb_array_length(actions)>1 and (mod_name in ('finance','calendar') or op_name in ('delete','mistake.archive')) then
      raise exception 'AI_CONFIRMATION_REQUIRED';
    end if;
    if meta->>'write_mode'='auto_apply' and (
      meta->>'request_mode' is distinct from 'write' or not is_create
      or jsonb_array_length(actions)<>1 or mod_name in ('finance','calendar')
    ) then raise exception 'AI_CONFIRMATION_REQUIRED'; end if;
    rid := nullif(act->>'target_id','')::uuid;
    if rid is null and is_create then rid := gen_random_uuid(); end if;
    if rid is null or (payload ? 'id' and payload->>'id' is distinct from rid::text) then raise exception 'AI_ACTION_TARGET_REQUIRED'; end if;
    if (tbl||':'||rid::text)=any(seen) then raise exception 'AI_DUPLICATE_TARGET'; end if;
    seen := array_append(seen,tbl||':'||rid::text);
    before_data := public.ai_checked_snapshot(wid,tbl,rid)->'row';
    if is_create then
      if before_data <> 'null'::jsonb then raise exception 'SHARING_CONFLICT'; end if;
    else
      if before_data is null or before_data='null'::jsonb or before_data->>'deleted_at' is not null
          or jsonb_typeof(act->'expected_version') is distinct from 'number'
          or (act->>'expected_version')::integer is distinct from (before_data->>'version')::integer then
        raise exception 'SHARING_CONFLICT';
      end if;
    end if;
    if tbl='learning_mistakes' then
      -- Avoid hidden creation of topics/subjects by the legacy executor.
      if is_create and (nullif(payload->>'subject_id','') is null or nullif(payload->>'topic_id','') is null) then
        raise exception 'AI_ACTION_TARGET_REQUIRED';
      end if;
      if not exists(select 1 from public.learning_progress p where p.user_id=uid
         and p.subject_id=coalesce(nullif(payload->>'subject_id',''),before_data->>'subject_id')::uuid
         and p.topic_id=coalesce(nullif(payload->>'topic_id',''),before_data->>'topic_id')) then
        raise exception 'AI_ACTION_NOT_SUPPORTED';
      end if;
      if not is_create and ((payload ? 'subject_id' and payload->>'subject_id' is distinct from before_data->>'subject_id')
         or (payload ? 'topic_id' and payload->>'topic_id' is distinct from before_data->>'topic_id')) then
        raise exception 'AI_ACTION_TARGET_REQUIRED';
      end if;
    end if;
    -- Existing child mutations require a complete child-level undo contract.
    if not is_create and ((tbl='flashcard_decks' and jsonb_typeof(payload->'cards')='array' and jsonb_array_length(payload->'cards')>0)
        or (tbl='workout_routines' and jsonb_typeof(payload->'exercises')='array' and jsonb_array_length(payload->'exercises')>0)) then
      raise exception 'AI_ACTION_NOT_SUPPORTED';
    end if;
    if op_name='complete' then
      op_name := 'update';
      payload := payload || case when mod_name='tasks' then jsonb_build_object('status','done') else jsonb_build_object('completed',true) end;
    end if;
    if op_name='delete' and mod_name<>'finance' then op_name := 'move'; end if;
    prepared := prepared || jsonb_build_array(act || jsonb_build_object('target_id',rid,'operation',op_name,'payload',payload));
  end loop;

  res := public.ai_execute_actions_legacy_internal(wid,prepared,meta - 'run_id');
  run_id := (res->>'run_id')::uuid;
  select * into run_row from public.ai_action_runs r where r.id=run_id;
  for snap in select value from jsonb_array_elements(run_row.before_snapshots) loop
    after_data := public.ai_checked_snapshot(wid,snap->>'table',(snap->>'id')::uuid);
    if after_data->'row'='null'::jsonb and (not coalesce((snap->>'existed')::boolean,false) or snap->>'table'<>'finance_transactions') then
      raise exception 'AI_ACTION_EFFECT_NOT_VERIFIED';
    end if;
    guards := guards || jsonb_build_array(jsonb_build_object('table',snap->>'table','id',snap->>'id','after',after_data));
  end loop;
  update public.ai_action_runs r set request_id=req, actions=ai_execute_actions.actions, safe_receipt=res, undo_guard=guards where r.id=run_id;
  return res;
end $$;
revoke all on function public.ai_execute_actions(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.ai_execute_actions(uuid,jsonb,jsonb) to authenticated,service_role;

-- Deny old runs without verified after snapshots; they may contain unsupported
-- aliases or incomplete rollback records. Never claim success without a match.
create or replace function public.ai_undo_action_run(wid uuid, run_id uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  uid uuid:=auth.uid();
  run_rec public.ai_action_runs;
  snap jsonb;
  guard jsonb;
  actual jsonb;
  prev_row jsonb;
  tbl text;
  rid uuid;
  idx int;
  restored_count int:=0;
  cols text;
  vals text;
  assignments text;
  prev_trash text;
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AI_ACCESS_DENIED' using errcode='42501'; end if;
  perform 1 from public.workspaces w where w.id=wid and w.user_id=uid and w.archived_at is null for update;
  if not found then raise exception 'AI_ACCESS_DENIED' using errcode='42501'; end if;
  select * into run_rec from public.ai_action_runs r where r.id=run_id and r.workspace_id=wid and r.user_id=uid for update;
  if run_rec.id is null then raise exception 'AI_RUN_NOT_FOUND'; end if;
  if run_rec.status<>'applied' then raise exception 'AI_RUN_ALREADY_UNDONE'; end if;
  if run_rec.undo_guard is null or jsonb_array_length(run_rec.undo_guard)<>jsonb_array_length(run_rec.before_snapshots) then
    raise exception 'AI_UNDO_UNSUPPORTED_LEGACY';
  end if;
  perform 1 from public.module_collections c join public.workspace_module_bindings b on b.collection_id=c.id
    where b.workspace_id=wid order by c.id for update of c;
  -- All postconditions checked before any restore; changed/deleted/rebound
  -- records or dependent rows make the entire undo fail atomically.
  for guard in select value from jsonb_array_elements(run_rec.undo_guard) loop
    actual := public.ai_checked_snapshot(wid,guard->>'table',(guard->>'id')::uuid);
    if actual is distinct from guard->'after' then raise exception 'AI_UNDO_CONFLICT'; end if;
  end loop;
  prev_trash := coalesce(current_setting('app.trash_write',true),'off');
  perform set_config('app.trash_write','on',true);
  for idx in reverse jsonb_array_length(run_rec.before_snapshots)-1 .. 0 loop
    snap := run_rec.before_snapshots->idx;
    guard := run_rec.undo_guard->idx;
    tbl := snap->>'table'; rid := (snap->>'id')::uuid; prev_row := snap->'row';
    if not coalesce((snap->>'existed')::boolean,false) then
      if tbl='finance_transactions' then
        delete from public.finance_transactions f where f.id=rid and f.workspace_id=wid and f.user_id=uid;
      elsif tbl='categories' then
        if exists(select 1 from public.todos t where t.category_id=rid) or
           (select count(*) from public.categories c where c.collection_id=(select c2.collection_id from public.categories c2 where c2.id=rid))<=1 then
          raise exception 'AI_UNDO_CONFLICT';
        end if;
        delete from public.categories c where c.id=rid;
      elsif tbl in ('work_tasks','work_blocks','learning_mistakes') then
        execute format('update public.%I set deleted_at=clock_timestamp(),version=version+1 where id=$1 and deleted_at is null',tbl) using rid;
      else
        execute format('update public.%I set deleted_at=clock_timestamp(),deleted_by=$1 where id=$2 and deleted_at is null',tbl) using uid,rid;
      end if;
      actual := public.ai_checked_snapshot(wid,tbl,rid)->'row';
      if (tbl in ('finance_transactions','categories') and actual<>'null'::jsonb)
        or (tbl not in ('finance_transactions','categories') and (actual='null'::jsonb or actual->>'deleted_at' is null)) then
        raise exception 'AI_UNDO_EFFECT_NOT_VERIFIED';
      end if;
    else
      -- Restore all of the mutable row, not a hand-maintained subset that can
      -- silently lose fields. Identity columns and monotonic versions are not
      -- rolled back; generated columns are never assigned.
      select string_agg(quote_ident(a.attname),',' order by a.attnum),
        string_agg(format('x.%I',a.attname),',' order by a.attnum),
        string_agg(format('%I=x.%I',a.attname,a.attname),',' order by a.attnum)
          filter (where a.attname not in ('id','collection_id','workspace_id','user_id','created_by','created_at','version','updated_at'))
      into cols,vals,assignments
      from pg_attribute a where a.attrelid=to_regclass('public.'||tbl) and a.attnum>0 and not a.attisdropped and a.attgenerated='' and a.attidentity='';
      if guard->'after'->'row'='null'::jsonb then
        if tbl<>'finance_transactions' then raise exception 'AI_UNDO_UNSUPPORTED'; end if;
        execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I,$1) x',tbl,cols,vals,tbl)
          using prev_row || jsonb_build_object('version',(prev_row->>'version')::integer+1);
      else
        if exists(select 1 from pg_attribute where attrelid=to_regclass('public.'||tbl) and attname='version' and not attisdropped) then
          assignments := assignments || ',version=r.version+1';
        end if;
        if exists(select 1 from pg_attribute where attrelid=to_regclass('public.'||tbl) and attname='updated_at' and not attisdropped) then
          assignments := assignments || ',updated_at=clock_timestamp()';
        end if;
        execute format('update public.%I r set %s from jsonb_populate_record(null::public.%I,$1) x where r.id=$2',tbl,assignments,tbl) using prev_row,rid;
      end if;
      actual := public.ai_checked_snapshot(wid,tbl,rid)->'row';
      if actual - array['version','updated_at'] is distinct from prev_row - array['version','updated_at'] then
        raise exception 'AI_UNDO_EFFECT_NOT_VERIFIED';
      end if;
    end if;
    restored_count:=restored_count+1;
  end loop;
  perform set_config('app.trash_write',prev_trash,true);
  update public.ai_action_runs r set status='undone',undone_at=clock_timestamp() where r.id=run_id;
  return jsonb_build_object('run_id',run_id,'status','undone','restored_count',restored_count,'undone_at',clock_timestamp());
end $$;
revoke all on function public.ai_undo_action_run(uuid,uuid) from public,anon;
grant execute on function public.ai_undo_action_run(uuid,uuid) to authenticated,service_role;

notify pgrst, 'reload schema';
commit;

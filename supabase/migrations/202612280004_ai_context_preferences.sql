begin;
-- No historic conversation text or raw records are persisted here. Only
-- two explicitly chosen, typed preferences for the owner's workspace.
create table private.ai_workspace_preferences (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  report_destination text not null check (report_destination in ('auto','detailed')),
  answer_style text not null check (answer_style in ('auto','concise','detailed'))
);
revoke all on private.ai_workspace_preferences from public,anon,authenticated,service_role;
alter table private.ai_workspace_preferences enable row level security;

create or replace function public.ai_workspace_access(wid uuid) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare ws public.workspaces; readable text[]; writable text[]; prefs jsonb;
begin
 if auth.uid() is null or not public.session_mfa_satisfied() then raise exception 'AI_ACCESS_DENIED' using errcode='42501';end if;
 select * into ws from public.workspaces w where w.id=wid and w.user_id=auth.uid() and w.archived_at is null;
 if ws.id is null then raise exception 'AI_ACCESS_DENIED' using errcode='42501';end if;
 select coalesce(array_agg(b.module order by b.module),'{}') into readable from public.workspace_module_bindings b where b.workspace_id=wid and b.module not in ('secure') and (b.module=any(ws.active_modules) or (b.module='quick' and 'plans'=any(ws.active_modules))) and public.collection_access(b.collection_id);
 select coalesce(array_agg(b.module order by b.module),'{}') into writable from public.workspace_module_bindings b where b.workspace_id=wid and b.module not in ('secure','pomodoro') and (b.module=any(ws.active_modules) or (b.module='quick' and 'plans'=any(ws.active_modules))) and public.collection_write(b.collection_id);
 if 'tasks'=any(ws.active_modules) then readable:=array_append(readable,'tasks');writable:=array_append(writable,'tasks');end if;
 if 'finance'=any(ws.active_modules) then readable:=array_append(readable,'finance');writable:=array_append(writable,'finance');end if;
 select jsonb_build_object('report_destination',report_destination,'answer_style',answer_style) into prefs from private.ai_workspace_preferences where workspace_id=wid;
 return jsonb_build_object('workspace',jsonb_build_object('active_modules',to_jsonb(readable),'writable_modules',to_jsonb(writable)),'preferences',coalesce(prefs,'{"report_destination":"auto","answer_style":"auto"}'::jsonb));
end $$;
revoke all on function public.ai_workspace_access(uuid) from public,anon;
grant execute on function public.ai_workspace_access(uuid) to authenticated;

create or replace function public.ai_set_workspace_preferences(wid uuid, report_destination text, answer_style text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform public.ai_workspace_access(wid);
 if report_destination is null or report_destination not in ('auto','detailed') or answer_style is null or answer_style not in ('auto','concise','detailed') then
   raise exception 'INVALID_AI_PREFERENCES';
 end if;
 if report_destination='auto' and answer_style='auto' then
   delete from private.ai_workspace_preferences p where p.workspace_id=wid;
 else
   insert into private.ai_workspace_preferences values(wid,report_destination,answer_style)
     on conflict (workspace_id) do update set report_destination=excluded.report_destination,answer_style=excluded.answer_style;
 end if;
 return jsonb_build_object('report_destination',report_destination,'answer_style',answer_style);
end $$;
revoke all on function public.ai_set_workspace_preferences(uuid,text,text) from public,anon;
grant execute on function public.ai_set_workspace_preferences(uuid,text,text) to authenticated;
-- One relevant module and optional sub-view, with no all-module result
-- or complete record bodies. Existing global search is unchanged.
create or replace function public.ai_search_records_scoped(wid uuid, query_text text, module_name text, view_name text, page_size integer, page_offset integer) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare access jsonb := public.ai_workspace_access(wid); needle text:=public.workspace_search_normalize(query_text); result jsonb;
begin
 if module_name is null or module_name='secure' or not ((access->'workspace'->'active_modules') ? module_name) then raise exception 'AI_ACCESS_DENIED' using errcode='42501';end if;
 if length(coalesce(query_text,'')) not between 1 and 120 or needle='' or page_size is null or page_size not between 1 and 10 or page_offset is null or page_offset not between 0 and 10000 then raise exception 'INVALID_SEARCH';end if;
 if view_name is not null and not (
   (module_name='plans' and view_name in ('daily','weekly','monthly','yearly','timeless')) or
   (module_name='quick' and view_name='timeless') or
   (module_name='learning' and view_name in ('topics','mistakes')) or
   (module_name='finance' and view_name='transaction') or
   (module_name='tasks' and view_name in ('list','board'))
 ) then raise exception 'INVALID_SEARCH';end if;
 with docs as (
   select d.module,d.record_id,d.child_id,d.title,d.body,
     case when d.module='learning' then d.meta||jsonb_build_object('kind','subject') else d.meta end meta,d.created_at
   from public.workspace_search_documents(wid) d
   where d.module=module_name and module_name<>'finance'
     and (module_name<>'plans' or view_name is null or d.meta->>'period'=view_name)
     and (module_name<>'learning' or view_name is distinct from 'mistakes')
   union all
   select 'finance',f.id,null::text,public.workspace_search_text(f.title), public.workspace_search_text(f.category||' '||coalesce(f.note,'')),jsonb_build_object('kind',f.kind,'date',f.occurred_on),f.created_at
   from public.finance_transactions f
   where module_name='finance' and f.workspace_id=wid and f.user_id=auth.uid()
   union all
   select 'learning',m.id,null::text,left(public.workspace_search_text(m.prompt),180),public.workspace_search_text(m.solution),
     jsonb_build_object('kind','mistake'),m.created_at
   from public.learning_mistakes m join public.learning_subjects s on s.id=m.subject_id and s.deleted_at is null
   join public.workspace_module_bindings b on b.workspace_id=wid and b.module='learning' and b.collection_id=s.collection_id
   where module_name='learning' and view_name is distinct from 'topics' and m.workspace_id=wid and m.user_id=auth.uid() and m.deleted_at is null
 ), matched as materialized (
   select d.*,case when public.workspace_search_normalize(d.title)=needle then 2 else 1 end rank
   from docs d where strpos(public.workspace_search_normalize(concat_ws(' ',d.title,d.body)),needle)>0
 ), results as (
   select jsonb_build_object('module',module_name,'record_id',record_id,'child_id',child_id,'title',left(title,180),
     'preview',substring(body from greatest(1,strpos(public.workspace_search_normalize(body),needle)-65) for 220),'meta',meta) item
   from matched order by rank desc,created_at desc,record_id,child_id nulls first limit page_size offset page_offset
 )
 select jsonb_build_object('groups',jsonb_build_array(jsonb_build_object('module',module_name,
   'total',(select count(*) from matched),'items',coalesce((select jsonb_agg(item) from results),'[]'::jsonb)))) into result;
 return result;
end $$;
revoke all on function public.ai_search_records_scoped(uuid,text,text,text,integer,integer) from public,anon;
grant execute on function public.ai_search_records_scoped(uuid,text,text,text,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;

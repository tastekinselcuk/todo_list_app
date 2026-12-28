begin;
-- Same authenticated RPC, now using bounded calendar dates and access metadata.
-- Existing days clients retain a supported rolling-calendar default.
create or replace function public.ai_query_metrics(wid uuid,metric text,params jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare
 uid uuid:=auth.uid(); access jsonb:=public.ai_workspace_access(wid);
 tz text:=coalesce(params->>'timezone','UTC'); asof date;
 from_date date; to_date date; month_start date; prev_month date; days integer;
 start_ts timestamptz; end_ts timestamptz; module_name text; result jsonb;
begin
 if length(tz)>80 or not exists(select 1 from pg_timezone_names where name=tz) then raise exception 'INVALID_AI_METRIC_RANGE';end if;
 asof:=(now() at time zone tz)::date;
 if params?'as_of' then
   if (params->>'as_of')::date<>asof then raise exception 'INVALID_AI_METRIC_RANGE';end if;
 end if;
 module_name:=case metric when 'finance_monthly_comparison' then 'finance' when 'focus_summary' then 'pomodoro' when 'task_load' then 'tasks' when 'learning_summary' then 'learning' end;
 if module_name is null then raise exception 'UNSUPPORTED_AI_METRIC';end if;
 if not (access->'workspace'->'active_modules' ? module_name) then return jsonb_build_object('metric',metric,'enabled',false);end if;
 if metric='finance_monthly_comparison' then
   month_start:=date_trunc('month',asof)::date;prev_month:=(month_start-interval '1 month')::date;
   with categories as (
    select coalesce(nullif(category,''),'Genel') category,
       coalesce(sum(amount) filter(where occurred_on>=month_start),0) current_expense,
       coalesce(sum(amount) filter(where occurred_on<month_start),0) previous_expense
    from public.finance_transactions where workspace_id=wid and user_id=uid and kind='expense' and occurred_on>=prev_month and occurred_on<=asof group by 1
   ) select jsonb_build_object('metric',metric,'current_month_start',month_start,'previous_month_start',prev_month,'current_through',asof,
     'current_total_expense',coalesce((select sum(current_expense) from categories),0),'previous_total_expense',coalesce((select sum(previous_expense) from categories),0),
     'category_count',(select count(*) from categories),'categories',coalesce((select jsonb_agg(to_jsonb(c)||jsonb_build_object('delta',current_expense-previous_expense)) from (select * from categories order by current_expense-previous_expense desc,category limit 10)c),'[]')) into result;
   return result;
 end if;
 if params?'date_from' or params?'date_to' then
   from_date:=(params->>'date_from')::date;to_date:=(params->>'date_to')::date;
 else
   days:=coalesce((params->>'days')::integer,21);if days not between 1 and 365 then raise exception 'INVALID_AI_METRIC_RANGE';end if;
   from_date:=asof-days+1;to_date:=asof+1;
 end if;
 if from_date is null or to_date is null or not isfinite(from_date) or not isfinite(to_date) or to_date<=from_date or to_date-from_date>365 or to_date>asof+1 then raise exception 'INVALID_AI_METRIC_RANGE';end if;
 start_ts:=from_date::timestamp at time zone tz;end_ts:=to_date::timestamp at time zone tz;
 if metric='task_load' then
   select jsonb_build_object('pending_count',count(*) filter(where status<>'done'),'done_count',count(*) filter(where status='done'),
      'overdue_count',count(*) filter(where status<>'done' and due_on<asof),'due_today_count',count(*) filter(where status<>'done' and due_on=asof),
      'due_tomorrow_count',count(*) filter(where status<>'done' and due_on=asof+1),'basis','current_status_of_tasks_due_in_range')
     into result from public.work_tasks where workspace_id=wid and user_id=uid and deleted_at is null and due_on>=from_date and due_on<to_date;
 elsif metric='focus_summary' then
   select jsonb_build_object('sessions_count',count(*),'completed_sessions',count(*) filter(where credited_completed),'basis','sessions_started_in_range')
     into result from public.analytics_focus_sessions where user_id=uid and workspace_id=wid and started_at>=start_ts and started_at<end_ts;
 elsif metric='learning_summary' then
   select jsonb_build_object('unresolved_mistakes',count(*) filter(where not resolved),'resolved_mistakes',count(*) filter(where resolved),'basis','current_state_of_mistakes_created_in_range')
     into result from public.learning_mistakes where workspace_id=wid and user_id=uid and deleted_at is null and created_at>=start_ts and created_at<end_ts;
 end if;
 return result||jsonb_build_object('metric',metric,'date_from',from_date,'date_to',to_date,'days',to_date-from_date,'timezone',tz,'as_of',asof);
end $$;
revoke all on function public.ai_query_metrics(uuid,text,jsonb) from public,anon;
grant execute on function public.ai_query_metrics(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;

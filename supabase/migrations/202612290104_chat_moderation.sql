-- Bounded, conversation-scoped safety reports. No transcript snapshots.
-- Direct-chat reports are stored privately; no platform-wide reviewer role is created.
begin;
create table if not exists private.chat_reports (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  subject_user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid references public.chat_messages(id) on delete set null,
  target text not null check (target in ('message','person')),
  reason text not null check (reason in ('spam','harassment','threat','fraud','other')),
  note text not null default '' check (char_length(note)<=280),
  status text not null default 'open' check (status in ('open','reviewed','dismissed')),
  created_at timestamptz not null default clock_timestamp(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  check (reporter_id<>subject_user_id)
);
alter table private.chat_reports enable row level security;
revoke all on private.chat_reports from public,anon,authenticated;
create index if not exists chat_reports_group_queue_idx on private.chat_reports(conversation_id,status,created_at desc);
create index if not exists chat_reports_reporter_idx on private.chat_reports(reporter_id,created_at desc);
create unique index if not exists chat_reports_open_dedupe_idx on private.chat_reports
 (conversation_id,reporter_id,subject_user_id,target,coalesce(message_id,'00000000-0000-0000-0000-000000000000'::uuid)) where status='open' and (target='person' or message_id is not null);

create or replace function public.submit_chat_report(
  p_conversation_id uuid, p_message_id uuid default null, p_target text default 'message',
  p_reason text default 'other', p_note text default ''
) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); conv public.chat_conversations%rowtype; subject uuid; rid uuid; msgid uuid;
begin
  if uid is null or not public.session_mfa_satisfied() or
      not private.can_access_chat_conversation(p_conversation_id,uid) then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  if p_target is null or p_target not in ('message','person') or p_reason is null or
      p_reason not in ('spam','harassment','threat','fraud','other') or char_length(coalesce(p_note,''))>280
      or (p_target='message' and p_message_id is null) then
    raise exception 'INVALID_REPORT' using errcode='22023';
  end if;
  select * into conv from public.chat_conversations where id=p_conversation_id;
  if p_message_id is not null then
    select m.sender_id into subject from public.chat_messages m
      where m.id=p_message_id and m.conversation_id=p_conversation_id and private.chat_message_visible(m.id,uid);
  elsif conv.kind='dm' and p_target='person' then
    subject:=case when conv.dm_user_a=uid then conv.dm_user_b else conv.dm_user_a end;
  end if;
  if subject is null or subject=uid then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  msgid:=case when p_target='message' then p_message_id else null end;
  select id into rid from private.chat_reports where conversation_id=p_conversation_id and
      reporter_id=uid and subject_user_id=subject and target=p_target and message_id is not distinct from msgid and status='open';
  if rid is not null then
    return jsonb_build_object('id',rid,'duplicate',true,'group_review',conv.kind='team');
  end if;
  if not private.take_api_budget(uid,'chat_report',3600,10) then raise exception 'RATE_LIMITED'; end if;
  insert into private.chat_reports(conversation_id,reporter_id,subject_user_id,message_id,target,reason,note)
    values(p_conversation_id,uid,subject,msgid,p_target,p_reason,btrim(coalesce(p_note,'')))
    on conflict do nothing returning id into rid;
  if rid is null then
    select id into rid from private.chat_reports where conversation_id=p_conversation_id and reporter_id=uid
       and subject_user_id=subject and target=p_target and message_id is not distinct from msgid and status='open';
  end if;
  return jsonb_build_object('id',rid,'group_review',conv.kind='team');
end $$;

-- Group administrators may see cases in their own current group, but cannot
-- review cases about themselves, see reporter IDs, or gain new message access.
create or replace function public.list_chat_reports(p_conversation_id uuid,p_review boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); team uuid;
begin
  if uid is null or not public.session_mfa_satisfied() or
       not private.can_access_chat_conversation(p_conversation_id,uid) then
    raise exception 'NOT_AUTHORIZED' using errcode='42501';
  end if;
  if p_review then
    select c.team_id into team from public.chat_conversations c where c.id=p_conversation_id and c.kind='team';
    if not exists(select 1 from public.team_members where team_id=team and user_id=uid and role in ('owner','admin')) then
      raise exception 'NOT_AUTHORIZED' using errcode='42501';
    end if;
  end if;
  return coalesce((select jsonb_agg(row_to_json(q) order by q.created_at desc,q.id desc) from (
      select r.id,r.target,r.reason,r.note,r.status,r.created_at,r.reviewed_at,
        r.subject_user_id,
        case when private.chat_message_visible(r.message_id,uid) then r.message_id else null end as message_id
      from private.chat_reports r where r.conversation_id=p_conversation_id
        and (case when p_review then r.subject_user_id<>uid else r.reporter_id=uid end)
      order by r.created_at desc,r.id desc limit 100
    ) q),'[]'::jsonb);
end $$;

create or replace function public.review_chat_report(p_report_id uuid,p_status text)
returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); changed integer;
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if p_status is null or p_status not in ('reviewed','dismissed') then raise exception 'INVALID_REPORT' using errcode='22023'; end if;
  update private.chat_reports r set status=p_status,reviewed_by=uid,reviewed_at=clock_timestamp()
    where r.id=p_report_id and r.status='open' and r.subject_user_id<>uid
      and exists(select 1 from public.chat_conversations c join public.team_members tm on tm.team_id=c.team_id
         where c.id=r.conversation_id and c.kind='team' and tm.user_id=uid and tm.role in ('owner','admin')
           and private.can_access_chat_conversation(c.id,uid));
  get diagnostics changed=row_count;
  if changed<>1 then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  return true;
end $$;
revoke all on function public.submit_chat_report(uuid,uuid,text,text,text),
  public.list_chat_reports(uuid,boolean),public.review_chat_report(uuid,text) from public,anon,authenticated;
grant execute on function public.submit_chat_report(uuid,uuid,text,text,text),
  public.list_chat_reports(uuid,boolean),public.review_chat_report(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;

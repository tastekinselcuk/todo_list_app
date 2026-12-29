-- Stable paging and retry-safe send. Existing RPCs stay available for older clients.
begin;
create table if not exists private.chat_send_keys (
  sender_id uuid not null,
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  client_key uuid not null,
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  request_hash bytea not null,
  primary key (sender_id, conversation_id, client_key)
);
-- Keep the private retry ledger default-deny even if a future grant is added.
alter table private.chat_send_keys enable row level security;
revoke all on private.chat_send_keys from public, anon, authenticated;
create index if not exists chat_messages_history_cursor_idx
  on public.chat_messages(conversation_id,created_at desc,id desc) where deleted_at is null;

create or replace function public.send_chat_message_reliable(
  p_conversation_id uuid, p_client_key uuid, p_body text,
  p_reply_to_id uuid default null, p_context_kind text default 'none',
  p_context_id uuid default null,p_context_title text default '',p_context_module text default ''
)
returns jsonb language plpgsql volatile security definer set search_path = public, private, pg_temp as $$
declare
  uid uuid := auth.uid();
  prior private.chat_send_keys%rowtype;
  result jsonb;
  payload jsonb := jsonb_build_array(p_body,p_reply_to_id,p_context_kind,p_context_id,p_context_title,p_context_module);
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  if p_client_key is null then raise exception 'INVALID_CLIENT_KEY' using errcode='22023'; end if;
  if not private.can_access_chat_conversation(p_conversation_id,uid) then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if private.chat_dm_blocked(p_conversation_id) then raise exception 'USER_BLOCKED' using errcode='42501'; end if;
  -- Serialize only this sender/conversation/key, without changing the old send's lock order.
  perform pg_advisory_xact_lock(hashtextextended(uid::text || ':' || p_conversation_id::text || ':' || p_client_key::text,0));
  if not private.can_access_chat_conversation(p_conversation_id,uid) then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if private.chat_dm_blocked(p_conversation_id) then raise exception 'USER_BLOCKED' using errcode='42501'; end if;
  select * into prior from private.chat_send_keys where sender_id=uid and conversation_id=p_conversation_id and client_key=p_client_key;
  if found then
    if prior.request_hash <> sha256(convert_to(payload::text,'UTF8')) then raise exception 'CLIENT_KEY_CONFLICT' using errcode='22023'; end if;
    if not private.chat_message_visible(prior.message_id,uid) then raise exception 'MESSAGE_NOT_FOUND' using errcode='P0002'; end if;
    return private.chat_message_json(prior.message_id,uid);
  end if;
  result := public.send_chat_message(p_conversation_id,p_body,p_reply_to_id,p_context_kind,p_context_id,p_context_title,p_context_module);
  insert into private.chat_send_keys(sender_id,conversation_id,client_key,message_id,request_hash)
    values (uid,p_conversation_id,p_client_key,(result->>'id')::uuid,sha256(convert_to(payload::text,'UTF8')));
  return result;
end; $$;
revoke all on function public.send_chat_message_reliable(uuid,uuid,text,uuid,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.send_chat_message_reliable(uuid,uuid,text,uuid,text,uuid,text,text) to authenticated;

create or replace function public.list_chat_history_page(
  p_conversation_id uuid,p_limit integer default 80,p_search text default '',
  p_before_at timestamptz default null,p_before_rank integer default null,p_before_id uuid default null
)
returns jsonb language plpgsql stable security definer set search_path=public,private,pg_temp as $$
declare
  uid uuid := auth.uid();
  lim integer := least(greatest(coalesce(p_limit,80),1),200);
  q text := lower(btrim(coalesce(p_search,'')));
  team uuid;
  cutoff timestamptz;
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  if not private.can_access_chat_conversation(p_conversation_id,uid) then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if (p_before_at is null) <> (p_before_id is null) or (p_before_at is null) <> (p_before_rank is null)
       or (p_before_rank is not null and p_before_rank not in (0,1)) then
    raise exception 'INVALID_CURSOR' using errcode='22023';
  end if;
  select c.team_id into team from public.chat_conversations c where c.id=p_conversation_id and c.kind='team';
  select cleared_at into cutoff from public.chat_participant_states where conversation_id=p_conversation_id and user_id=uid;
  return coalesce((
    select jsonb_agg(item order by at asc, rank asc, id asc)
    from (
      select page.at,page.rank,page.id,
        case when page.rank=1 then private.chat_message_json(page.id,uid)
          else jsonb_build_object('id',page.id,'conversation_id',p_conversation_id,'system_event','member_joined',
            'sender_display_name',coalesce(p.display_name,''),'sender_username',p.username,'created_at',page.at) end as item
      from (
        select at,rank,id,actor from (
          select m.created_at as at,1 as rank,m.id,m.sender_id as actor
          from public.chat_messages m
          where m.conversation_id=p_conversation_id and m.deleted_at is null
            and (cutoff is null or m.created_at>cutoff)
            and (q='' or lower(m.body) like '%'||q||'%' or lower(coalesce(m.context_title,'')) like '%'||q||'%')
            and (p_before_at is null or (m.created_at,1,m.id)<(p_before_at,p_before_rank,p_before_id))
          union all
          select e.created_at,0,e.id,e.actor_id
          from public.team_activity_events e
          where team is not null and q='' and e.team_id=team and e.event_type='member_joined'
            and (cutoff is null or e.created_at>cutoff)
            and (p_before_at is null or (e.created_at,0,e.id)<(p_before_at,p_before_rank,p_before_id))
            and not exists(select 1 from public.user_blocks b where
              (b.blocker_id=uid and b.blocked_id=e.actor_id) or (b.blocker_id=e.actor_id and b.blocked_id=uid))
        ) union_rows order by at desc,rank desc,id desc limit lim
      ) page
      left join public.profiles p on p.id=page.actor and page.rank=0
    ) projected
  ),'[]'::jsonb);
end; $$;
revoke all on function public.list_chat_history_page(uuid,integer,text,timestamptz,integer,uuid) from public,anon,authenticated;
grant execute on function public.list_chat_history_page(uuid,integer,text,timestamptz,integer,uuid) to authenticated;
commit;

-- Forward migration for per-user chat clearing/deletion and owner-managed group deletion.
begin;

create or replace function public.clear_chat_conversation(p_conversation_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  conv public.chat_conversations%rowtype;
  now_ts timestamptz := clock_timestamp();
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into conv from public.chat_conversations where id = p_conversation_id;
  if conv.id is null or not private.can_access_chat_conversation(conv.id, uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  insert into public.chat_participant_states (
    conversation_id, user_id, last_read_at, last_read_message_count,
    marked_unread, cleared_at, updated_at
  )
  values (conv.id, uid, now_ts, conv.message_count, false, now_ts, now_ts)
  on conflict (conversation_id, user_id) do update set
    last_read_at = now_ts,
    last_read_message_count = conv.message_count,
    marked_unread = false,
    cleared_at = now_ts,
    updated_at = now_ts;

  update public.notifications
  set read_at = coalesce(read_at, now_ts)
  where user_id = uid
    and read_at is null
    and kind in ('chat_message', 'chat_mention')
    and payload->>'conversation_id' = conv.id::text;

  return private.chat_conversation_summary_json(conv.id, uid);
end;
$$;
revoke all on function public.clear_chat_conversation(uuid) from public, anon, authenticated;
grant execute on function public.clear_chat_conversation(uuid) to authenticated;

create or replace function public.delete_chat_conversation(p_conversation_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  conv public.chat_conversations%rowtype;
  now_ts timestamptz := clock_timestamp();
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into conv from public.chat_conversations where id = p_conversation_id;
  if conv.id is null or not private.can_access_chat_conversation(conv.id, uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  insert into public.chat_participant_states (
    conversation_id, user_id, last_read_at, last_read_message_count,
    pinned, favorited, marked_unread, archived_at, cleared_at, deleted_at, updated_at
  )
  values (
    conv.id, uid, now_ts, conv.message_count,
    false, false, false, null, now_ts, now_ts, now_ts
  )
  on conflict (conversation_id, user_id) do update set
    last_read_at = now_ts,
    last_read_message_count = conv.message_count,
    pinned = false,
    favorited = false,
    marked_unread = false,
    archived_at = null,
    cleared_at = now_ts,
    deleted_at = now_ts,
    updated_at = now_ts;

  update public.notifications
  set read_at = coalesce(read_at, now_ts)
  where user_id = uid
    and read_at is null
    and kind in ('chat_message', 'chat_mention')
    and payload->>'conversation_id' = conv.id::text;

  return jsonb_build_object('deleted', true, 'conversation_id', conv.id);
end;
$$;
revoke all on function public.delete_chat_conversation(uuid) from public, anon, authenticated;
grant execute on function public.delete_chat_conversation(uuid) to authenticated;

create or replace function public.delete_community_group(p_team_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  target public.teams%rowtype;
  deleted_members integer;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into target
  from public.teams
  where id = p_team_id
  for update;

  if target.id is null then
    raise exception 'TEAM_NOT_FOUND' using errcode = 'P0002';
  end if;
  if target.owner_id <> uid or private.team_member_role(target.id, uid) <> 'owner' then
    raise exception 'TEAM_OWNER_REQUIRED' using errcode = '42501';
  end if;

  select count(*)::integer into deleted_members
  from public.team_members
  where team_id = target.id;

  delete from public.teams
  where id = target.id and owner_id = uid;

  return jsonb_build_object(
    'deleted', true,
    'team_id', target.id,
    'member_count', coalesce(deleted_members, 0)
  );
end;
$$;
revoke all on function public.delete_community_group(uuid) from public, anon, authenticated;
grant execute on function public.delete_community_group(uuid) to authenticated;

commit;

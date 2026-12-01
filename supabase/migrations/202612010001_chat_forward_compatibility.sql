-- Forward-only repair for chat functions extended after the original migration.
-- Applied migrations remain immutable; schema additions live in 202611300001/2.
begin;

create or replace function private.chat_message_json(p_message_id uuid, p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', m.id,
    'conversation_id', m.conversation_id,
    'sender_id', m.sender_id,
    'sender_username', sp.username,
    'sender_display_name', coalesce(sp.display_name, ''),
    'sender_avatar_tone', coalesce(sp.avatar_tone, 'slate'),
    'sender_avatar_url', coalesce(sp.avatar_url, ''),
    'body', m.body,
    'reply_to_id', m.reply_to_id,
    'reply_preview', case when rm.id is not null and rm.deleted_at is null then left(rm.body, 140) else '' end,
    'reply_sender_name', case when rm.id is not null and rm.deleted_at is null then coalesce(
      nullif(btrim(rp.display_name), ''),
      case when rp.username is not null then '@' || rp.username else 'Member' end
    ) else '' end,
    'context_kind', m.context_kind,
    'context_id', m.context_id,
    'context_title', m.context_title,
    'context_module', m.context_module,
    'mentions', to_jsonb(coalesce(m.mentions, '{}'::uuid[])),
    'is_pinned', m.is_pinned,
    'pinned_by', m.pinned_by,
    'edited_at', m.edited_at,
    'created_at', m.created_at,
    'reactions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'emoji', ragg.emoji,
        'count', ragg.cnt,
        'reacted_by_me', ragg.reacted_by_me
      ) order by ragg.first_at asc)
      from (
        select
          r.emoji,
          count(*)::integer as cnt,
          bool_or(r.user_id = p_uid) as reacted_by_me,
          min(r.created_at) as first_at
        from public.chat_message_reactions r
        where r.message_id = m.id
        group by r.emoji
      ) ragg
    ), '[]'::jsonb),
    'seen_by', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', ps.user_id,
        'username', sp_seen.username,
        'display_name', coalesce(sp_seen.display_name, ''),
        'avatar_tone', coalesce(sp_seen.avatar_tone, 'slate'),
        'read_at', ps.last_read_at
      ) order by ps.last_read_at desc)
      from public.chat_participant_states ps
      join public.profiles sp_seen on sp_seen.id = ps.user_id
      where ps.conversation_id = m.conversation_id
        and ps.user_id <> m.sender_id
        and ps.last_read_at is not null
        and ps.last_read_at >= m.created_at
    ), '[]'::jsonb)
  )
  from public.chat_messages m
  left join public.profiles sp on sp.id = m.sender_id
  left join public.chat_messages rm on rm.id = m.reply_to_id
  left join public.profiles rp on rp.id = rm.sender_id
  where m.id = p_message_id;
$$;

create or replace function public.open_or_create_dm_conversation(p_target_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  ua uuid;
  ub uuid;
  conv_id uuid;
  target_policy text;
  are_conn boolean;
  share_team boolean;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_target_user_id is null or p_target_user_id = uid then
    raise exception 'INVALID_DM_TARGET' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users where id = p_target_user_id) then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.user_blocks
    where (blocker_id = uid and blocked_id = p_target_user_id)
       or (blocker_id = p_target_user_id and blocked_id = uid)
  ) then
    raise exception 'USER_BLOCKED' using errcode = '42501';
  end if;

  perform private.ensure_profile_rows(uid);
  perform private.ensure_profile_rows(p_target_user_id);

  ua := least(uid, p_target_user_id);
  ub := greatest(uid, p_target_user_id);

  select id into conv_id
  from public.chat_conversations
  where kind = 'dm' and dm_user_a = ua and dm_user_b = ub;

  if conv_id is null then
    select allow_invites_from into target_policy
    from public.user_social_settings
    where user_id = p_target_user_id;

    are_conn := private.are_connected(uid, p_target_user_id);
    share_team := exists (
      select 1
      from public.team_members tm1
      join public.team_members tm2 on tm2.team_id = tm1.team_id
      join public.teams t on t.id = tm1.team_id
      where tm1.user_id = uid
        and tm2.user_id = p_target_user_id
        and t.archived_at is null
    );

    if target_policy = 'nobody' then
      raise exception 'DM_NOT_ALLOWED' using errcode = '42501';
    end if;

    if target_policy = 'connections_only' and not (are_conn or share_team) then
      raise exception 'DM_NOT_ALLOWED' using errcode = '42501';
    end if;

    insert into public.chat_conversations (kind, dm_user_a, dm_user_b)
    values ('dm', ua, ub)
    on conflict do nothing
    returning id into conv_id;

    if conv_id is null then
      select id into conv_id
      from public.chat_conversations
      where kind = 'dm' and dm_user_a = ua and dm_user_b = ub;
    end if;
  end if;

  insert into public.chat_participant_states (conversation_id, user_id, last_read_at, last_read_message_count, deleted_at, updated_at)
  select conv_id, uid, clock_timestamp(), c.message_count, null, clock_timestamp()
  from public.chat_conversations c where c.id = conv_id
  on conflict (conversation_id, user_id) do update set
    deleted_at = null,
    updated_at = clock_timestamp();

  return private.chat_conversation_summary_json(conv_id, uid);
end;
$$;

create or replace function public.open_or_create_team_conversation(p_team_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  t public.teams%rowtype;
  conv_id uuid;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into t from public.teams where id = p_team_id and archived_at is null;
  if t.id is null then
    raise exception 'TEAM_NOT_FOUND' using errcode = 'P0002';
  end if;

  if not private.is_team_member(t.id, uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  insert into public.chat_conversations (kind, team_id)
  values ('team', t.id)
  on conflict do nothing
  returning id into conv_id;

  if conv_id is null then
    select id into conv_id
    from public.chat_conversations
    where kind = 'team' and team_id = t.id;
  end if;

  insert into public.chat_participant_states (conversation_id, user_id, last_read_at, last_read_message_count, deleted_at, updated_at)
  select conv_id, uid, clock_timestamp(), c.message_count, null, clock_timestamp()
  from public.chat_conversations c where c.id = conv_id
  on conflict (conversation_id, user_id) do update set
    deleted_at = null,
    updated_at = clock_timestamp();

  return private.chat_conversation_summary_json(conv_id, uid);
end;
$$;

create or replace function public.list_chat_messages(
  p_conversation_id uuid,
  p_limit integer default 80,
  p_search text default ''
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  lim integer := least(greatest(coalesce(p_limit, 80), 1), 200);
  q text := lower(btrim(coalesce(p_search, '')));
  cur_msg_count integer;
  user_cleared_at timestamptz;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not private.can_access_chat_conversation(p_conversation_id, uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  select message_count into cur_msg_count from public.chat_conversations where id = p_conversation_id;

  insert into public.chat_participant_states (conversation_id, user_id, last_read_at, last_read_message_count, marked_unread, updated_at)
  values (p_conversation_id, uid, clock_timestamp(), coalesce(cur_msg_count, 0), false, clock_timestamp())
  on conflict (conversation_id, user_id) do update set
    last_read_at = clock_timestamp(),
    last_read_message_count = greatest(chat_participant_states.last_read_message_count, coalesce(cur_msg_count, 0)),
    marked_unread = false,
    updated_at = clock_timestamp()
  returning cleared_at into user_cleared_at;

  -- Mark unread chat notifications for this conversation as read when the user opens it
  update public.notifications
  set read_at = coalesce(read_at, clock_timestamp())
  where user_id = uid
    and read_at is null
    and kind in ('chat_message', 'chat_mention')
    and payload->>'conversation_id' = p_conversation_id::text;

  return coalesce((
    select jsonb_agg(sub.msg order by sub.created_at asc)
    from (
      select
        m.created_at,
        private.chat_message_json(m.id, uid) as msg
      from public.chat_messages m
      where m.conversation_id = p_conversation_id
        and m.deleted_at is null
        and (user_cleared_at is null or m.created_at > user_cleared_at)
        and (
          q = ''
          or lower(m.body) like '%' || q || '%'
          or lower(coalesce(m.context_title, '')) like '%' || q || '%'
        )
      order by m.created_at desc
      limit lim
    ) sub
  ), '[]'::jsonb);
end;
$$;

create or replace function public.send_chat_message(
  p_conversation_id uuid,
  p_body text,
  p_reply_to_id uuid default null,
  p_context_kind text default 'none',
  p_context_id uuid default null,
  p_context_title text default '',
  p_context_module text default ''
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  conv public.chat_conversations%rowtype;
  trimmed_body text := btrim(coalesce(p_body, ''));
  ctx_kind text := coalesce(nullif(btrim(p_context_kind), ''), 'none');
  ctx_title text := left(btrim(coalesce(p_context_title, '')), 160);
  ctx_module text := left(btrim(coalesce(p_context_module, '')), 40);
  mentioned_ids uuid[];
  msg_id uuid;
  preview_text text;
  next_count integer;
  peer_id uuid;
  peer_muted boolean;
  actor_username text;
  actor_name text;
  team_name text := '';
  rec_uid uuid;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  if not private.take_api_budget(uid, 'chat_send', 60, 40) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;

  select * into conv from public.chat_conversations where id = p_conversation_id for update;
  if conv.id is null or not private.can_access_chat_conversation(conv.id, uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  if conv.kind = 'dm' then
    peer_id := case when conv.dm_user_a = uid then conv.dm_user_b else conv.dm_user_a end;
    if exists (
      select 1 from public.user_blocks
      where (blocker_id = uid and blocked_id = peer_id)
         or (blocker_id = peer_id and blocked_id = uid)
    ) then
      raise exception 'USER_BLOCKED' using errcode = '42501';
    end if;
  end if;

  if length(trimmed_body) = 0 then
    raise exception 'EMPTY_MESSAGE' using errcode = '22023';
  end if;
  if length(trimmed_body) > 4000 then
    raise exception 'MESSAGE_TOO_LONG' using errcode = '22023';
  end if;

  if ctx_kind not in ('none', 'task', 'resource', 'focus_session') then
    raise exception 'INVALID_CONTEXT' using errcode = '22023';
  end if;
  if ctx_kind <> 'none' and ctx_title = '' then
    raise exception 'INVALID_CONTEXT' using errcode = '22023';
  end if;
  if ctx_kind = 'none' then
    ctx_title := '';
    ctx_module := '';
    p_context_id := null;
  end if;

  if p_reply_to_id is not null then
    if not exists (
      select 1 from public.chat_messages
      where id = p_reply_to_id and conversation_id = conv.id and deleted_at is null
    ) then
      raise exception 'INVALID_REPLY_TARGET' using errcode = '22023';
    end if;
  end if;

  -- Extract valid participant @mentions
  select coalesce(array_agg(distinct p.id), '{}'::uuid[])
  into mentioned_ids
  from (
    select lower(m[1]) as uname
    from regexp_matches(trimmed_body, '(?:^|[^a-zA-Z0-9._])@([a-z0-9](?:[a-z0-9._]{0,22}[a-z0-9])?)', 'gi') as m
  ) toks
  join public.profiles p on p.username = toks.uname
  where p.id <> uid
    and private.can_access_chat_conversation(conv.id, p.id);

  insert into public.chat_messages (
    conversation_id, sender_id, body, reply_to_id,
    context_kind, context_id, context_title, context_module, mentions
  )
  values (
    conv.id, uid, trimmed_body, p_reply_to_id,
    ctx_kind, p_context_id, ctx_title, ctx_module, coalesce(mentioned_ids, '{}'::uuid[])
  )
  returning id into msg_id;

  preview_text := left(regexp_replace(trimmed_body, '\s+', ' ', 'g'), 160);
  next_count := conv.message_count + 1;

  update public.chat_conversations
  set last_message_at = clock_timestamp(),
      last_message_preview = preview_text,
      last_sender_id = uid,
      message_count = next_count,
      updated_at = clock_timestamp()
  where id = conv.id;

  insert into public.chat_participant_states (conversation_id, user_id, last_read_at, last_read_message_count, marked_unread, deleted_at, updated_at)
  values (conv.id, uid, clock_timestamp(), next_count, false, null, clock_timestamp())
  on conflict (conversation_id, user_id) do update set
    last_read_at = clock_timestamp(),
    last_read_message_count = next_count,
    marked_unread = false,
    deleted_at = null,
    updated_at = clock_timestamp();

  -- Deliver notifications respecting muted state
  perform private.ensure_profile_rows(uid);
  select username, display_name into actor_username, actor_name from public.profiles where id = uid;

  if conv.kind = 'team' then
    select name into team_name from public.teams where id = conv.team_id;
  end if;

  if conv.kind = 'dm' and peer_id is not null then
    select coalesce(muted, false) into peer_muted
    from public.chat_participant_states
    where conversation_id = conv.id and user_id = peer_id;

    if not coalesce(peer_muted, false) then
      insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
      values (
        peer_id,
        'chat_message',
        uid,
        'chat_conversation',
        conv.id,
        jsonb_build_object(
          'conversation_id', conv.id,
          'message_id', msg_id,
          'conversation_kind', 'dm',
          'actor_username', actor_username,
          'actor_name', coalesce(actor_name, ''),
          'preview', left(preview_text, 100)
        )
      );
    end if;
  elsif array_length(mentioned_ids, 1) > 0 then
    foreach rec_uid in array mentioned_ids loop
      select coalesce(muted, false) into peer_muted
      from public.chat_participant_states
      where conversation_id = conv.id and user_id = rec_uid;

      if not coalesce(peer_muted, false) then
        insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
        values (
          rec_uid,
          'chat_mention',
          uid,
          'chat_conversation',
          conv.id,
          jsonb_build_object(
            'conversation_id', conv.id,
            'message_id', msg_id,
            'conversation_kind', 'team',
            'team_id', conv.team_id,
            'conversation_title', team_name,
            'actor_username', actor_username,
            'actor_name', coalesce(actor_name, ''),
            'preview', left(preview_text, 100)
          )
        );
      end if;
    end loop;
  end if;

  return private.chat_message_json(msg_id, uid);
end;
$$;

create or replace function public.mark_chat_conversation_read(p_conversation_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  cur_msg_count integer;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not private.can_access_chat_conversation(p_conversation_id, uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  select message_count into cur_msg_count from public.chat_conversations where id = p_conversation_id;

  insert into public.chat_participant_states (conversation_id, user_id, last_read_at, last_read_message_count, marked_unread, updated_at)
  values (p_conversation_id, uid, clock_timestamp(), coalesce(cur_msg_count, 0), false, clock_timestamp())
  on conflict (conversation_id, user_id) do update set
    last_read_at = clock_timestamp(),
    last_read_message_count = greatest(chat_participant_states.last_read_message_count, coalesce(cur_msg_count, 0)),
    marked_unread = false,
    updated_at = clock_timestamp();

  update public.notifications
  set read_at = coalesce(read_at, clock_timestamp())
  where user_id = uid
    and read_at is null
    and kind in ('chat_message', 'chat_mention')
    and payload->>'conversation_id' = p_conversation_id::text;

  return jsonb_build_object('conversation_id', p_conversation_id, 'unread_count', 0, 'marked_unread', false);
end;
$$;

revoke all on function private.chat_message_json(uuid, uuid) from public, anon, authenticated;
revoke all on function public.open_or_create_dm_conversation(uuid) from public, anon, authenticated;
revoke all on function public.open_or_create_team_conversation(uuid) from public, anon, authenticated;
revoke all on function public.list_chat_messages(uuid, integer, text) from public, anon, authenticated;
revoke all on function public.send_chat_message(uuid, text, uuid, text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.mark_chat_conversation_read(uuid) from public, anon, authenticated;
grant execute on function public.open_or_create_dm_conversation(uuid) to authenticated;
grant execute on function public.open_or_create_team_conversation(uuid) to authenticated;
grant execute on function public.list_chat_messages(uuid, integer, text) to authenticated;
grant execute on function public.send_chat_message(uuid, text, uuid, text, uuid, text, text) to authenticated;
grant execute on function public.mark_chat_conversation_read(uuid) to authenticated;

commit;

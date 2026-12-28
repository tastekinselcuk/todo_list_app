-- Apply the same current membership, visibility and per-user clear cutoff
-- to stored rows, RPC projections, notifications and mutation responses.
begin;

create or replace function private.chat_dm_blocked(p_conversation uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.chat_conversations c join public.user_blocks b
      on (b.blocker_id=c.dm_user_a and b.blocked_id=c.dm_user_b)
      or (b.blocker_id=c.dm_user_b and b.blocked_id=c.dm_user_a)
    where c.id=p_conversation and c.kind='dm'
  );
$$;
revoke all on function private.chat_dm_blocked(uuid) from public, anon, authenticated;

create or replace function private.chat_message_visible(p_message uuid, p_viewer uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.chat_messages m
    left join public.chat_participant_states ps on ps.user_id=p_viewer and ps.conversation_id=m.conversation_id
    where m.id=p_message and m.deleted_at is null
      and private.can_access_chat_conversation(m.conversation_id,p_viewer)
      and (ps.cleared_at is null or m.created_at>ps.cleared_at)
  );
$$;
revoke all on function private.chat_message_visible(uuid,uuid) from public, anon, authenticated;

-- Public-facing RLS predicates cannot evaluate membership for an arbitrary user.
create or replace function private.chat_current_user_member(p_conversation uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and public.session_mfa_satisfied()
    and private.can_access_chat_conversation(p_conversation,auth.uid());
$$;
create or replace function private.chat_current_user_visible_message(p_message uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and public.session_mfa_satisfied()
    and private.chat_message_visible(p_message,auth.uid());
$$;
create or replace function private.chat_current_user_visible_summary(p_conversation uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.chat_current_user_member(p_conversation) and exists (
    select 1 from public.chat_conversations c
    left join public.chat_participant_states ps on ps.conversation_id=c.id and ps.user_id=auth.uid()
    where c.id=p_conversation and (
      (ps.cleared_at is null and ps.deleted_at is null)
      or (c.last_message_at is not null and (ps.cleared_at is null or c.last_message_at>ps.cleared_at)
        and (ps.deleted_at is null or c.last_message_at>ps.deleted_at)
        and exists (select 1 from public.chat_messages m where m.conversation_id=c.id
          and m.deleted_at is null and (ps.cleared_at is null or m.created_at>ps.cleared_at)))
    )
  );
$$;
revoke all on function private.chat_current_user_member(uuid), private.chat_current_user_visible_message(uuid),
  private.chat_current_user_visible_summary(uuid) from public, anon, authenticated;
grant execute on function private.chat_current_user_member(uuid), private.chat_current_user_visible_message(uuid),
  private.chat_current_user_visible_summary(uuid) to authenticated;

drop policy if exists chat_conversations_member_select on public.chat_conversations;
create policy chat_conversations_member_select on public.chat_conversations for select to authenticated
  using (private.chat_current_user_visible_summary(id));
drop policy if exists chat_participant_states_self_select on public.chat_participant_states;
create policy chat_participant_states_self_select on public.chat_participant_states for select to authenticated
  using (user_id=(select auth.uid()) and private.chat_current_user_member(conversation_id));
drop policy if exists chat_messages_member_select on public.chat_messages;
create policy chat_messages_member_select on public.chat_messages for select to authenticated
  using (private.chat_current_user_visible_message(id));
drop policy if exists chat_message_reactions_member_select on public.chat_message_reactions;
create policy chat_message_reactions_member_select on public.chat_message_reactions for select to authenticated
  using (private.chat_current_user_visible_message(message_id));
drop policy if exists chat_custom_list_items_self_select on public.chat_custom_list_items;
create policy chat_custom_list_items_self_select on public.chat_custom_list_items for select to authenticated
  using (user_id=(select auth.uid()) and private.chat_current_user_member(conversation_id));
revoke execute on function private.can_access_chat_conversation(uuid,uuid) from public, anon, authenticated;

-- A membership or mute/star state row alone is not evidence that a message was read.
alter table public.chat_participant_states alter column last_read_at drop not null;
alter table public.chat_participant_states alter column last_read_at drop default;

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
    'reply_to_id', case when rm.conversation_id=m.conversation_id and private.chat_message_visible(m.reply_to_id,p_uid) then m.reply_to_id else null end,
    'reply_preview', case when rm.conversation_id=m.conversation_id and private.chat_message_visible(rm.id,p_uid) then left(rm.body, 140) else '' end,
    'reply_sender_name', case when rm.conversation_id=m.conversation_id and private.chat_message_visible(rm.id,p_uid) then coalesce(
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
        and private.can_access_chat_conversation(m.conversation_id,ps.user_id)
        and not private.chat_dm_blocked(m.conversation_id)
        and not exists (select 1 from public.user_blocks b where
          (b.blocker_id=p_uid and b.blocked_id=ps.user_id)
          or (b.blocker_id=ps.user_id and b.blocked_id=p_uid))
    ), '[]'::jsonb)
  )
  from public.chat_messages m
  left join public.profiles sp on sp.id = m.sender_id
  left join public.chat_messages rm on rm.id = m.reply_to_id
  left join public.profiles rp on rp.id = rm.sender_id
  where m.id = p_message_id and private.chat_message_visible(m.id,p_uid);
$$;

create or replace function private.chat_conversation_summary_json(p_conversation_id uuid, p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select jsonb_build_object(
    'id', c.id,
    'kind', c.kind,
    'team_id', c.team_id,
    'title', case
      when c.kind = 'team' then t.name
      else coalesce(nullif(btrim(pp.display_name), ''), case when pp.username is not null then '@' || pp.username else 'Member' end)
    end,
    'topic', coalesce(c.topic, ''),
    'avatar_tone', case when c.kind = 'team' then coalesce(t.avatar_tone, 'indigo') else coalesce(pp.avatar_tone, 'slate') end,
    'avatar_url', case when c.kind = 'team' then coalesce(t.avatar_url, '') else coalesce(pp.avatar_url, '') end,
    'peer_user_id', case when c.kind = 'dm' then (case when c.dm_user_a = p_uid then c.dm_user_b else c.dm_user_a end) else null end,
    'peer_username', case when c.kind = 'dm' then pp.username else null end,
    'peer_display_name', case when c.kind = 'dm' then coalesce(pp.display_name, '') else '' end,
    'team_category', case when c.kind = 'team' then t.category else null end,
    'team_group_code', case when c.kind = 'team' then t.group_code else null end,
    'member_count', case when c.kind = 'team' then coalesce(t.member_count, 0) else 2 end,
    'live_focus_count', case when c.kind = 'team' then (
      select count(*)::integer
      from public.team_members tm
      join public.user_live_focus ulf on ulf.user_id = tm.user_id
      left join public.user_social_settings uss on uss.user_id = tm.user_id
      where tm.team_id = t.id
        and ulf.is_focusing
        and (ulf.ends_at is null or ulf.ends_at > clock_timestamp())
        and coalesce(uss.show_focus_status, true)
    ) else 0 end,
    'is_peer_focusing', case when c.kind = 'dm' then (
      coalesce(puss.show_focus_status, true)
      and not private.chat_dm_blocked(c.id)
      and coalesce(pulf.is_focusing, false)
      and (pulf.ends_at is null or pulf.ends_at > clock_timestamp())
    ) else false end,
    'peer_focus_label', case when c.kind = 'dm'
      and coalesce(puss.show_focus_status, true)
      and not private.chat_dm_blocked(c.id)
      and coalesce(pulf.is_focusing, false)
      and (pulf.ends_at is null or pulf.ends_at > clock_timestamp())
      then coalesce(pulf.focus_label, '') else '' end,
    'last_message_at', lm.created_at,
    'last_message_preview', coalesce(left(regexp_replace(lm.body,'\s+',' ','g'),160),''),
    'last_sender_id', lm.sender_id,
    'last_sender_name', case when lm.sender_id is null then '' else coalesce(nullif(btrim(lp.display_name),''),case when lp.username is not null then '@'||lp.username else '' end) end,
    'message_count', case when ps.cleared_at is null then c.message_count else (
      select count(*)::integer from public.chat_messages m2 where m2.conversation_id=c.id
        and m2.deleted_at is null and m2.created_at>ps.cleared_at) end,
    'unread_count', case
      when greatest(0, c.message_count - coalesce(ps.last_read_message_count, 0)) > 0 then greatest(0, c.message_count - coalesce(ps.last_read_message_count, 0))
      when coalesce(ps.marked_unread, false) then 1
      else 0
    end,
    'marked_unread', coalesce(ps.marked_unread, false),
    'muted', coalesce(ps.muted, false),
    'pinned', coalesce(ps.pinned, false),
    'favorited', coalesce(ps.favorited, false),
    'archived', (ps.archived_at is not null),
    'archived_at', ps.archived_at,
    'cleared_at', ps.cleared_at,
    'deleted_at', ps.deleted_at,
    'is_peer_blocked', case when c.kind = 'dm' then exists (
      select 1 from public.user_blocks ub
      where ub.blocker_id = p_uid
        and ub.blocked_id = (case when c.dm_user_a = p_uid then c.dm_user_b else c.dm_user_a end)
    ) else false end,
    'custom_list_ids', coalesce((
      select jsonb_agg(cli.list_id order by cli.created_at asc)
      from public.chat_custom_list_items cli
      where cli.conversation_id = c.id and cli.user_id = p_uid
    ), '[]'::jsonb),
    'created_at', c.created_at
  )
  from public.chat_conversations c
  left join public.teams t on t.id = c.team_id
  left join public.profiles pp on pp.id = case when c.kind = 'dm' then (case when c.dm_user_a = p_uid then c.dm_user_b else c.dm_user_a end) else null end
  left join public.user_social_settings puss on puss.user_id = pp.id
  left join public.user_live_focus pulf on pulf.user_id = pp.id
  left join public.chat_participant_states ps on ps.conversation_id = c.id and ps.user_id = p_uid
  left join lateral (
    select m.created_at,m.sender_id,m.body from public.chat_messages m
    where m.conversation_id=c.id and m.deleted_at is null and (ps.cleared_at is null or m.created_at>ps.cleared_at)
    order by m.created_at desc,m.id desc limit 1
  ) lm on true
  left join public.profiles lp on lp.id = lm.sender_id
  where c.id = p_conversation_id and private.can_access_chat_conversation(c.id,p_uid);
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
  select conv_id, uid, null, 0, null, clock_timestamp()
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
  select conv_id, uid, null, 0, null, clock_timestamp()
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
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  lim integer := least(greatest(coalesce(p_limit, 80), 1), 200);
  q text := lower(btrim(coalesce(p_search, '')));
  user_cleared_at timestamptz;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not private.can_access_chat_conversation(p_conversation_id, uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  select cleared_at into user_cleared_at from public.chat_participant_states
    where conversation_id=p_conversation_id and user_id=uid;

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
      order by m.created_at desc,m.id desc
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
        and private.chat_message_visible(id,uid)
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

create or replace function public.edit_chat_message(
  p_message_id uuid,
  p_body text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  msg public.chat_messages%rowtype;
  trimmed_body text := btrim(coalesce(p_body, ''));
  latest_id uuid;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if length(trimmed_body) = 0 then
    raise exception 'EMPTY_MESSAGE' using errcode = '22023';
  end if;
  if length(trimmed_body) > 4000 then
    raise exception 'MESSAGE_TOO_LONG' using errcode = '22023';
  end if;

  select * into msg from public.chat_messages where id = p_message_id and deleted_at is null for update;
  if msg.id is null then
    raise exception 'MESSAGE_NOT_FOUND' using errcode = 'P0002';
  end if;
  if msg.sender_id <> uid or not private.chat_message_visible(msg.id,uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;
  if private.chat_dm_blocked(msg.conversation_id) then
    raise exception 'USER_BLOCKED' using errcode='42501';
  end if;


  update public.chat_messages
  set body = trimmed_body, edited_at = clock_timestamp()
  where id = msg.id;

  select id into latest_id
  from public.chat_messages
  where conversation_id = msg.conversation_id and deleted_at is null
  order by created_at desc
  limit 1;

  if latest_id = msg.id then
    update public.chat_conversations
    set last_message_preview = left(regexp_replace(trimmed_body, '\s+', ' ', 'g'), 160),
        updated_at = clock_timestamp()
    where id = msg.conversation_id;
  end if;

  return private.chat_message_json(msg.id, uid);
end;
$$;

create or replace function public.toggle_chat_reaction(
  p_message_id uuid,
  p_emoji text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  msg public.chat_messages%rowtype;
  em text := btrim(coalesce(p_emoji, ''));
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if em not in (
    '👍', '❤️', '😂', '😮', '😢', '🙏',
    '🔥', '🎯', '👏', '✅', '🎉', '🚀',
    '💯', '🤔', '🙌', '✨', '💪', '📚',
    '🧠', '☕', '⚡', '🥳', '😎', '🤝'
  ) then
    raise exception 'INVALID_REACTION' using errcode = '22023';
  end if;

  select * into msg from public.chat_messages where id = p_message_id and deleted_at is null;
  if msg.id is null then
    raise exception 'MESSAGE_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not private.chat_message_visible(msg.id,uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;
  if private.chat_dm_blocked(msg.conversation_id) then
    raise exception 'USER_BLOCKED' using errcode='42501';
  end if;


  if exists (
    select 1 from public.chat_message_reactions
    where message_id = msg.id and user_id = uid and emoji = em
  ) then
    delete from public.chat_message_reactions
    where message_id = msg.id and user_id = uid and emoji = em;
  else
    insert into public.chat_message_reactions (message_id, user_id, emoji)
    values (msg.id, uid, em)
    on conflict do nothing;
  end if;

  return private.chat_message_json(msg.id, uid);
end;
$$;

create or replace function public.toggle_pin_chat_message(p_message_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  msg public.chat_messages%rowtype;
  next_pinned boolean;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into msg from public.chat_messages where id = p_message_id and deleted_at is null for update;
  if msg.id is null then
    raise exception 'MESSAGE_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not private.chat_message_visible(msg.id,uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;
  if private.chat_dm_blocked(msg.conversation_id) then
    raise exception 'USER_BLOCKED' using errcode='42501';
  end if;


  next_pinned := not msg.is_pinned;

  update public.chat_messages
  set is_pinned = next_pinned,
      pinned_by = case when next_pinned then uid else null end
  where id = msg.id;

  return private.chat_message_json(msg.id, uid);
end;
$$;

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
  values (conv.id, uid, null, conv.message_count, false, now_ts, now_ts)
  on conflict (conversation_id, user_id) do update set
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
    conv.id, uid, null, conv.message_count,
    false, false, false, null, now_ts, now_ts, now_ts
  )
  on conflict (conversation_id, user_id) do update set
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

create or replace function public.list_chat_custom_lists()
returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp
as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', cl.id, 'name', cl.name,
      'conversation_ids', coalesce((select jsonb_agg(cli.conversation_id order by cli.created_at asc) from public.chat_custom_list_items cli where cli.list_id = cl.id and cli.user_id = uid and private.can_access_chat_conversation(cli.conversation_id,uid)), '[]'::jsonb),
      'conversation_count', (select count(*)::integer from public.chat_custom_list_items cli where cli.list_id = cl.id and cli.user_id = uid and private.can_access_chat_conversation(cli.conversation_id,uid)),
      'created_at', cl.created_at
    ) order by cl.created_at asc)
    from public.chat_custom_lists cl where cl.user_id = uid
  ), '[]'::jsonb);
end;
$$;


-- Explicit idempotent read receipt: only records through the last authorized rendered
-- message; concurrent newer messages remain unread. Lock conversation against send.
create or replace function public.mark_chat_conversation_seen(p_conversation_id uuid, p_message_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  uid uuid:=auth.uid();
  conv public.chat_conversations%rowtype;
  boundary public.chat_messages%rowtype;
  seen_count integer;
  unread integer;
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  select * into conv from public.chat_conversations where id=p_conversation_id for update;
  if conv.id is null or not private.can_access_chat_conversation(conv.id,uid) then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if private.chat_dm_blocked(conv.id) then raise exception 'USER_BLOCKED' using errcode='42501'; end if;
  select * into boundary from public.chat_messages where id=p_message_id and conversation_id=conv.id and deleted_at is null;
  if boundary.id is null or not private.chat_message_visible(boundary.id,uid) then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  seen_count:=greatest(0,conv.message_count-(select count(*)::integer from public.chat_messages m where m.conversation_id=conv.id and (m.created_at,m.id)>(boundary.created_at,boundary.id)));
  insert into public.chat_participant_states(conversation_id,user_id,last_read_at,last_read_message_count,marked_unread,updated_at)
  values(conv.id,uid,boundary.created_at,seen_count,false,clock_timestamp())
  on conflict (conversation_id,user_id) do update set
    last_read_at=greatest(chat_participant_states.last_read_at,excluded.last_read_at),
    last_read_message_count=greatest(chat_participant_states.last_read_message_count,excluded.last_read_message_count),
    marked_unread=false,updated_at=clock_timestamp()
  where chat_participant_states.marked_unread or chat_participant_states.last_read_at is null
    or chat_participant_states.last_read_at<excluded.last_read_at or chat_participant_states.last_read_message_count<excluded.last_read_message_count;
  update public.notifications n set read_at=coalesce(n.read_at,clock_timestamp())
  where n.user_id=uid and n.read_at is null and n.kind in ('chat_message','chat_mention')
    and n.payload->>'conversation_id'=conv.id::text and exists (
      select 1 from public.chat_messages m where m.id::text=n.payload->>'message_id'
        and m.conversation_id=conv.id and (m.created_at,m.id)<=(boundary.created_at,boundary.id));
  select greatest(0,conv.message_count-ps.last_read_message_count) into unread from public.chat_participant_states ps
    where ps.conversation_id=conv.id and ps.user_id=uid;
  return jsonb_build_object('conversation_id',conv.id,'unread_count',coalesce(unread,0),'marked_unread',false);
end;
$$;
revoke all on function public.mark_chat_conversation_seen(uuid,uuid) from public, anon, authenticated;
grant execute on function public.mark_chat_conversation_seen(uuid,uuid) to authenticated;

-- Explicit manual "mark as read" remains available; no ordinary read calls it.
create or replace function public.mark_chat_conversation_read(p_conversation_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid:=auth.uid(); conv public.chat_conversations%rowtype; latest uuid;
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  select * into conv from public.chat_conversations where id=p_conversation_id for update;
  if conv.id is null or not private.can_access_chat_conversation(conv.id,uid) then raise exception 'NOT_AUTHORIZED' using errcode='42501'; end if;
  if private.chat_dm_blocked(conv.id) then raise exception 'USER_BLOCKED' using errcode='42501'; end if;
  select id into latest from public.chat_messages m where m.conversation_id=conv.id and private.chat_message_visible(m.id,uid)
    order by m.created_at desc,m.id desc limit 1;
  if latest is not null then return public.mark_chat_conversation_seen(conv.id,latest); end if;
  insert into public.chat_participant_states(conversation_id,user_id,last_read_message_count,marked_unread)
    values(conv.id,uid,conv.message_count,false)
    on conflict(conversation_id,user_id) do update set last_read_message_count=excluded.last_read_message_count,marked_unread=false
    where chat_participant_states.marked_unread or chat_participant_states.last_read_message_count<excluded.last_read_message_count;
  return jsonb_build_object('conversation_id',conv.id,'unread_count',0,'marked_unread',false);
end;
$$;

-- Chat notifications retain an internal reference, not a second copy of chat text.
create or replace function private.scrub_chat_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind in ('chat_message','chat_mention') then
    new.payload:=jsonb_strip_nulls(jsonb_build_object('conversation_id',new.payload->'conversation_id','message_id',new.payload->'message_id'));
  end if;
  return new;
end;
$$;
revoke all on function private.scrub_chat_notification() from public, anon, authenticated;
drop trigger if exists chat_notification_minimize on public.notifications;
create trigger chat_notification_minimize before insert or update on public.notifications
  for each row execute function private.scrub_chat_notification();
update public.notifications set payload=jsonb_strip_nulls(jsonb_build_object('conversation_id',payload->'conversation_id','message_id',payload->'message_id'))
  where kind in ('chat_message','chat_mention');

create or replace function private.chat_notice_message_id(p_payload jsonb)
returns uuid language sql immutable set search_path='' as $$
  select case when p_payload->>'message_id' ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    then (p_payload->>'message_id')::uuid else null end;
$$;
revoke all on function private.chat_notice_message_id(jsonb) from public, anon, authenticated;

create or replace function private.chat_notice_visible(p_payload jsonb,p_uid uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.chat_messages m where m.id=private.chat_notice_message_id(p_payload)
      and m.conversation_id::text=p_payload->>'conversation_id'
      and private.chat_message_visible(m.id,p_uid) and not private.chat_dm_blocked(m.conversation_id)
      and not exists (select 1 from public.user_blocks b where
        (b.blocker_id=m.sender_id and b.blocked_id=p_uid) or (b.blocker_id=p_uid and b.blocked_id=m.sender_id))
  );
$$;
revoke all on function private.chat_notice_visible(jsonb,uuid) from public, anon, authenticated;
create or replace function private.chat_current_user_notice_visible(p_payload jsonb)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and public.session_mfa_satisfied() and private.chat_notice_visible(p_payload,auth.uid());
$$;
revoke all on function private.chat_current_user_notice_visible(jsonb) from public, anon, authenticated;
grant execute on function private.chat_current_user_notice_visible(jsonb) to authenticated;
drop policy if exists notifications_owner_select on public.notifications;
create policy notifications_owner_select on public.notifications for select to authenticated using (
  user_id=(select auth.uid()) and (kind not in ('chat_message','chat_mention') or private.chat_current_user_notice_visible(payload)));

create or replace function private.chat_notice_payload(p_payload jsonb,p_uid uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce((
    select jsonb_build_object(
      'conversation_id',c.id,'message_id',m.id,'conversation_kind',c.kind,
      'team_id',c.team_id,'conversation_title',case when c.kind='team' then t.name else '' end,
      'actor_username',p.username,'actor_name',coalesce(p.display_name,''),
      'preview',left(regexp_replace(m.body,'\s+',' ','g'),100)
    ) from public.chat_messages m join public.chat_conversations c on c.id=m.conversation_id
      left join public.teams t on t.id=c.team_id
      left join public.profiles p on p.id=m.sender_id
    where m.id=private.chat_notice_message_id(p_payload) and private.chat_notice_visible(p_payload,p_uid)
  ),jsonb_build_object('unavailable',true));
$$;
revoke all on function private.chat_notice_payload(jsonb,uuid) from public, anon, authenticated;

create or replace function public.list_notifications(p_limit integer default 30)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); safe_limit integer:=least(greatest(coalesce(p_limit,30),1),50);
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(row_json order by created_at desc) from (
    select n.created_at,jsonb_build_object(
      'id',n.id,'kind',n.kind,
      'actor_id',case when n.kind in ('chat_message','chat_mention') and not private.chat_notice_visible(n.payload,uid) then null else n.actor_id end,
      'entity_type',case when n.kind in ('chat_message','chat_mention') and not private.chat_notice_visible(n.payload,uid) then '' else n.entity_type end,
      'entity_id',case when n.kind in ('chat_message','chat_mention') and not private.chat_notice_visible(n.payload,uid) then null else n.entity_id end,
      'payload',case when n.kind in ('chat_message','chat_mention') then private.chat_notice_payload(n.payload,uid) else n.payload end,
      'read_at',case when n.kind in ('chat_message','chat_mention') and not private.chat_notice_visible(n.payload,uid) then coalesce(n.read_at,n.created_at) else n.read_at end,
      'created_at',n.created_at
    ) row_json from public.notifications n where n.user_id=uid order by n.created_at desc limit safe_limit
  ) sub),'[]'::jsonb);
end;
$$;

-- Actual content must remain in the RLS-filtered message table, not in broad
-- Realtime stream publication. Client uses authorized RPC reads after private signal.
do $$ declare t text; begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime' and puballtables) then
    raise exception 'CHAT_PRIVACY_PUBLICATION_REVIEW_REQUIRED';
  end if;
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    foreach t in array array['chat_messages','chat_conversations','chat_message_reactions','chat_participant_states','notifications','social_invitations'] loop
      if exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
        execute format('alter publication supabase_realtime drop table public.%I',t);
      end if;
    end loop;
  end if;
end $$;

commit;

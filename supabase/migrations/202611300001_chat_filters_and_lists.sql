-- Forward migration for conversation filters and custom lists.
-- The original chat migration was already applied before these capabilities were added.
begin;

-- Chat summaries now carry profile photos. Older production projects applied the
-- profile migration before this column was introduced, so keep the dependency
-- forward-compatible here as well.
alter table public.profiles
  add column if not exists avatar_url text not null default '' check (length(avatar_url) <= 65536);

alter table public.chat_participant_states
  add column if not exists favorited boolean not null default false,
  add column if not exists marked_unread boolean not null default false,
  add column if not exists cleared_at timestamptz,
  add column if not exists deleted_at timestamptz;

create table if not exists public.chat_custom_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

create unique index if not exists chat_custom_lists_user_name_unique
  on public.chat_custom_lists (user_id, lower(btrim(name)));

create table if not exists public.chat_custom_list_items (
  list_id uuid not null references public.chat_custom_lists(id) on delete cascade,
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (list_id, conversation_id)
);

create index if not exists chat_custom_list_items_user_conv_idx
  on public.chat_custom_list_items (user_id, conversation_id);

alter table public.chat_custom_lists enable row level security;
alter table public.chat_custom_list_items enable row level security;

drop policy if exists require_verified_mfa on public.chat_custom_lists;
create policy require_verified_mfa on public.chat_custom_lists as restrictive for all to authenticated
  using (public.session_mfa_satisfied())
  with check (public.session_mfa_satisfied());

drop policy if exists chat_custom_lists_self_select on public.chat_custom_lists;
create policy chat_custom_lists_self_select on public.chat_custom_lists
  for select to authenticated using (user_id = auth.uid());

drop policy if exists require_verified_mfa on public.chat_custom_list_items;
create policy require_verified_mfa on public.chat_custom_list_items as restrictive for all to authenticated
  using (public.session_mfa_satisfied())
  with check (public.session_mfa_satisfied());

drop policy if exists chat_custom_list_items_self_select on public.chat_custom_list_items;
create policy chat_custom_list_items_self_select on public.chat_custom_list_items
  for select to authenticated using (user_id = auth.uid());

revoke all on table public.chat_custom_lists, public.chat_custom_list_items from public, anon, authenticated;
grant select on table public.chat_custom_lists, public.chat_custom_list_items to authenticated;
grant all on table public.chat_custom_lists, public.chat_custom_list_items to service_role;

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
      and coalesce(pulf.is_focusing, false)
      and (pulf.ends_at is null or pulf.ends_at > clock_timestamp())
    ) else false end,
    'peer_focus_label', case when c.kind = 'dm'
      and coalesce(puss.show_focus_status, true)
      and coalesce(pulf.is_focusing, false)
      and (pulf.ends_at is null or pulf.ends_at > clock_timestamp())
      then coalesce(pulf.focus_label, '') else '' end,
    'last_message_at', case when ps.cleared_at is not null and (c.last_message_at is null or c.last_message_at <= ps.cleared_at) then null else c.last_message_at end,
    'last_message_preview', case when ps.cleared_at is not null and (c.last_message_at is null or c.last_message_at <= ps.cleared_at) then '' else coalesce(c.last_message_preview, '') end,
    'last_sender_id', case when ps.cleared_at is not null and (c.last_message_at is null or c.last_message_at <= ps.cleared_at) then null else c.last_sender_id end,
    'last_sender_name', case
      when ps.cleared_at is not null and (c.last_message_at is null or c.last_message_at <= ps.cleared_at) then ''
      when c.last_sender_id is null then ''
      else coalesce(nullif(btrim(lp.display_name), ''), case when lp.username is not null then '@' || lp.username else '' end)
    end,
    'message_count', c.message_count,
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
  left join public.profiles lp on lp.id = c.last_sender_id
  left join public.chat_participant_states ps on ps.conversation_id = c.id and ps.user_id = p_uid
  where c.id = p_conversation_id;
$$;
revoke all on function private.chat_conversation_summary_json(uuid, uuid) from public, anon, authenticated;

create or replace function public.list_chat_conversations(p_search text default '', p_filter text default 'all')
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  q text := lower(btrim(coalesce(p_search, '')));
  raw_flt text := btrim(coalesce(p_filter, 'all'));
  flt text := case
    when raw_flt in ('all', 'unread', 'favorites', 'dm', 'team', 'archived') then raw_flt
    when raw_flt like 'list:%' then 'custom_list'
    else 'all'
  end;
  target_list_id uuid := case
    when raw_flt ~ '^list:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then substring(raw_flt from 6)::uuid
    else null
  end;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  insert into public.chat_conversations (kind, team_id)
  select 'team', tm.team_id
  from public.team_members tm
  join public.teams t on t.id = tm.team_id
  where tm.user_id = uid and t.archived_at is null
  on conflict do nothing;

  return coalesce((
    select jsonb_agg(item.summary order by
      (item.summary->>'pinned')::boolean desc,
      coalesce((item.summary->>'last_message_at')::timestamptz, (item.summary->>'created_at')::timestamptz) desc,
      (item.summary->>'created_at')::timestamptz desc
    )
    from (
      select c.id as conv_id, c.last_message_at as raw_last_message_at,
        ps.deleted_at as user_deleted_at, ps.cleared_at as user_cleared_at,
        private.chat_conversation_summary_json(c.id, uid) as summary
      from public.chat_conversations c
      left join public.chat_participant_states ps on ps.conversation_id = c.id and ps.user_id = uid
      where private.can_access_chat_conversation(c.id, uid)
    ) item
    where (item.user_deleted_at is null or (item.raw_last_message_at is not null and item.raw_last_message_at > item.user_deleted_at))
      and (
        (flt = 'archived' and (item.summary->>'archived')::boolean = true)
        or (flt <> 'archived' and (item.summary->>'archived')::boolean = false and (
          flt = 'all'
          or (flt = 'dm' and item.summary->>'kind' = 'dm')
          or (flt = 'team' and item.summary->>'kind' = 'team')
          or (flt = 'unread' and (item.summary->>'unread_count')::integer > 0)
          or (flt = 'favorites' and (item.summary->>'favorited')::boolean = true)
          or (flt = 'custom_list' and target_list_id is not null and exists (
            select 1 from public.chat_custom_list_items cli
            where cli.list_id = target_list_id and cli.conversation_id = item.conv_id and cli.user_id = uid
          ))
        ))
      )
      and (q = ''
        or lower(coalesce(item.summary->>'title', '')) like '%' || q || '%'
        or lower(coalesce(item.summary->>'peer_username', '')) like '%' || replace(q, '@', '') || '%'
        or lower(coalesce(item.summary->>'team_group_code', '')) like '%' || replace(q, '#', '') || '%'
        or lower(coalesce(item.summary->>'last_message_preview', '')) like '%' || q || '%'
        or exists (
          select 1 from public.chat_messages m
          where m.conversation_id = item.conv_id and m.deleted_at is null
            and (item.user_cleared_at is null or m.created_at > item.user_cleared_at)
            and (lower(m.body) like '%' || q || '%' or lower(coalesce(m.context_title, '')) like '%' || q || '%')
        )
      )
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.list_chat_conversations(text, text) from public, anon, authenticated;
grant execute on function public.list_chat_conversations(text, text) to authenticated;

drop function if exists public.update_chat_conversation_state(uuid, boolean, boolean, text);
create or replace function public.update_chat_conversation_state(
  p_conversation_id uuid,
  p_muted boolean default null,
  p_pinned boolean default null,
  p_topic text default null,
  p_favorited boolean default null,
  p_archived boolean default null,
  p_marked_unread boolean default null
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
  caller_role text;
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into conv from public.chat_conversations where id = p_conversation_id for update;
  if conv.id is null or not private.can_access_chat_conversation(conv.id, uid) then raise exception 'NOT_AUTHORIZED' using errcode = '42501'; end if;

  if p_muted is not null or p_pinned is not null or p_favorited is not null or p_archived is not null or p_marked_unread is not null then
    insert into public.chat_participant_states (
      conversation_id, user_id, last_read_message_count, muted, pinned, favorited, marked_unread, archived_at, updated_at
    ) values (
      conv.id, uid,
      case when p_marked_unread = false then conv.message_count else greatest(0, conv.message_count - case when p_marked_unread = true then 1 else 0 end) end,
      coalesce(p_muted, false), coalesce(p_pinned, false), coalesce(p_favorited, false), coalesce(p_marked_unread, false),
      case when p_archived = true then clock_timestamp() else null end, clock_timestamp()
    )
    on conflict (conversation_id, user_id) do update set
      muted = coalesce(p_muted, chat_participant_states.muted),
      pinned = coalesce(p_pinned, chat_participant_states.pinned),
      favorited = coalesce(p_favorited, chat_participant_states.favorited),
      marked_unread = coalesce(p_marked_unread, chat_participant_states.marked_unread),
      last_read_message_count = case when p_marked_unread = false then conv.message_count else chat_participant_states.last_read_message_count end,
      archived_at = case
        when p_archived = true then coalesce(chat_participant_states.archived_at, clock_timestamp())
        when p_archived = false then null else chat_participant_states.archived_at end,
      updated_at = clock_timestamp();
  end if;

  if p_topic is not null then
    if conv.kind = 'team' then
      caller_role := private.team_member_role(conv.team_id, uid);
      if coalesce(caller_role, '') not in ('owner', 'admin') then raise exception 'TEAM_ADMIN_REQUIRED' using errcode = '42501'; end if;
    end if;
    update public.chat_conversations set topic = left(btrim(p_topic), 280), updated_at = clock_timestamp() where id = conv.id;
  end if;
  return private.chat_conversation_summary_json(conv.id, uid);
end;
$$;
revoke all on function public.update_chat_conversation_state(uuid, boolean, boolean, text, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.update_chat_conversation_state(uuid, boolean, boolean, text, boolean, boolean, boolean) to authenticated;

create or replace function public.list_chat_custom_lists()
returns jsonb language plpgsql stable security definer set search_path = public, private, pg_temp
as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', cl.id, 'name', cl.name,
      'conversation_ids', coalesce((select jsonb_agg(cli.conversation_id order by cli.created_at asc) from public.chat_custom_list_items cli where cli.list_id = cl.id and cli.user_id = uid), '[]'::jsonb),
      'conversation_count', (select count(*)::integer from public.chat_custom_list_items cli where cli.list_id = cl.id and cli.user_id = uid),
      'created_at', cl.created_at
    ) order by cl.created_at asc)
    from public.chat_custom_lists cl where cl.user_id = uid
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.list_chat_custom_lists() from public, anon, authenticated;
grant execute on function public.list_chat_custom_lists() to authenticated;

create or replace function public.create_chat_custom_list(p_name text, p_conversation_ids uuid[] default '{}')
returns jsonb language plpgsql volatile security definer set search_path = public, private, pg_temp
as $$
declare uid uuid := auth.uid(); cleaned_name text := btrim(coalesce(p_name, '')); new_list_id uuid; cid uuid;
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  if length(cleaned_name) < 1 or length(cleaned_name) > 40 then raise exception 'INVALID_LIST_NAME' using errcode = '22023'; end if;
  if (select count(*) from public.chat_custom_lists where user_id = uid) >= 20 then raise exception 'LIST_LIMIT_REACHED' using errcode = 'P0001'; end if;
  if exists (select 1 from public.chat_custom_lists where user_id = uid and lower(btrim(name)) = lower(cleaned_name)) then raise exception 'DUPLICATE_LIST_NAME' using errcode = '23505'; end if;
  insert into public.chat_custom_lists (user_id, name) values (uid, cleaned_name) returning id into new_list_id;
  if p_conversation_ids is not null and array_length(p_conversation_ids, 1) > 0 then
    foreach cid in array p_conversation_ids loop
      if cid is not null and private.can_access_chat_conversation(cid, uid) then
        insert into public.chat_custom_list_items (list_id, conversation_id, user_id) values (new_list_id, cid, uid) on conflict do nothing;
      end if;
    end loop;
  end if;
  return jsonb_build_object(
    'id', new_list_id, 'name', cleaned_name,
    'conversation_ids', coalesce((select jsonb_agg(cli.conversation_id order by cli.created_at asc) from public.chat_custom_list_items cli where cli.list_id = new_list_id and cli.user_id = uid), '[]'::jsonb),
    'conversation_count', (select count(*)::integer from public.chat_custom_list_items cli where cli.list_id = new_list_id and cli.user_id = uid),
    'created_at', clock_timestamp()
  );
end;
$$;
revoke all on function public.create_chat_custom_list(text, uuid[]) from public, anon, authenticated;
grant execute on function public.create_chat_custom_list(text, uuid[]) to authenticated;

create or replace function public.delete_chat_custom_list(p_list_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public, private, pg_temp
as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  delete from public.chat_custom_lists where id = p_list_id and user_id = uid;
  return jsonb_build_object('deleted', true, 'id', p_list_id);
end;
$$;
revoke all on function public.delete_chat_custom_list(uuid) from public, anon, authenticated;
grant execute on function public.delete_chat_custom_list(uuid) to authenticated;

create or replace function public.toggle_chat_conversation_in_list(p_list_id uuid, p_conversation_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = public, private, pg_temp
as $$
declare uid uuid := auth.uid(); lst public.chat_custom_lists%rowtype; added boolean;
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode = '42501'; end if;
  select * into lst from public.chat_custom_lists where id = p_list_id and user_id = uid;
  if lst.id is null then raise exception 'LIST_NOT_FOUND' using errcode = 'P0002'; end if;
  if not private.can_access_chat_conversation(p_conversation_id, uid) then raise exception 'NOT_AUTHORIZED' using errcode = '42501'; end if;
  if exists (select 1 from public.chat_custom_list_items where list_id = lst.id and conversation_id = p_conversation_id and user_id = uid) then
    delete from public.chat_custom_list_items where list_id = lst.id and conversation_id = p_conversation_id and user_id = uid;
    added := false;
  else
    insert into public.chat_custom_list_items (list_id, conversation_id, user_id) values (lst.id, p_conversation_id, uid) on conflict do nothing;
    added := true;
  end if;
  return jsonb_build_object('list_id', lst.id, 'conversation_id', p_conversation_id, 'added', added, 'conversation', private.chat_conversation_summary_json(p_conversation_id, uid));
end;
$$;
revoke all on function public.toggle_chat_conversation_in_list(uuid, uuid) from public, anon, authenticated;
grant execute on function public.toggle_chat_conversation_in_list(uuid, uuid) to authenticated;

commit;

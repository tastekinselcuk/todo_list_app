-- Chat & Real-Time Messaging System (DM + Group/Team Channels)
-- Apply after 202611230001_community_study_groups.sql.
begin;

-- 1. Core conversations table (canonical 1:1 DMs and unified team/group channels)
create table if not exists public.chat_conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('dm', 'team')),
  team_id uuid references public.teams(id) on delete cascade,
  dm_user_a uuid references auth.users(id) on delete cascade,
  dm_user_b uuid references auth.users(id) on delete cascade,
  title text not null default '' check (length(title) <= 120),
  topic text not null default '' check (length(topic) <= 280),
  last_message_at timestamptz,
  last_message_preview text not null default '' check (length(last_message_preview) <= 240),
  last_sender_id uuid references auth.users(id) on delete set null,
  message_count integer not null default 0 check (message_count >= 0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint chat_conversations_kind_shape_check check (
    (kind = 'team' and team_id is not null and dm_user_a is null and dm_user_b is null)
    or (kind = 'dm' and team_id is null and dm_user_a is not null and dm_user_b is not null and dm_user_a < dm_user_b)
  )
);

create unique index if not exists chat_conversations_team_unique
  on public.chat_conversations (team_id)
  where kind = 'team';

create unique index if not exists chat_conversations_dm_unique
  on public.chat_conversations (dm_user_a, dm_user_b)
  where kind = 'dm';

create index if not exists chat_conversations_activity_idx
  on public.chat_conversations (last_message_at desc nulls last, created_at desc);

-- 2. Per-user read receipts, mute, pin, favorite, archive, clear, and delete states
create table if not exists public.chat_participant_states (
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_read_at timestamptz not null default clock_timestamp(),
  last_read_message_count integer not null default 0 check (last_read_message_count >= 0),
  muted boolean not null default false,
  pinned boolean not null default false,
  favorited boolean not null default false,
  marked_unread boolean not null default false,
  archived_at timestamptz,
  cleared_at timestamptz,
  deleted_at timestamptz,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (conversation_id, user_id)
);

alter table public.chat_participant_states
  add column if not exists favorited boolean not null default false,
  add column if not exists marked_unread boolean not null default false,
  add column if not exists cleared_at timestamptz,
  add column if not exists deleted_at timestamptz;

create index if not exists chat_participant_states_user_idx
  on public.chat_participant_states (user_id, pinned desc, updated_at desc);

-- 2b. User-defined custom conversation lists (WhatsApp Custom Lists / "Listeye ekle" & "+ Yeni liste")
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

-- 3. Messages with inline replies, work/study context links, @mentions, and pins
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 4000),
  reply_to_id uuid references public.chat_messages(id) on delete set null,
  context_kind text not null default 'none' check (context_kind in ('none', 'task', 'resource', 'focus_session')),
  context_id uuid,
  context_title text not null default '' check (length(context_title) <= 160),
  context_module text not null default '' check (length(context_module) <= 40),
  mentions uuid[] not null default '{}',
  is_pinned boolean not null default false,
  pinned_by uuid references auth.users(id) on delete set null,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);

create index if not exists chat_messages_conv_created_idx
  on public.chat_messages (conversation_id, created_at desc)
  where deleted_at is null;

create index if not exists chat_messages_conv_pinned_idx
  on public.chat_messages (conversation_id, created_at desc)
  where deleted_at is null and is_pinned = true;

-- 4. Lightweight emoji reactions (WhatsApp-style quick defaults + expanded palette)
create table if not exists public.chat_message_reactions (
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null constraint chat_message_reactions_emoji_check check (emoji in (
    '👍', '❤️', '😂', '😮', '😢', '🙏',
    '🔥', '🎯', '👏', '✅', '🎉', '🚀',
    '💯', '🤔', '🙌', '✨', '💪', '📚',
    '🧠', '☕', '⚡', '🥳', '😎', '🤝'
  )),
  created_at timestamptz not null default clock_timestamp(),
  primary key (message_id, user_id, emoji)
);

-- Idempotent check-constraint refresh when re-running on existing databases
do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.chat_message_reactions'::regclass
      and contype = 'c'
  loop
    execute format('alter table public.chat_message_reactions drop constraint %I', c_name);
  end loop;
  alter table public.chat_message_reactions
    add constraint chat_message_reactions_emoji_check check (emoji in (
      '👍', '❤️', '😂', '😮', '😢', '🙏',
      '🔥', '🎯', '👏', '✅', '🎉', '🚀',
      '💯', '🤔', '🙌', '✨', '💪', '📚',
      '🧠', '☕', '⚡', '🥳', '😎', '🤝'
    ));
end
$$;

create index if not exists chat_message_reactions_msg_idx
  on public.chat_message_reactions (message_id);

-- 5. Extend notification kinds for chat direct messages & group @mentions
alter table public.notifications
  drop constraint if exists notifications_kind_check;

alter table public.notifications
  add constraint notifications_kind_check
  check (kind in (
    'invitation_received',
    'invitation_accepted',
    'task_assigned',
    'task_status_changed',
    'focus_room_invite',
    'team_join_request',
    'team_join_approved',
    'team_announcement',
    'chat_message',
    'chat_mention',
    'system'
  ));

-- 6. Access helper & strict RLS on all chat tables
create or replace function private.can_access_chat_conversation(p_conversation_id uuid, p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select exists (
    select 1
    from public.chat_conversations c
    left join public.teams t on t.id = c.team_id
    where c.id = p_conversation_id
      and (
        (c.kind = 'dm' and (c.dm_user_a = p_uid or c.dm_user_b = p_uid))
        or (
          c.kind = 'team'
          and t.id is not null
          and t.archived_at is null
          and private.is_team_member(c.team_id, p_uid)
        )
      )
  );
$$;
grant usage on schema private to authenticated;
revoke all on function private.can_access_chat_conversation(uuid, uuid) from public, anon;
grant execute on function private.can_access_chat_conversation(uuid, uuid) to authenticated;

alter table public.chat_conversations enable row level security;
alter table public.chat_participant_states enable row level security;
alter table public.chat_custom_lists enable row level security;
alter table public.chat_custom_list_items enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_message_reactions enable row level security;

drop policy if exists require_verified_mfa on public.chat_conversations;
create policy require_verified_mfa on public.chat_conversations as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists chat_conversations_member_select on public.chat_conversations;
create policy chat_conversations_member_select on public.chat_conversations
  for select to authenticated
  using (private.can_access_chat_conversation(id, auth.uid()));

drop policy if exists require_verified_mfa on public.chat_participant_states;
create policy require_verified_mfa on public.chat_participant_states as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists chat_participant_states_self_select on public.chat_participant_states;
create policy chat_participant_states_self_select on public.chat_participant_states
  for select to authenticated
  using (user_id = auth.uid() and private.can_access_chat_conversation(conversation_id, auth.uid()));

drop policy if exists require_verified_mfa on public.chat_custom_lists;
create policy require_verified_mfa on public.chat_custom_lists as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists chat_custom_lists_self_select on public.chat_custom_lists;
create policy chat_custom_lists_self_select on public.chat_custom_lists
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists require_verified_mfa on public.chat_custom_list_items;
create policy require_verified_mfa on public.chat_custom_list_items as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists chat_custom_list_items_self_select on public.chat_custom_list_items;
create policy chat_custom_list_items_self_select on public.chat_custom_list_items
  for select to authenticated
  using (user_id = auth.uid() and private.can_access_chat_conversation(conversation_id, auth.uid()));

drop policy if exists require_verified_mfa on public.chat_messages;
create policy require_verified_mfa on public.chat_messages as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists chat_messages_member_select on public.chat_messages;
create policy chat_messages_member_select on public.chat_messages
  for select to authenticated
  using (deleted_at is null and private.can_access_chat_conversation(conversation_id, auth.uid()));

drop policy if exists require_verified_mfa on public.chat_message_reactions;
create policy require_verified_mfa on public.chat_message_reactions as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists chat_message_reactions_member_select on public.chat_message_reactions;
create policy chat_message_reactions_member_select on public.chat_message_reactions
  for select to authenticated
  using (
    exists (
      select 1 from public.chat_messages m
      where m.id = message_id
        and m.deleted_at is null
        and private.can_access_chat_conversation(m.conversation_id, auth.uid())
    )
  );

revoke all on table
  public.chat_conversations,
  public.chat_participant_states,
  public.chat_custom_lists,
  public.chat_custom_list_items,
  public.chat_messages,
  public.chat_message_reactions
from public, anon, authenticated;

grant select on table
  public.chat_conversations,
  public.chat_participant_states,
  public.chat_custom_lists,
  public.chat_custom_list_items,
  public.chat_messages,
  public.chat_message_reactions
to authenticated;

grant all on table
  public.chat_conversations,
  public.chat_participant_states,
  public.chat_custom_lists,
  public.chat_custom_list_items,
  public.chat_messages,
  public.chat_message_reactions
to service_role;

-- 7. Internal JSON builders to keep RPC outputs DRY and consistent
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
      else coalesce(
        nullif(btrim(pp.display_name), ''),
        case when pp.username is not null then '@' || pp.username else 'Member' end
      )
    end,
    'topic', coalesce(c.topic, ''),
    'avatar_tone', case
      when c.kind = 'team' then coalesce(t.avatar_tone, 'indigo')
      else coalesce(pp.avatar_tone, 'slate')
    end,
    'avatar_url', case
      when c.kind = 'team' then coalesce(t.avatar_url, '')
      else coalesce(pp.avatar_url, '')
    end,
    'peer_user_id', case
      when c.kind = 'dm' then (case when c.dm_user_a = p_uid then c.dm_user_b else c.dm_user_a end)
      else null
    end,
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
      then coalesce(pulf.focus_label, '')
      else ''
    end,
    'last_message_at', case
      when ps.cleared_at is not null and (c.last_message_at is null or c.last_message_at <= ps.cleared_at) then null
      else c.last_message_at
    end,
    'last_message_preview', case
      when ps.cleared_at is not null and (c.last_message_at is null or c.last_message_at <= ps.cleared_at) then ''
      else coalesce(c.last_message_preview, '')
    end,
    'last_sender_id', case
      when ps.cleared_at is not null and (c.last_message_at is null or c.last_message_at <= ps.cleared_at) then null
      else c.last_sender_id
    end,
    'last_sender_name', case
      when ps.cleared_at is not null and (c.last_message_at is null or c.last_message_at <= ps.cleared_at) then ''
      when c.last_sender_id is null then ''
      else coalesce(
        nullif(btrim(lp.display_name), ''),
        case when lp.username is not null then '@' || lp.username else '' end
      )
    end,
    'message_count', c.message_count,
    'unread_count', case
      when greatest(0, c.message_count - coalesce(ps.last_read_message_count, 0)) > 0
        then greatest(0, c.message_count - coalesce(ps.last_read_message_count, 0))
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
    'is_peer_blocked', case
      when c.kind = 'dm' then exists (
        select 1 from public.user_blocks ub
        where ub.blocker_id = p_uid
          and ub.blocked_id = (case when c.dm_user_a = p_uid then c.dm_user_b else c.dm_user_a end)
      )
      else false
    end,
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
revoke all on function private.chat_message_json(uuid, uuid) from public, anon, authenticated;

-- 8. Conversation discovery, auto-provisioning for team channels & DM privacy guard
create or replace function public.list_chat_conversations(
  p_search text default '',
  p_filter text default 'all'
)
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
    when raw_flt ~ '^list:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then substring(raw_flt from 6)::uuid
    else null
  end;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  -- Ensure every active team/study group the caller belongs to has a unified team channel row
  insert into public.chat_conversations (kind, team_id)
  select 'team', tm.team_id
  from public.team_members tm
  join public.teams t on t.id = tm.team_id
  where tm.user_id = uid
    and t.archived_at is null
  on conflict do nothing;

  return coalesce((
    select jsonb_agg(item.summary order by
      (item.summary->>'pinned')::boolean desc,
      coalesce((item.summary->>'last_message_at')::timestamptz, (item.summary->>'created_at')::timestamptz) desc,
      (item.summary->>'created_at')::timestamptz desc
    )
    from (
      select
        c.id as conv_id,
        c.last_message_at as raw_last_message_at,
        ps.deleted_at as user_deleted_at,
        ps.cleared_at as user_cleared_at,
        private.chat_conversation_summary_json(c.id, uid) as summary
      from public.chat_conversations c
      left join public.chat_participant_states ps on ps.conversation_id = c.id and ps.user_id = uid
      where private.can_access_chat_conversation(c.id, uid)
    ) item
    where (
        item.user_deleted_at is null
        or (item.raw_last_message_at is not null and item.raw_last_message_at > item.user_deleted_at)
      )
      and (
        (flt = 'archived' and (item.summary->>'archived')::boolean = true)
        or (
          flt <> 'archived'
          and (item.summary->>'archived')::boolean = false
          and (
            flt = 'all'
            or (flt = 'dm' and item.summary->>'kind' = 'dm')
            or (flt = 'team' and item.summary->>'kind' = 'team')
            or (flt = 'unread' and (item.summary->>'unread_count')::integer > 0)
            or (flt = 'favorites' and (item.summary->>'favorited')::boolean = true)
            or (
              flt = 'custom_list'
              and target_list_id is not null
              and exists (
                select 1 from public.chat_custom_list_items cli
                where cli.list_id = target_list_id
                  and cli.conversation_id = item.conv_id
                  and cli.user_id = uid
              )
            )
          )
        )
      )
      and (
        q = ''
        or lower(coalesce(item.summary->>'title', '')) like '%' || q || '%'
        or lower(coalesce(item.summary->>'peer_username', '')) like '%' || replace(q, '@', '') || '%'
        or lower(coalesce(item.summary->>'team_group_code', '')) like '%' || replace(q, '#', '') || '%'
        or lower(coalesce(item.summary->>'last_message_preview', '')) like '%' || q || '%'
        or exists (
          select 1
          from public.chat_messages m
          where m.conversation_id = item.conv_id
            and m.deleted_at is null
            and (item.user_cleared_at is null or m.created_at > item.user_cleared_at)
            and (
              lower(m.body) like '%' || q || '%'
              or lower(coalesce(m.context_title, '')) like '%' || q || '%'
            )
        )
      )
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.list_chat_conversations(text, text) from public, anon, authenticated;
grant execute on function public.list_chat_conversations(text, text) to authenticated;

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
revoke all on function public.open_or_create_dm_conversation(uuid) from public, anon, authenticated;
grant execute on function public.open_or_create_dm_conversation(uuid) to authenticated;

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
revoke all on function public.open_or_create_team_conversation(uuid) from public, anon, authenticated;
grant execute on function public.open_or_create_team_conversation(uuid) to authenticated;

-- 9. Listing messages & read receipt update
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
revoke all on function public.list_chat_messages(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.list_chat_messages(uuid, integer, text) to authenticated;

-- 10. Sending, editing, deleting, reacting, and pinning messages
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
revoke all on function public.send_chat_message(uuid, text, uuid, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.send_chat_message(uuid, text, uuid, text, uuid, text, text) to authenticated;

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
  if msg.sender_id <> uid or not private.can_access_chat_conversation(msg.conversation_id, uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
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
revoke all on function public.edit_chat_message(uuid, text) from public, anon, authenticated;
grant execute on function public.edit_chat_message(uuid, text) to authenticated;

create or replace function public.delete_chat_message(p_message_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  msg public.chat_messages%rowtype;
  conv public.chat_conversations%rowtype;
  caller_role text;
  latest_msg record;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into msg from public.chat_messages where id = p_message_id and deleted_at is null for update;
  if msg.id is null then
    raise exception 'MESSAGE_NOT_FOUND' using errcode = 'P0002';
  end if;

  select * into conv from public.chat_conversations where id = msg.conversation_id for update;
  if conv.id is null or not private.can_access_chat_conversation(conv.id, uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  caller_role := case when conv.kind = 'team' then private.team_member_role(conv.team_id, uid) else null end;
  if msg.sender_id <> uid and coalesce(caller_role, '') not in ('owner', 'admin') then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  update public.chat_messages
  set deleted_at = clock_timestamp(), is_pinned = false
  where id = msg.id;

  select id, body, sender_id, created_at into latest_msg
  from public.chat_messages
  where conversation_id = conv.id and deleted_at is null
  order by created_at desc
  limit 1;

  if latest_msg.id is null then
    update public.chat_conversations
    set last_message_at = null,
        last_message_preview = '',
        last_sender_id = null,
        updated_at = clock_timestamp()
    where id = conv.id;
  else
    update public.chat_conversations
    set last_message_at = latest_msg.created_at,
        last_message_preview = left(regexp_replace(latest_msg.body, '\s+', ' ', 'g'), 160),
        last_sender_id = latest_msg.sender_id,
        updated_at = clock_timestamp()
    where id = conv.id;
  end if;

  return jsonb_build_object('deleted', true, 'id', msg.id, 'conversation_id', conv.id);
end;
$$;
revoke all on function public.delete_chat_message(uuid) from public, anon, authenticated;
grant execute on function public.delete_chat_message(uuid) to authenticated;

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
  if not private.can_access_chat_conversation(msg.conversation_id, uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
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
revoke all on function public.toggle_chat_reaction(uuid, text) from public, anon, authenticated;
grant execute on function public.toggle_chat_reaction(uuid, text) to authenticated;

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
  if not private.can_access_chat_conversation(msg.conversation_id, uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  next_pinned := not msg.is_pinned;

  update public.chat_messages
  set is_pinned = next_pinned,
      pinned_by = case when next_pinned then uid else null end
  where id = msg.id;

  return private.chat_message_json(msg.id, uid);
end;
$$;
revoke all on function public.toggle_pin_chat_message(uuid) from public, anon, authenticated;
grant execute on function public.toggle_pin_chat_message(uuid) to authenticated;

-- 11. Read marker & conversation state (mute, pin, favorite, archive, mark unread, clear, delete, channel topic)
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
revoke all on function public.mark_chat_conversation_read(uuid) from public, anon, authenticated;
grant execute on function public.mark_chat_conversation_read(uuid) to authenticated;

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
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into conv from public.chat_conversations where id = p_conversation_id for update;
  if conv.id is null or not private.can_access_chat_conversation(conv.id, uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  if p_muted is not null
     or p_pinned is not null
     or p_favorited is not null
     or p_archived is not null
     or p_marked_unread is not null then
    insert into public.chat_participant_states (
      conversation_id, user_id, last_read_message_count,
      muted, pinned, favorited, marked_unread, archived_at, updated_at
    )
    values (
      conv.id,
      uid,
      case when p_marked_unread = false then conv.message_count else greatest(0, conv.message_count - case when p_marked_unread = true then 1 else 0 end) end,
      coalesce(p_muted, false),
      coalesce(p_pinned, false),
      coalesce(p_favorited, false),
      coalesce(p_marked_unread, false),
      case when p_archived = true then clock_timestamp() else null end,
      clock_timestamp()
    )
    on conflict (conversation_id, user_id) do update set
      muted = coalesce(p_muted, chat_participant_states.muted),
      pinned = coalesce(p_pinned, chat_participant_states.pinned),
      favorited = coalesce(p_favorited, chat_participant_states.favorited),
      marked_unread = coalesce(p_marked_unread, chat_participant_states.marked_unread),
      last_read_message_count = case
        when p_marked_unread = false then conv.message_count
        else chat_participant_states.last_read_message_count
      end,
      archived_at = case
        when p_archived = true then coalesce(chat_participant_states.archived_at, clock_timestamp())
        when p_archived = false then null
        else chat_participant_states.archived_at
      end,
      updated_at = clock_timestamp();
  end if;

  if p_topic is not null then
    if conv.kind = 'team' then
      caller_role := private.team_member_role(conv.team_id, uid);
      if coalesce(caller_role, '') not in ('owner', 'admin') then
        raise exception 'TEAM_ADMIN_REQUIRED' using errcode = '42501';
      end if;
    end if;

    update public.chat_conversations
    set topic = left(btrim(p_topic), 280), updated_at = clock_timestamp()
    where id = conv.id;
  end if;

  return private.chat_conversation_summary_json(conv.id, uid);
end;
$$;
revoke all on function public.update_chat_conversation_state(uuid, boolean, boolean, text, boolean, boolean, boolean) from public, anon, authenticated;
grant execute on function public.update_chat_conversation_state(uuid, boolean, boolean, text, boolean, boolean, boolean) to authenticated;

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
  values (
    conv.id, uid, now_ts, conv.message_count,
    false, now_ts, now_ts
  )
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

-- 12. User-defined custom conversation lists ("Listeye ekle", "+ Yeni liste", custom filter tabs)
create or replace function public.list_chat_custom_lists()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', cl.id,
      'name', cl.name,
      'conversation_ids', coalesce((
        select jsonb_agg(cli.conversation_id order by cli.created_at asc)
        from public.chat_custom_list_items cli
        where cli.list_id = cl.id and cli.user_id = uid
      ), '[]'::jsonb),
      'conversation_count', (
        select count(*)::integer
        from public.chat_custom_list_items cli
        where cli.list_id = cl.id and cli.user_id = uid
      ),
      'created_at', cl.created_at
    ) order by cl.created_at asc)
    from public.chat_custom_lists cl
    where cl.user_id = uid
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.list_chat_custom_lists() from public, anon, authenticated;
grant execute on function public.list_chat_custom_lists() to authenticated;

create or replace function public.create_chat_custom_list(
  p_name text,
  p_conversation_ids uuid[] default '{}'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  cleaned_name text := btrim(coalesce(p_name, ''));
  new_list_id uuid;
  cid uuid;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if length(cleaned_name) < 1 or length(cleaned_name) > 40 then
    raise exception 'INVALID_LIST_NAME' using errcode = '22023';
  end if;
  if (select count(*) from public.chat_custom_lists where user_id = uid) >= 20 then
    raise exception 'LIST_LIMIT_REACHED' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.chat_custom_lists
    where user_id = uid and lower(btrim(name)) = lower(cleaned_name)
  ) then
    raise exception 'DUPLICATE_LIST_NAME' using errcode = '23505';
  end if;

  insert into public.chat_custom_lists (user_id, name)
  values (uid, cleaned_name)
  returning id into new_list_id;

  if p_conversation_ids is not null and array_length(p_conversation_ids, 1) > 0 then
    foreach cid in array p_conversation_ids loop
      if cid is not null and private.can_access_chat_conversation(cid, uid) then
        insert into public.chat_custom_list_items (list_id, conversation_id, user_id)
        values (new_list_id, cid, uid)
        on conflict do nothing;
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'id', new_list_id,
    'name', cleaned_name,
    'conversation_ids', coalesce((
      select jsonb_agg(cli.conversation_id order by cli.created_at asc)
      from public.chat_custom_list_items cli
      where cli.list_id = new_list_id and cli.user_id = uid
    ), '[]'::jsonb),
    'conversation_count', (
      select count(*)::integer
      from public.chat_custom_list_items cli
      where cli.list_id = new_list_id and cli.user_id = uid
    ),
    'created_at', clock_timestamp()
  );
end;
$$;
revoke all on function public.create_chat_custom_list(text, uuid[]) from public, anon, authenticated;
grant execute on function public.create_chat_custom_list(text, uuid[]) to authenticated;

create or replace function public.delete_chat_custom_list(p_list_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  delete from public.chat_custom_lists
  where id = p_list_id and user_id = uid;

  return jsonb_build_object('deleted', true, 'id', p_list_id);
end;
$$;
revoke all on function public.delete_chat_custom_list(uuid) from public, anon, authenticated;
grant execute on function public.delete_chat_custom_list(uuid) to authenticated;

create or replace function public.toggle_chat_conversation_in_list(
  p_list_id uuid,
  p_conversation_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  lst public.chat_custom_lists%rowtype;
  added boolean;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into lst from public.chat_custom_lists where id = p_list_id and user_id = uid;
  if lst.id is null then
    raise exception 'LIST_NOT_FOUND' using errcode = 'P0002';
  end if;

  if not private.can_access_chat_conversation(p_conversation_id, uid) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.chat_custom_list_items
    where list_id = lst.id and conversation_id = p_conversation_id and user_id = uid
  ) then
    delete from public.chat_custom_list_items
    where list_id = lst.id and conversation_id = p_conversation_id and user_id = uid;
    added := false;
  else
    insert into public.chat_custom_list_items (list_id, conversation_id, user_id)
    values (lst.id, p_conversation_id, uid)
    on conflict do nothing;
    added := true;
  end if;

  return jsonb_build_object(
    'list_id', lst.id,
    'conversation_id', p_conversation_id,
    'added', added,
    'conversation', private.chat_conversation_summary_json(p_conversation_id, uid)
  );
end;
$$;
revoke all on function public.toggle_chat_conversation_in_list(uuid, uuid) from public, anon, authenticated;
grant execute on function public.toggle_chat_conversation_in_list(uuid, uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.chat_conversations;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.chat_messages;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.chat_message_reactions;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.chat_participant_states;
    exception when duplicate_object then null;
    end;
  end if;
end;
$$;

commit;

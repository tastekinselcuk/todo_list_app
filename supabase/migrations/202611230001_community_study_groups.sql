-- Community & Collaborative Study/Work Groups (Phases 1-4):
-- Extends public.teams into unified private teams & public/unlisted/approval-gated community groups,
-- adds group discovery (#group_code, categories, popularity, focus hours), approval requests,
-- verified focus logging & live focus status, group leaderboards, shared group workspace resources,
-- structured non-chat activity stream, and one-click group focus rooms.
-- Apply after 202611220001_collaborative_work_tasks.sql.
begin;

-- 1. Helper for generating clean, readable 6-character uppercase group codes (e.g. 5544Q9)
create or replace function private.generate_group_code()
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  candidate text;
  attempt integer := 0;
begin
  loop
    attempt := attempt + 1;
    candidate := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    if not exists (select 1 from public.teams where group_code = candidate) then
      return candidate;
    end if;
    if attempt >= 16 then
      candidate := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
      return candidate;
    end if;
  end loop;
end;
$$;
revoke all on function private.generate_group_code() from public, anon, authenticated;

-- 2. Evolve public.teams with community group metadata & cached stats
alter table public.teams
  add column if not exists visibility text not null default 'private',
  add column if not exists join_policy text not null default 'invite_only',
  add column if not exists group_code text,
  add column if not exists category text not null default 'general',
  add column if not exists tags text[] not null default '{}',
  add column if not exists max_members integer not null default 50,
  add column if not exists pinned_announcement text not null default '',
  add column if not exists weekly_focus_goal_minutes integer not null default 600,
  add column if not exists default_focus_room_id uuid references public.focus_rooms(id) on delete set null,
  add column if not exists member_count integer not null default 1,
  add column if not exists total_focus_seconds bigint not null default 0,
  add column if not exists avatar_url text not null default '';

alter table public.teams drop constraint if exists teams_avatar_url_check;
alter table public.teams add constraint teams_avatar_url_check
  check (length(avatar_url) <= 65536);

create or replace function private.clean_group_avatar_url(p_url text)
returns text
language plpgsql
immutable
as $$
declare
  trimmed text := btrim(coalesce(p_url, ''));
begin
  if trimmed = '' then
    return '';
  end if;
  if length(trimmed) > 65536 then
    raise exception 'INVALID_AVATAR_URL' using errcode = '22023';
  end if;
  if trimmed ~* '^https?://[^\s<>"]+$' then
    return trimmed;
  end if;
  if trimmed ~* '^data:image/(png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=\s]+$' then
    return trimmed;
  end if;
  raise exception 'INVALID_AVATAR_URL' using errcode = '22023';
end;
$$;
revoke all on function private.clean_group_avatar_url(text) from public, anon, authenticated;

alter table public.teams drop constraint if exists teams_visibility_check;
alter table public.teams add constraint teams_visibility_check
  check (visibility in ('public', 'unlisted', 'private'));

alter table public.teams drop constraint if exists teams_join_policy_check;
alter table public.teams add constraint teams_join_policy_check
  check (join_policy in ('open', 'approval', 'invite_only'));

alter table public.teams drop constraint if exists teams_group_code_check;
alter table public.teams add constraint teams_group_code_check
  check (group_code is null or group_code ~ '^[A-Z0-9]{5,8}$');

alter table public.teams drop constraint if exists teams_category_check;
alter table public.teams add constraint teams_category_check
  check (category in ('general', 'exam', 'coding', 'language', 'academic', 'business', 'design'));

alter table public.teams drop constraint if exists teams_max_members_check;
alter table public.teams add constraint teams_max_members_check
  check (max_members between 2 and 500);

alter table public.teams drop constraint if exists teams_pinned_announcement_check;
alter table public.teams add constraint teams_pinned_announcement_check
  check (length(pinned_announcement) <= 2000);

alter table public.teams drop constraint if exists teams_weekly_focus_goal_check;
alter table public.teams add constraint teams_weekly_focus_goal_check
  check (weekly_focus_goal_minutes between 0 and 100000);

alter table public.teams drop constraint if exists teams_member_count_check;
alter table public.teams add constraint teams_member_count_check
  check (member_count >= 0);

alter table public.teams drop constraint if exists teams_total_focus_seconds_check;
alter table public.teams add constraint teams_total_focus_seconds_check
  check (total_focus_seconds >= 0);

create unique index if not exists teams_group_code_unique_idx
  on public.teams (group_code)
  where group_code is not null;

create index if not exists teams_public_discover_idx
  on public.teams (visibility, category, member_count desc, total_focus_seconds desc)
  where archived_at is null;

-- Backfill group codes and accurate member_count on existing rows
do $$
declare
  r record;
begin
  for r in select id from public.teams where group_code is null loop
    update public.teams
    set group_code = private.generate_group_code()
    where id = r.id and group_code is null;
  end loop;

  update public.teams t
  set member_count = coalesce((
    select count(*)::integer from public.team_members tm where tm.team_id = t.id
  ), 0);
end $$;

-- Automatically assign a group_code if omitted on insert & keep member_count synchronized
create or replace function private.teams_before_insert_defaults()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
begin
  if new.group_code is null then
    new.group_code := private.generate_group_code();
  end if;
  return new;
end;
$$;
revoke all on function private.teams_before_insert_defaults() from public, anon, authenticated;

drop trigger if exists trg_teams_before_insert_defaults on public.teams;
create trigger trg_teams_before_insert_defaults
  before insert on public.teams
  for each row execute function private.teams_before_insert_defaults();

create or replace function private.sync_team_member_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  tid uuid := coalesce(new.team_id, old.team_id);
begin
  update public.teams
  set member_count = (
    select count(*)::integer from public.team_members where team_id = tid
  )
  where id = tid;
  return coalesce(new, old);
end;
$$;
revoke all on function private.sync_team_member_count() from public, anon, authenticated;

drop trigger if exists trg_sync_team_member_count on public.team_members;
create trigger trg_sync_team_member_count
  after insert or delete on public.team_members
  for each row execute function private.sync_team_member_count();

-- Expand RLS select policy on public.teams to support public & unlisted discovery
drop policy if exists teams_member_select on public.teams;
create policy teams_member_select on public.teams
  for select to authenticated
  using (
    archived_at is null
    and (
      visibility in ('public', 'unlisted')
      or private.is_team_member(id, auth.uid())
    )
  );

-- 3. Join requests table for approval-gated groups
create table if not exists public.team_join_requests (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  note text not null default '' check (length(note) <= 280),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  responded_at timestamptz
);

create unique index if not exists team_join_requests_pending_idx
  on public.team_join_requests (team_id, user_id)
  where status = 'pending';

create index if not exists team_join_requests_team_idx
  on public.team_join_requests (team_id, status, created_at desc);

alter table public.team_join_requests enable row level security;

drop policy if exists require_verified_mfa on public.team_join_requests;
create policy require_verified_mfa on public.team_join_requests as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists team_join_requests_select on public.team_join_requests;
create policy team_join_requests_select on public.team_join_requests
  for select to authenticated
  using (
    user_id = auth.uid()
    or private.team_member_role(team_id, auth.uid()) in ('owner', 'admin')
  );

revoke all on table public.team_join_requests from public, anon, authenticated;
grant select on table public.team_join_requests to authenticated;
grant all on table public.team_join_requests to service_role;

-- 4. Focus logs & live focus presence
create table if not exists public.user_focus_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  duration_seconds integer not null check (duration_seconds between 60 and 14400),
  label text not null default '' check (length(label) <= 120),
  source text not null default 'pomodoro' check (source in ('pomodoro', 'focus_room')),
  completed_at timestamptz not null default clock_timestamp()
);

create index if not exists user_focus_logs_user_completed_idx
  on public.user_focus_logs (user_id, completed_at desc);

alter table public.user_focus_logs enable row level security;

drop policy if exists require_verified_mfa on public.user_focus_logs;
create policy require_verified_mfa on public.user_focus_logs as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists user_focus_logs_select on public.user_focus_logs;
create policy user_focus_logs_select on public.user_focus_logs
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.team_members m1
      join public.team_members m2 on m2.team_id = m1.team_id
      where m1.user_id = auth.uid() and m2.user_id = user_focus_logs.user_id
    )
  );

revoke all on table public.user_focus_logs from public, anon, authenticated;
grant select on table public.user_focus_logs to authenticated;
grant all on table public.user_focus_logs to service_role;

create table if not exists public.user_live_focus (
  user_id uuid primary key references auth.users(id) on delete cascade,
  is_focusing boolean not null default false,
  focus_label text not null default '' check (length(focus_label) <= 120),
  started_at timestamptz,
  ends_at timestamptz,
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.user_live_focus enable row level security;

drop policy if exists require_verified_mfa on public.user_live_focus;
create policy require_verified_mfa on public.user_live_focus as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists user_live_focus_select on public.user_live_focus;
create policy user_live_focus_select on public.user_live_focus
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.team_members m1
      join public.team_members m2 on m2.team_id = m1.team_id
      where m1.user_id = auth.uid() and m2.user_id = user_live_focus.user_id
    )
  );

revoke all on table public.user_live_focus from public, anon, authenticated;
grant select on table public.user_live_focus to authenticated;
grant all on table public.user_live_focus to service_role;

-- 5. Shared group workspace resources (plans, notes, flashcards, code snippets, learning, projects)
create table if not exists public.team_shared_collections (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  module text not null check (module in ('plans', 'detailed', 'code', 'learning', 'flashcards', 'tasks', 'periodic', 'workout', 'activities')),
  title text not null check (length(btrim(title)) between 1 and 120),
  description text not null default '' check (length(description) <= 300),
  collection_id uuid references public.module_collections(id) on delete cascade,
  project_id uuid references public.work_projects(id) on delete cascade,
  access_mode text not null default 'viewer' check (access_mode in ('viewer', 'editor')),
  shared_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp()
);

create index if not exists team_shared_collections_team_idx
  on public.team_shared_collections (team_id, created_at desc);

alter table public.team_shared_collections enable row level security;

drop policy if exists require_verified_mfa on public.team_shared_collections;
create policy require_verified_mfa on public.team_shared_collections as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists team_shared_collections_select on public.team_shared_collections;
create policy team_shared_collections_select on public.team_shared_collections
  for select to authenticated
  using (
    private.is_team_member(team_id, auth.uid())
    or exists (
      select 1 from public.teams t
      where t.id = team_id and t.visibility = 'public' and t.archived_at is null
    )
  );

revoke all on table public.team_shared_collections from public, anon, authenticated;
grant select on table public.team_shared_collections to authenticated;
grant all on table public.team_shared_collections to service_role;

-- 6. Structured non-chat group activity events
create table if not exists public.team_activity_events (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in (
    'group_created',
    'member_joined',
    'announcement_updated',
    'resource_shared',
    'project_linked',
    'focus_milestone',
    'focus_room_started',
    'goal_updated'
  )),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default clock_timestamp()
);

create index if not exists team_activity_events_team_idx
  on public.team_activity_events (team_id, created_at desc);

alter table public.team_activity_events enable row level security;

drop policy if exists require_verified_mfa on public.team_activity_events;
create policy require_verified_mfa on public.team_activity_events as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists team_activity_events_select on public.team_activity_events;
create policy team_activity_events_select on public.team_activity_events
  for select to authenticated
  using (private.is_team_member(team_id, auth.uid()));

revoke all on table public.team_activity_events from public, anon, authenticated;
grant select on table public.team_activity_events to authenticated;
grant all on table public.team_activity_events to service_role;

-- 7. Extend notifications kind constraint for join requests, approvals & announcements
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
    'system'
  ));

-- 8. Tag sanitization helper
create or replace function private.normalize_group_tags(p_tags text[])
returns text[]
language sql
immutable
as $$
  select coalesce((
    select array_agg(cleaned order by first_idx)
    from (
      select
        left(regexp_replace(lower(btrim(raw)), '^#+', ''), 24) as cleaned,
        min(ord) as first_idx
      from unnest(coalesce(p_tags, '{}'::text[])) with ordinality as t(raw, ord)
      where length(regexp_replace(lower(btrim(raw)), '^#+', '')) between 1 and 24
      group by left(regexp_replace(lower(btrim(raw)), '^#+', ''), 24)
      limit 8
    ) sub
  ), '{}'::text[]);
$$;
revoke all on function private.normalize_group_tags(text[]) from public, anon, authenticated;

-- 9. RPCs for Community Study & Work Groups
drop function if exists public.create_community_group(text, text, text, text, text, text, text[], integer, integer, text);
create or replace function public.create_community_group(
  p_name text,
  p_description text default '',
  p_avatar_tone text default 'indigo',
  p_visibility text default 'public',
  p_join_policy text default 'open',
  p_category text default 'general',
  p_tags text[] default '{}',
  p_max_members integer default 50,
  p_weekly_focus_goal_minutes integer default 600,
  p_pinned_announcement text default '',
  p_avatar_url text default ''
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
  cleaned_desc text := left(btrim(coalesce(p_description, '')), 240);
  tone text := case when p_avatar_tone in ('slate','indigo','emerald','amber','rose') then p_avatar_tone else 'indigo' end;
  cleaned_avatar_url text := private.clean_group_avatar_url(p_avatar_url);
  vis text := coalesce(p_visibility, 'public');
  policy text := coalesce(p_join_policy, 'open');
  cat text := coalesce(p_category, 'general');
  cleaned_tags text[] := private.normalize_group_tags(p_tags);
  cap integer := least(greatest(coalesce(p_max_members, 50), 2), 500);
  goal_mins integer := least(greatest(coalesce(p_weekly_focus_goal_minutes, 600), 0), 100000);
  ann text := left(btrim(coalesce(p_pinned_announcement, '')), 2000);
  code text;
  tid uuid;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not private.take_api_budget(uid, 'team_create', 3600, 10) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;
  if length(cleaned_name) < 1 or length(cleaned_name) > 80 then
    raise exception 'INVALID_TEAM_NAME' using errcode = '22023';
  end if;
  if vis not in ('public', 'unlisted', 'private') then
    raise exception 'INVALID_VISIBILITY' using errcode = '22023';
  end if;
  if policy not in ('open', 'approval', 'invite_only') then
    raise exception 'INVALID_JOIN_POLICY' using errcode = '22023';
  end if;
  if cat not in ('general', 'exam', 'coding', 'language', 'academic', 'business', 'design') then
    cat := 'general';
  end if;
  if vis = 'private' and policy <> 'invite_only' then
    policy := 'invite_only';
  end if;

  perform private.ensure_profile_rows(uid);
  code := private.generate_group_code();

  insert into public.teams (
    name, description, owner_id, avatar_tone, avatar_url,
    visibility, join_policy, group_code, category, tags,
    max_members, weekly_focus_goal_minutes, pinned_announcement, member_count
  )
  values (
    cleaned_name, cleaned_desc, uid, tone, cleaned_avatar_url,
    vis, policy, code, cat, cleaned_tags,
    cap, goal_mins, ann, 1
  )
  returning id into tid;

  insert into public.team_members (team_id, user_id, role)
  values (tid, uid, 'owner');

  insert into public.team_activity_events (team_id, actor_id, event_type, payload)
  values (
    tid, uid, 'group_created',
    jsonb_build_object('name', cleaned_name, 'category', cat, 'visibility', vis, 'join_policy', policy)
  );

  return jsonb_build_object(
    'id', tid,
    'name', cleaned_name,
    'description', cleaned_desc,
    'avatar_tone', tone,
    'avatar_url', cleaned_avatar_url,
    'visibility', vis,
    'join_policy', policy,
    'group_code', code,
    'category', cat,
    'tags', cleaned_tags,
    'max_members', cap,
    'weekly_focus_goal_minutes', goal_mins,
    'pinned_announcement', ann,
    'member_count', 1,
    'total_focus_seconds', 0,
    'role', 'owner'
  );
end;
$$;
revoke all on function public.create_community_group(text, text, text, text, text, text, text[], integer, integer, text, text) from public, anon, authenticated;
grant execute on function public.create_community_group(text, text, text, text, text, text, text[], integer, integer, text, text) to authenticated;

drop function if exists public.update_community_group_settings(uuid, text, text, text, text, text, text, text[], integer, integer, text);
create or replace function public.update_community_group_settings(
  p_team_id uuid,
  p_name text default null,
  p_description text default null,
  p_avatar_tone text default null,
  p_visibility text default null,
  p_join_policy text default null,
  p_category text default null,
  p_tags text[] default null,
  p_max_members integer default null,
  p_weekly_focus_goal_minutes integer default null,
  p_pinned_announcement text default null,
  p_avatar_url text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  t public.teams%rowtype;
  caller_role text;
  next_name text;
  next_desc text;
  next_tone text;
  next_avatar_url text;
  next_vis text;
  next_policy text;
  next_cat text;
  next_tags text[];
  next_cap integer;
  next_goal integer;
  next_ann text;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into t from public.teams where id = p_team_id and archived_at is null for update;
  if t.id is null then
    raise exception 'TEAM_NOT_FOUND' using errcode = 'P0002';
  end if;

  caller_role := private.team_member_role(t.id, uid);
  if coalesce(caller_role, '') not in ('owner', 'admin') then
    raise exception 'TEAM_ADMIN_REQUIRED' using errcode = '42501';
  end if;

  next_name := case when p_name is not null then btrim(p_name) else t.name end;
  if length(next_name) < 1 or length(next_name) > 80 then
    raise exception 'INVALID_TEAM_NAME' using errcode = '22023';
  end if;

  next_desc := case when p_description is not null then left(btrim(p_description), 240) else t.description end;
  next_tone := case when p_avatar_tone in ('slate','indigo','emerald','amber','rose') then p_avatar_tone else t.avatar_tone end;
  next_avatar_url := case when p_avatar_url is not null then private.clean_group_avatar_url(p_avatar_url) else t.avatar_url end;
  next_vis := coalesce(p_visibility, t.visibility);
  if next_vis not in ('public', 'unlisted', 'private') then
    raise exception 'INVALID_VISIBILITY' using errcode = '22023';
  end if;

  next_policy := coalesce(p_join_policy, t.join_policy);
  if next_policy not in ('open', 'approval', 'invite_only') then
    raise exception 'INVALID_JOIN_POLICY' using errcode = '22023';
  end if;
  if next_vis = 'private' then
    next_policy := 'invite_only';
  end if;

  next_cat := case when p_category in ('general', 'exam', 'coding', 'language', 'academic', 'business', 'design') then p_category else t.category end;
  next_tags := case when p_tags is not null then private.normalize_group_tags(p_tags) else t.tags end;
  next_cap := least(greatest(coalesce(p_max_members, t.max_members), greatest(2, t.member_count)), 500);
  next_goal := least(greatest(coalesce(p_weekly_focus_goal_minutes, t.weekly_focus_goal_minutes), 0), 100000);
  next_ann := case when p_pinned_announcement is not null then left(btrim(p_pinned_announcement), 2000) else t.pinned_announcement end;

  update public.teams
  set
    name = next_name,
    description = next_desc,
    avatar_tone = next_tone,
    avatar_url = next_avatar_url,
    visibility = next_vis,
    join_policy = next_policy,
    category = next_cat,
    tags = next_tags,
    max_members = next_cap,
    weekly_focus_goal_minutes = next_goal,
    pinned_announcement = next_ann,
    updated_at = clock_timestamp()
  where id = t.id;

  if next_ann is distinct from t.pinned_announcement and length(next_ann) > 0 then
    insert into public.team_activity_events (team_id, actor_id, event_type, payload)
    values (t.id, uid, 'announcement_updated', jsonb_build_object('preview', left(next_ann, 140)));
  end if;

  if next_goal is distinct from t.weekly_focus_goal_minutes then
    insert into public.team_activity_events (team_id, actor_id, event_type, payload)
    values (t.id, uid, 'goal_updated', jsonb_build_object('weekly_focus_goal_minutes', next_goal));
  end if;

  return jsonb_build_object(
    'id', t.id,
    'name', next_name,
    'description', next_desc,
    'avatar_tone', next_tone,
    'avatar_url', next_avatar_url,
    'visibility', next_vis,
    'join_policy', next_policy,
    'group_code', t.group_code,
    'category', next_cat,
    'tags', next_tags,
    'max_members', next_cap,
    'weekly_focus_goal_minutes', next_goal,
    'pinned_announcement', next_ann
  );
end;
$$;
revoke all on function public.update_community_group_settings(uuid, text, text, text, text, text, text, text[], integer, integer, text, text) from public, anon, authenticated;
grant execute on function public.update_community_group_settings(uuid, text, text, text, text, text, text, text[], integer, integer, text, text) to authenticated;

-- Upgrade list_my_teams() with community metadata & live/pending counts
create or replace function public.list_my_teams()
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

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id,
      'name', t.name,
      'description', t.description,
      'avatar_tone', t.avatar_tone,
      'avatar_url', t.avatar_url,
      'owner_id', t.owner_id,
      'my_role', my.role,
      'visibility', t.visibility,
      'join_policy', t.join_policy,
      'group_code', t.group_code,
      'category', t.category,
      'tags', t.tags,
      'max_members', t.max_members,
      'member_count', t.member_count,
      'total_focus_seconds', t.total_focus_seconds,
      'weekly_focus_goal_minutes', t.weekly_focus_goal_minutes,
      'pinned_announcement', t.pinned_announcement,
      'default_focus_room_id', t.default_focus_room_id,
      'pending_requests_count', case when my.role in ('owner', 'admin') then (
        select count(*)::integer from public.team_join_requests jr
        where jr.team_id = t.id and jr.status = 'pending'
      ) else 0 end,
      'live_focus_count', (
        select count(*)::integer
        from public.team_members tm2
        join public.user_live_focus ulf on ulf.user_id = tm2.user_id
        left join public.user_social_settings uss on uss.user_id = tm2.user_id
        where tm2.team_id = t.id
          and ulf.is_focusing = true
          and ulf.updated_at > clock_timestamp() - interval '3 hours'
          and (ulf.ends_at is null or ulf.ends_at > clock_timestamp() - interval '15 minutes')
          and coalesce(uss.show_focus_status, true)
      ),
      'created_at', t.created_at,
      'members', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'user_id', tm.user_id,
          'role', tm.role,
          'username', p.username,
          'display_name', coalesce(p.display_name, ''),
          'avatar_tone', coalesce(p.avatar_tone, 'slate'),
          'avatar_url', coalesce(p.avatar_url, ''),
          'joined_at', tm.joined_at
        ) order by (tm.role = 'owner') desc, tm.joined_at asc), '[]'::jsonb)
        from public.team_members tm
        left join public.profiles p on p.id = tm.user_id
        where tm.team_id = t.id
      )
    ) order by t.created_at desc), '[]'::jsonb)
    from public.teams t
    join public.team_members my on my.team_id = t.id and my.user_id = uid
    where t.archived_at is null
  );
end;
$$;
revoke all on function public.list_my_teams() from public, anon, authenticated;
grant execute on function public.list_my_teams() to authenticated;

create or replace function public.discover_public_groups(
  p_query text default '',
  p_category text default 'all',
  p_sort_by text default 'popular',
  p_limit integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  raw_q text := btrim(coalesce(p_query, ''));
  code_q text := upper(regexp_replace(btrim(coalesce(p_query, '')), '^#', ''));
  escaped_q text;
  like_pattern text;
  cat_filter text := coalesce(nullif(btrim(p_category), ''), 'all');
  sort_mode text := coalesce(nullif(btrim(p_sort_by), ''), 'popular');
  safe_limit integer := least(greatest(coalesce(p_limit, 30), 1), 60);
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  escaped_q := replace(replace(replace(raw_q, '\', '\\'), '%', '\%'), '_', '\_');
  like_pattern := '%' || escaped_q || '%';

  return (
    select coalesce(jsonb_agg(row_json), '[]'::jsonb)
    from (
      select jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'description', t.description,
        'avatar_tone', t.avatar_tone,
        'avatar_url', t.avatar_url,
        'visibility', t.visibility,
        'join_policy', t.join_policy,
        'group_code', t.group_code,
        'category', t.category,
        'tags', t.tags,
        'max_members', t.max_members,
        'member_count', t.member_count,
        'total_focus_seconds', t.total_focus_seconds,
        'weekly_focus_goal_minutes', t.weekly_focus_goal_minutes,
        'pinned_announcement', t.pinned_announcement,
        'is_member', private.is_team_member(t.id, uid),
        'has_pending_request', exists (
          select 1 from public.team_join_requests jr
          where jr.team_id = t.id and jr.user_id = uid and jr.status = 'pending'
        ),
        'live_focus_count', (
          select count(*)::integer
          from public.team_members tm2
          join public.user_live_focus ulf on ulf.user_id = tm2.user_id
          left join public.user_social_settings uss on uss.user_id = tm2.user_id
          where tm2.team_id = t.id
            and ulf.is_focusing = true
            and ulf.updated_at > clock_timestamp() - interval '3 hours'
            and (ulf.ends_at is null or ulf.ends_at > clock_timestamp() - interval '15 minutes')
            and coalesce(uss.show_focus_status, true)
        ),
        'owner', jsonb_build_object(
          'username', op.username,
          'display_name', coalesce(op.display_name, ''),
          'avatar_tone', coalesce(op.avatar_tone, 'slate'),
          'avatar_url', coalesce(op.avatar_url, '')
        ),
        'created_at', t.created_at
      ) as row_json
      from public.teams t
      left join public.profiles op on op.id = t.owner_id
      where t.archived_at is null
        and (
          t.visibility = 'public'
          or (raw_q <> '' and t.visibility = 'unlisted' and t.group_code = code_q)
        )
        and (cat_filter = 'all' or t.category = cat_filter)
        and (
          raw_q = ''
          or t.name ilike like_pattern escape '\'
          or t.description ilike like_pattern escape '\'
          or t.group_code = code_q
          or exists (
            select 1 from unnest(t.tags) tg
            where tg ilike like_pattern escape '\'
          )
        )
      order by
        case when sort_mode = 'focus_hours' then t.total_focus_seconds else 0 end desc,
        case when sort_mode = 'popular' then t.member_count else 0 end desc,
        case when sort_mode = 'newest' then extract(epoch from t.created_at) else 0 end desc,
        t.member_count desc,
        t.total_focus_seconds desc,
        t.created_at desc
      limit safe_limit
    ) sub
  );
end;
$$;
revoke all on function public.discover_public_groups(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.discover_public_groups(text, text, text, integer) to authenticated;

create or replace function public.join_or_request_group(
  p_team_id uuid default null,
  p_group_code text default null,
  p_note text default ''
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  cleaned_code text := upper(regexp_replace(btrim(coalesce(p_group_code, '')), '^#', ''));
  cleaned_note text := left(btrim(coalesce(p_note, '')), 280);
  t public.teams%rowtype;
  cur_count integer;
  req_id uuid;
  actor_username text;
  actor_name text;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  if p_team_id is not null then
    select * into t
    from public.teams
    where id = p_team_id and archived_at is null and visibility = 'public'
    for update;
  elsif cleaned_code <> '' then
    select * into t
    from public.teams
    where group_code = cleaned_code and archived_at is null and visibility in ('public', 'unlisted')
    for update;
  end if;

  if t.id is null then
    raise exception 'TEAM_NOT_FOUND' using errcode = 'P0002';
  end if;

  if private.is_team_member(t.id, uid) then
    return jsonb_build_object('status', 'already_member', 'team_id', t.id);
  end if;

  select count(*)::integer into cur_count from public.team_members where team_id = t.id;
  if cur_count >= t.max_members then
    raise exception 'TEAM_FULL' using errcode = 'P0001';
  end if;

  if t.join_policy = 'invite_only' then
    raise exception 'INVITE_ONLY' using errcode = '42501';
  end if;

  perform private.ensure_profile_rows(uid);
  select username, display_name into actor_username, actor_name from public.profiles where id = uid;

  if t.join_policy = 'open' then
    insert into public.team_members (team_id, user_id, role)
    values (t.id, uid, 'member')
    on conflict do nothing;

    update public.team_join_requests
    set status = 'approved', reviewed_by = uid, responded_at = clock_timestamp()
    where team_id = t.id and user_id = uid and status = 'pending';

    insert into public.team_activity_events (team_id, actor_id, event_type, payload)
    values (
      t.id, uid, 'member_joined',
      jsonb_build_object('actor_username', actor_username, 'actor_name', coalesce(actor_name, ''), 'via', 'open_join')
    );

    return jsonb_build_object('status', 'joined', 'team_id', t.id, 'team_name', t.name);
  end if;

  -- Approval-gated group flow
  if not private.take_api_budget(uid, 'team_join_req', 3600, 20) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.team_join_requests
    where team_id = t.id and user_id = uid and status = 'pending'
  ) then
    raise exception 'REQUEST_ALREADY_PENDING' using errcode = '23505';
  end if;

  insert into public.team_join_requests (team_id, user_id, note, status)
  values (t.id, uid, cleaned_note, 'pending')
  returning id into req_id;

  insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
  select
    tm.user_id,
    'team_join_request',
    uid,
    'team',
    t.id,
    jsonb_build_object(
      'team_id', t.id,
      'team_name', t.name,
      'request_id', req_id,
      'note', cleaned_note,
      'actor_username', actor_username,
      'actor_name', coalesce(actor_name, '')
    )
  from public.team_members tm
  where tm.team_id = t.id and tm.role in ('owner', 'admin');

  return jsonb_build_object('status', 'pending', 'team_id', t.id, 'team_name', t.name, 'request_id', req_id);
end;
$$;
revoke all on function public.join_or_request_group(uuid, text, text) from public, anon, authenticated;
grant execute on function public.join_or_request_group(uuid, text, text) to authenticated;

create or replace function public.leave_community_group(p_team_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  my_role text;
  cur_count integer;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  my_role := private.team_member_role(p_team_id, uid);
  if my_role is null then
    raise exception 'MEMBER_NOT_FOUND' using errcode = 'P0002';
  end if;

  select count(*)::integer into cur_count from public.team_members where team_id = p_team_id;

  if my_role = 'owner' then
    if cur_count <= 1 then
      update public.teams set archived_at = clock_timestamp() where id = p_team_id;
      delete from public.team_members where team_id = p_team_id and user_id = uid;
      return jsonb_build_object('left', true, 'archived', true, 'team_id', p_team_id);
    end if;
    raise exception 'CANNOT_REMOVE_OWNER' using errcode = '42501';
  end if;

  delete from public.team_members where team_id = p_team_id and user_id = uid;
  return jsonb_build_object('left', true, 'archived', false, 'team_id', p_team_id);
end;
$$;
revoke all on function public.leave_community_group(uuid) from public, anon, authenticated;
grant execute on function public.leave_community_group(uuid) to authenticated;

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

create or replace function public.list_group_join_requests(p_team_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  caller_role text;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  caller_role := private.team_member_role(p_team_id, uid);
  if coalesce(caller_role, '') not in ('owner', 'admin') then
    raise exception 'TEAM_ADMIN_REQUIRED' using errcode = '42501';
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', jr.id,
      'team_id', jr.team_id,
      'user_id', jr.user_id,
      'note', jr.note,
      'status', jr.status,
      'created_at', jr.created_at,
      'username', p.username,
      'display_name', coalesce(p.display_name, ''),
      'avatar_tone', coalesce(p.avatar_tone, 'slate'),
      'avatar_url', coalesce(p.avatar_url, '')
    ) order by jr.created_at asc), '[]'::jsonb)
    from public.team_join_requests jr
    left join public.profiles p on p.id = jr.user_id
    where jr.team_id = p_team_id and jr.status = 'pending'
  );
end;
$$;
revoke all on function public.list_group_join_requests(uuid) from public, anon, authenticated;
grant execute on function public.list_group_join_requests(uuid) to authenticated;

create or replace function public.respond_group_join_request(
  p_request_id uuid,
  p_decision text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  req public.team_join_requests%rowtype;
  t public.teams%rowtype;
  caller_role text;
  cur_count integer;
  actor_username text;
  actor_name text;
  member_username text;
  member_name text;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if coalesce(p_decision, '') not in ('approved', 'declined') then
    raise exception 'INVALID_DECISION' using errcode = '22023';
  end if;

  select * into req from public.team_join_requests where id = p_request_id for update;
  if req.id is null then
    raise exception 'REQUEST_NOT_FOUND' using errcode = 'P0002';
  end if;
  if req.status <> 'pending' then
    raise exception 'REQUEST_ALREADY_HANDLED' using errcode = 'P0001';
  end if;

  select * into t from public.teams where id = req.team_id and archived_at is null for update;
  if t.id is null then
    raise exception 'TEAM_NOT_FOUND' using errcode = 'P0002';
  end if;

  caller_role := private.team_member_role(t.id, uid);
  if coalesce(caller_role, '') not in ('owner', 'admin') then
    raise exception 'TEAM_ADMIN_REQUIRED' using errcode = '42501';
  end if;

  if p_decision = 'declined' then
    update public.team_join_requests
    set status = 'declined', reviewed_by = uid, responded_at = clock_timestamp()
    where id = req.id;

    update public.notifications
    set read_at = coalesce(read_at, clock_timestamp())
    where user_id = uid and kind = 'team_join_request' and payload->>'request_id' = req.id::text;

    return jsonb_build_object('id', req.id, 'status', 'declined', 'team_id', t.id);
  end if;

  select count(*)::integer into cur_count from public.team_members where team_id = t.id;
  if cur_count >= t.max_members and not private.is_team_member(t.id, req.user_id) then
    raise exception 'TEAM_FULL' using errcode = 'P0001';
  end if;

  perform private.ensure_profile_rows(req.user_id);
  insert into public.team_members (team_id, user_id, role)
  values (t.id, req.user_id, 'member')
  on conflict do nothing;

  update public.team_join_requests
  set status = 'approved', reviewed_by = uid, responded_at = clock_timestamp()
  where id = req.id;

  update public.notifications
  set read_at = coalesce(read_at, clock_timestamp())
  where kind = 'team_join_request' and payload->>'request_id' = req.id::text;

  perform private.ensure_profile_rows(uid);
  select username, display_name into actor_username, actor_name from public.profiles where id = uid;
  select username, display_name into member_username, member_name from public.profiles where id = req.user_id;

  insert into public.team_activity_events (team_id, actor_id, event_type, payload)
  values (
    t.id, req.user_id, 'member_joined',
    jsonb_build_object('actor_username', member_username, 'actor_name', coalesce(member_name, ''), 'via', 'approval')
  );

  insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
  values (
    req.user_id, 'team_join_approved', uid, 'team', t.id,
    jsonb_build_object(
      'team_id', t.id,
      'team_name', t.name,
      'actor_username', actor_username,
      'actor_name', coalesce(actor_name, '')
    )
  );

  return jsonb_build_object('id', req.id, 'status', 'approved', 'team_id', t.id, 'user_id', req.user_id);
end;
$$;
revoke all on function public.respond_group_join_request(uuid, text) from public, anon, authenticated;
grant execute on function public.respond_group_join_request(uuid, text) to authenticated;

create or replace function public.set_live_focus_status(
  p_is_focusing boolean,
  p_focus_label text default '',
  p_duration_minutes integer default 25
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  cleaned_label text := left(btrim(coalesce(p_focus_label, '')), 120);
  mins integer := least(greatest(coalesce(p_duration_minutes, 25), 5), 180);
  now_ts timestamptz := clock_timestamp();
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  perform private.ensure_profile_rows(uid);

  insert into public.user_live_focus (user_id, is_focusing, focus_label, started_at, ends_at, updated_at)
  values (
    uid,
    coalesce(p_is_focusing, false),
    case when coalesce(p_is_focusing, false) then cleaned_label else '' end,
    case when coalesce(p_is_focusing, false) then now_ts else null end,
    case when coalesce(p_is_focusing, false) then now_ts + make_interval(mins => mins) else null end,
    now_ts
  )
  on conflict (user_id) do update set
    is_focusing = excluded.is_focusing,
    focus_label = excluded.focus_label,
    started_at = excluded.started_at,
    ends_at = excluded.ends_at,
    updated_at = excluded.updated_at;

  return jsonb_build_object('is_focusing', coalesce(p_is_focusing, false), 'focus_label', cleaned_label);
end;
$$;
revoke all on function public.set_live_focus_status(boolean, text, integer) from public, anon, authenticated;
grant execute on function public.set_live_focus_status(boolean, text, integer) to authenticated;

create or replace function public.record_community_focus_session(
  p_duration_seconds integer,
  p_label text default '',
  p_source text default 'pomodoro'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  cleaned_label text := left(btrim(coalesce(p_label, '')), 120);
  src text := case when p_source in ('pomodoro', 'focus_room') then p_source else 'pomodoro' end;
  tm_rec record;
  next_total bigint;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_duration_seconds is null or p_duration_seconds < 60 or p_duration_seconds > 14400 then
    raise exception 'INVALID_FOCUS_DURATION' using errcode = '22023';
  end if;
  if not private.take_api_budget(uid, 'community_focus_log', 3600, 30) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;

  perform private.ensure_profile_rows(uid);

  insert into public.user_focus_logs (user_id, duration_seconds, label, source)
  values (uid, p_duration_seconds, cleaned_label, src);

  for tm_rec in
    select t.id, t.total_focus_seconds
    from public.teams t
    join public.team_members tm on tm.team_id = t.id and tm.user_id = uid
    where t.archived_at is null
    for update of t
  loop
    next_total := tm_rec.total_focus_seconds + p_duration_seconds;
    update public.teams
    set total_focus_seconds = next_total
    where id = tm_rec.id;

    if (tm_rec.total_focus_seconds / 36000) < (next_total / 36000) then
      insert into public.team_activity_events (team_id, actor_id, event_type, payload)
      values (
        tm_rec.id, uid, 'focus_milestone',
        jsonb_build_object('total_hours', (next_total / 3600)::integer)
      );
    end if;
  end loop;

  if src = 'pomodoro' then
    update public.user_live_focus
    set is_focusing = false, focus_label = '', started_at = null, ends_at = null, updated_at = clock_timestamp()
    where user_id = uid;
  end if;

  return jsonb_build_object('logged', true, 'duration_seconds', p_duration_seconds, 'source', src);
end;
$$;
revoke all on function public.record_community_focus_session(integer, text, text) from public, anon, authenticated;
grant execute on function public.record_community_focus_session(integer, text, text) to authenticated;

create or replace function public.share_resource_to_group(
  p_team_id uuid,
  p_module text,
  p_title text,
  p_description text default '',
  p_collection_id uuid default null,
  p_project_id uuid default null,
  p_access_mode text default 'viewer'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  caller_role text;
  cleaned_title text := btrim(coalesce(p_title, ''));
  cleaned_desc text := left(btrim(coalesce(p_description, '')), 300);
  mode text := case when p_access_mode in ('viewer', 'editor') then p_access_mode else 'viewer' end;
  resolved_col_id uuid := p_collection_id;
  resolved_proj_id uuid := p_project_id;
  res_id uuid;
  actor_username text;
  actor_name text;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  caller_role := private.team_member_role(p_team_id, uid);
  if caller_role is null or caller_role = 'guest' then
    raise exception 'TEAM_ACCESS_DENIED' using errcode = '42501';
  end if;

  if coalesce(p_module, '') not in ('plans', 'detailed', 'code', 'learning', 'flashcards', 'tasks', 'periodic', 'workout', 'activities') then
    raise exception 'INVALID_MODULE' using errcode = '22023';
  end if;
  if length(cleaned_title) < 1 or length(cleaned_title) > 120 then
    raise exception 'INVALID_RESOURCE_TITLE' using errcode = '22023';
  end if;

  if resolved_col_id is not null then
    if not public.collection_member(resolved_col_id) then
      raise exception 'COLLECTION_ACCESS_DENIED' using errcode = '42501';
    end if;
  end if;

  if resolved_proj_id is not null then
    if not exists (
      select 1 from public.work_projects wp
      where wp.id = resolved_proj_id
        and (
          wp.user_id = uid
          or wp.team_id = p_team_id
        )
    ) then
      raise exception 'PROJECT_ACCESS_DENIED' using errcode = '42501';
    end if;

    update public.work_projects
    set team_id = p_team_id, version = version + 1
    where id = resolved_proj_id and team_id is null and user_id = uid;
  end if;

  insert into public.team_shared_collections (
    team_id, module, title, description, collection_id, project_id, access_mode, shared_by
  )
  values (
    p_team_id, p_module, cleaned_title, cleaned_desc, resolved_col_id, resolved_proj_id, mode, uid
  )
  returning id into res_id;

  perform private.ensure_profile_rows(uid);
  select username, display_name into actor_username, actor_name from public.profiles where id = uid;

  insert into public.team_activity_events (team_id, actor_id, event_type, payload)
  values (
    p_team_id,
    uid,
    case when p_module = 'tasks' and resolved_proj_id is not null then 'project_linked' else 'resource_shared' end,
    jsonb_build_object(
      'resource_id', res_id,
      'module', p_module,
      'title', cleaned_title,
      'actor_username', actor_username,
      'actor_name', coalesce(actor_name, '')
    )
  );

  return jsonb_build_object(
    'id', res_id,
    'team_id', p_team_id,
    'module', p_module,
    'title', cleaned_title,
    'description', cleaned_desc,
    'collection_id', resolved_col_id,
    'project_id', resolved_proj_id,
    'access_mode', mode
  );
end;
$$;
revoke all on function public.share_resource_to_group(uuid, text, text, text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.share_resource_to_group(uuid, text, text, text, uuid, uuid, text) to authenticated;

create or replace function public.remove_group_shared_resource(p_resource_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  res public.team_shared_collections%rowtype;
  caller_role text;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into res from public.team_shared_collections where id = p_resource_id;
  if res.id is null then
    raise exception 'RESOURCE_NOT_FOUND' using errcode = 'P0002';
  end if;

  caller_role := private.team_member_role(res.team_id, uid);
  if res.shared_by <> uid and coalesce(caller_role, '') not in ('owner', 'admin') then
    raise exception 'TEAM_ADMIN_REQUIRED' using errcode = '42501';
  end if;

  delete from public.team_shared_collections where id = res.id;
  return jsonb_build_object('removed', true, 'id', res.id);
end;
$$;
revoke all on function public.remove_group_shared_resource(uuid) from public, anon, authenticated;
grant execute on function public.remove_group_shared_resource(uuid) to authenticated;

create or replace function public.open_or_create_group_focus_room(p_team_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  t public.teams%rowtype;
  room public.focus_rooms%rowtype;
  rid uuid;
  code text;
  active_count integer;
  actor_username text;
  actor_name text;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into t from public.teams where id = p_team_id and archived_at is null for update;
  if t.id is null then
    raise exception 'TEAM_NOT_FOUND' using errcode = 'P0002';
  end if;

  if not private.is_team_member(t.id, uid) then
    raise exception 'TEAM_ACCESS_DENIED' using errcode = '42501';
  end if;

  if t.default_focus_room_id is not null then
    select * into room from public.focus_rooms where id = t.default_focus_room_id and status <> 'ended' for update;
  end if;

  if room.id is null then
    code := lower(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
    perform private.ensure_profile_rows(uid);

    insert into public.focus_rooms (host_id, title, visibility, invite_code, max_participants, focus_minutes, break_minutes)
    values (uid, left(t.name || ' · Odak Odası', 80), 'link_only', code, 30, 25, 5)
    returning id into rid;

    insert into public.focus_room_members (room_id, user_id, role)
    values (rid, uid, 'host')
    on conflict (room_id, user_id) do update set role = 'host', left_at = null, joined_at = clock_timestamp();

    update public.teams set default_focus_room_id = rid where id = t.id;

    select username, display_name into actor_username, actor_name from public.profiles where id = uid;
    insert into public.team_activity_events (team_id, actor_id, event_type, payload)
    values (
      t.id, uid, 'focus_room_started',
      jsonb_build_object('room_id', rid, 'actor_username', actor_username, 'actor_name', coalesce(actor_name, ''))
    );

    return private.build_focus_room_json(rid);
  end if;

  if not private.is_focus_room_member(room.id, uid) then
    select count(*) into active_count from public.focus_room_members where room_id = room.id and left_at is null;
    if active_count >= room.max_participants then
      raise exception 'ROOM_FULL' using errcode = 'P0001';
    end if;
    perform private.ensure_profile_rows(uid);
    insert into public.focus_room_members (room_id, user_id, role, left_at)
    values (room.id, uid, case when room.host_id = uid then 'host' else 'participant' end, null)
    on conflict (room_id, user_id) do update set left_at = null, joined_at = clock_timestamp();
  end if;

  if room.status = 'focus' and room.session_seq > 0 then
    insert into public.focus_room_participations (room_id, session_seq, user_id, started_at)
    values (room.id, room.session_seq, uid, clock_timestamp())
    on conflict (room_id, session_seq, user_id) do update set started_at = clock_timestamp(), ended_at = null;
  end if;

  return private.build_focus_room_json(room.id);
end;
$$;
revoke all on function public.open_or_create_group_focus_room(uuid) from public, anon, authenticated;
grant execute on function public.open_or_create_group_focus_room(uuid) to authenticated;

create or replace function public.get_community_group_detail(
  p_team_id uuid,
  p_leaderboard_period text default 'week'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  t public.teams%rowtype;
  is_mem boolean;
  my_role text;
  period text := case when p_leaderboard_period in ('day', 'week', 'all') then p_leaderboard_period else 'week' end;
  since_ts timestamptz;
  week_start timestamptz := date_trunc('week', clock_timestamp());
  weekly_team_sec bigint;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into t from public.teams where id = p_team_id and archived_at is null;
  if t.id is null then
    raise exception 'TEAM_NOT_FOUND' using errcode = 'P0002';
  end if;

  is_mem := private.is_team_member(t.id, uid);
  if not is_mem and t.visibility not in ('public', 'unlisted') then
    raise exception 'TEAM_ACCESS_DENIED' using errcode = '42501';
  end if;

  my_role := private.team_member_role(t.id, uid);
  since_ts := case
    when period = 'day' then date_trunc('day', clock_timestamp())
    when period = 'week' then week_start
    else null
  end;

  select coalesce(sum(ufl.duration_seconds), 0)::bigint into weekly_team_sec
  from public.user_focus_logs ufl
  join public.team_members tm on tm.team_id = t.id and tm.user_id = ufl.user_id
  where ufl.completed_at >= week_start;

  return jsonb_build_object(
    'id', t.id,
    'name', t.name,
    'description', t.description,
    'avatar_tone', t.avatar_tone,
    'avatar_url', t.avatar_url,
    'owner_id', t.owner_id,
    'visibility', t.visibility,
    'join_policy', t.join_policy,
    'group_code', t.group_code,
    'category', t.category,
    'tags', t.tags,
    'max_members', t.max_members,
    'member_count', t.member_count,
    'total_focus_seconds', t.total_focus_seconds,
    'weekly_focus_goal_minutes', t.weekly_focus_goal_minutes,
    'weekly_team_focus_seconds', weekly_team_sec,
    'pinned_announcement', t.pinned_announcement,
    'default_focus_room_id', t.default_focus_room_id,
    'my_role', my_role,
    'is_member', is_mem,
    'has_pending_request', exists (
      select 1 from public.team_join_requests jr
      where jr.team_id = t.id and jr.user_id = uid and jr.status = 'pending'
    ),
    'pending_requests_count', case when my_role in ('owner', 'admin') then (
      select count(*)::integer from public.team_join_requests jr
      where jr.team_id = t.id and jr.status = 'pending'
    ) else 0 end,
    'created_at', t.created_at,
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', tm.user_id,
        'role', tm.role,
        'username', p.username,
        'display_name', coalesce(p.display_name, ''),
        'avatar_tone', coalesce(p.avatar_tone, 'slate'),
        'avatar_url', coalesce(p.avatar_url, ''),
        'joined_at', tm.joined_at,
        'is_focusing', (
          ulf.is_focusing = true
          and ulf.updated_at > clock_timestamp() - interval '3 hours'
          and (ulf.ends_at is null or ulf.ends_at > clock_timestamp() - interval '15 minutes')
          and coalesce(uss.show_focus_status, true)
        ),
        'focus_label', case
          when ulf.is_focusing = true
            and ulf.updated_at > clock_timestamp() - interval '3 hours'
            and (ulf.ends_at is null or ulf.ends_at > clock_timestamp() - interval '15 minutes')
            and coalesce(uss.show_focus_status, true)
          then coalesce(ulf.focus_label, '')
          else ''
        end
      ) order by (tm.role = 'owner') desc, tm.joined_at asc), '[]'::jsonb)
      from public.team_members tm
      left join public.profiles p on p.id = tm.user_id
      left join public.user_live_focus ulf on ulf.user_id = tm.user_id
      left join public.user_social_settings uss on uss.user_id = tm.user_id
      where tm.team_id = t.id
    ),
    'leaderboard', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', lb.user_id,
        'role', lb.role,
        'username', lb.username,
        'display_name', lb.display_name,
        'avatar_tone', lb.avatar_tone,
        'avatar_url', lb.avatar_url,
        'focus_seconds', lb.focus_seconds,
        'is_focusing', lb.is_focusing,
        'focus_label', lb.focus_label
      ) order by lb.focus_seconds desc, lb.is_focusing desc, lb.joined_at asc), '[]'::jsonb)
      from (
        select
          tm.user_id,
          tm.role,
          tm.joined_at,
          p.username,
          coalesce(p.display_name, '') as display_name,
          coalesce(p.avatar_tone, 'slate') as avatar_tone,
          coalesce(p.avatar_url, '') as avatar_url,
          coalesce((
            select sum(ufl.duration_seconds)::bigint
            from public.user_focus_logs ufl
            where ufl.user_id = tm.user_id
              and (since_ts is null or ufl.completed_at >= since_ts)
          ), 0)::bigint as focus_seconds,
          (
            ulf.is_focusing = true
            and ulf.updated_at > clock_timestamp() - interval '3 hours'
            and (ulf.ends_at is null or ulf.ends_at > clock_timestamp() - interval '15 minutes')
            and coalesce(uss.show_focus_status, true)
          ) as is_focusing,
          case
            when ulf.is_focusing = true
              and ulf.updated_at > clock_timestamp() - interval '3 hours'
              and (ulf.ends_at is null or ulf.ends_at > clock_timestamp() - interval '15 minutes')
              and coalesce(uss.show_focus_status, true)
            then coalesce(ulf.focus_label, '')
            else ''
          end as focus_label
        from public.team_members tm
        left join public.profiles p on p.id = tm.user_id
        left join public.user_live_focus ulf on ulf.user_id = tm.user_id
        left join public.user_social_settings uss on uss.user_id = tm.user_id
        where tm.team_id = t.id
      ) lb
    ),
    'projects', case when is_mem then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', wp.id,
        'name', wp.name,
        'workspace_id', wp.workspace_id,
        'created_at', wp.created_at,
        'todo_count', (select count(*)::integer from public.work_tasks wt where wt.project_id = wp.id and wt.deleted_at is null and wt.status = 'todo'),
        'doing_count', (select count(*)::integer from public.work_tasks wt where wt.project_id = wp.id and wt.deleted_at is null and wt.status = 'doing'),
        'done_count', (select count(*)::integer from public.work_tasks wt where wt.project_id = wp.id and wt.deleted_at is null and wt.status = 'done')
      ) order by wp.created_at desc), '[]'::jsonb)
      from public.work_projects wp
      where wp.team_id = t.id and not wp.archived
    ) else '[]'::jsonb end,
    'shared_resources', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', tsc.id,
        'team_id', tsc.team_id,
        'module', tsc.module,
        'title', tsc.title,
        'description', tsc.description,
        'collection_id', tsc.collection_id,
        'project_id', tsc.project_id,
        'access_mode', tsc.access_mode,
        'shared_by', tsc.shared_by,
        'shared_by_username', sp.username,
        'shared_by_name', coalesce(sp.display_name, ''),
        'created_at', tsc.created_at
      ) order by tsc.created_at desc), '[]'::jsonb)
      from public.team_shared_collections tsc
      left join public.profiles sp on sp.id = tsc.shared_by
      where tsc.team_id = t.id
    ),
    'activity_events', case when is_mem then (
      select coalesce(jsonb_agg(ev_row), '[]'::jsonb)
      from (
        select jsonb_build_object(
          'id', ev.id,
          'event_type', ev.event_type,
          'actor_id', ev.actor_id,
          'actor_username', ap.username,
          'actor_name', coalesce(ap.display_name, ''),
          'payload', ev.payload,
          'created_at', ev.created_at
        ) as ev_row
        from public.team_activity_events ev
        left join public.profiles ap on ap.id = ev.actor_id
        where ev.team_id = t.id
        order by ev.created_at desc
        limit 40
      ) sub_ev
    ) else '[]'::jsonb end
  );
end;
$$;
revoke all on function public.get_community_group_detail(uuid, text) from public, anon, authenticated;
grant execute on function public.get_community_group_detail(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;

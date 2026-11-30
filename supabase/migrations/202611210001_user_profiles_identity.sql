-- Phase 1: @username identity, social privacy settings, user blocks, and rate-limited profile search.
-- Apply after 202610230001_api_budgets.sql, 202611140011_optional_mfa.sql, and 202611140014_default_privileges.sql.
begin;

create schema if not exists private;

-- 1. Core public profile table (permanent UUID decoupled from mutable @username)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text,
  display_name text not null default '' check (length(display_name) <= 80),
  avatar_tone text not null default 'slate' check (avatar_tone in ('slate', 'indigo', 'emerald', 'amber', 'rose')),
  avatar_url text not null default '' check (length(avatar_url) <= 65536),
  bio text not null default '' check (length(bio) <= 160),
  username_changed_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint profiles_username_format check (
    username is null or (
      username = lower(username)
      and username ~ '^[a-z0-9](?:[a-z0-9._]{1,22}[a-z0-9])?$'
      and username !~ '\.\.'
    )
  )
);

alter table public.profiles add column if not exists avatar_url text not null default '' check (length(avatar_url) <= 65536);

create unique index if not exists profiles_username_unique
  on public.profiles (username)
  where username is not null;

create index if not exists profiles_username_prefix_idx
  on public.profiles (username text_pattern_ops)
  where username is not null;

alter table public.profiles enable row level security;

drop policy if exists require_verified_mfa on public.profiles;
create policy require_verified_mfa on public.profiles as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists profiles_self_select on public.profiles;
create policy profiles_self_select on public.profiles
  for select to authenticated
  using (id = auth.uid());

-- Direct writes are revoked; all profile & username mutations go through validated SECURITY DEFINER RPCs.
revoke all on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated;
grant all on table public.profiles to service_role;

-- 2. Social privacy preferences
create table if not exists public.user_social_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  discoverability text not null default 'everyone' check (discoverability in ('everyone', 'exact_only', 'nobody')),
  allow_invites_from text not null default 'everyone' check (allow_invites_from in ('everyone', 'connections_only', 'nobody')),
  show_focus_status boolean not null default true,
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.user_social_settings enable row level security;

drop policy if exists require_verified_mfa on public.user_social_settings;
create policy require_verified_mfa on public.user_social_settings as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists user_social_settings_self_select on public.user_social_settings;
create policy user_social_settings_self_select on public.user_social_settings
  for select to authenticated
  using (user_id = auth.uid());

revoke all on table public.user_social_settings from public, anon, authenticated;
grant select on table public.user_social_settings to authenticated;
grant all on table public.user_social_settings to service_role;

-- 3. Bidirectional user blocking
create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_no_self check (blocker_id <> blocked_id)
);

create index if not exists user_blocks_blocked_idx
  on public.user_blocks (blocked_id, blocker_id);

alter table public.user_blocks enable row level security;

drop policy if exists require_verified_mfa on public.user_blocks;
create policy require_verified_mfa on public.user_blocks as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists user_blocks_self_select on public.user_blocks;
create policy user_blocks_self_select on public.user_blocks
  for select to authenticated
  using (blocker_id = auth.uid());

revoke all on table public.user_blocks from public, anon, authenticated;
grant select on table public.user_blocks to authenticated;
grant all on table public.user_blocks to service_role;

-- 4. Reserved system/brand handles (private schema)
create table if not exists private.reserved_usernames (
  username text primary key check (username = lower(username) and length(username) between 1 and 64),
  reason text not null default 'system'
);

alter table private.reserved_usernames enable row level security;
revoke all on table private.reserved_usernames from public, anon, authenticated;
grant all on table private.reserved_usernames to service_role;

insert into private.reserved_usernames (username, reason) values
  ('admin', 'system'),
  ('administrator', 'system'),
  ('support', 'system'),
  ('help', 'system'),
  ('system', 'system'),
  ('root', 'system'),
  ('api', 'system'),
  ('auth', 'system'),
  ('login', 'system'),
  ('signup', 'system'),
  ('settings', 'system'),
  ('profile', 'system'),
  ('profiles', 'system'),
  ('account', 'system'),
  ('team', 'system'),
  ('teams', 'system'),
  ('workspace', 'system'),
  ('workspaces', 'system'),
  ('focus', 'system'),
  ('pomodoro', 'brand'),
  ('pomodolist', 'brand'),
  ('pomonotes', 'brand'),
  ('promptvault', 'brand'),
  ('official', 'brand'),
  ('staff', 'system'),
  ('moderator', 'system'),
  ('mod', 'system'),
  ('security', 'system'),
  ('privacy', 'system'),
  ('terms', 'system'),
  ('billing', 'system'),
  ('ai', 'system'),
  ('bot', 'system'),
  ('assistant', 'system'),
  ('null', 'system'),
  ('undefined', 'system'),
  ('me', 'system'),
  ('you', 'system'),
  ('user', 'system'),
  ('users', 'system')
on conflict (username) do nothing;

-- 5. Released username history (30-day anti-impersonation reservation)
create table if not exists private.username_history (
  id bigint generated always as identity primary key,
  username text not null check (username = lower(username)),
  user_id uuid not null references auth.users(id) on delete cascade,
  released_at timestamptz not null default clock_timestamp(),
  reserved_until timestamptz not null default clock_timestamp() + interval '30 days'
);

create index if not exists username_history_active_idx
  on private.username_history (username, reserved_until desc);

alter table private.username_history enable row level security;
revoke all on table private.username_history from public, anon, authenticated;
grant all on table private.username_history to service_role;

create or replace function private.is_valid_profile_avatar_url(val text)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select val is not null
    and length(val) <= 65536
    and (
      val = ''
      or val ~* '^https?://[^\s<>"]+$'
      or val ~* '^data:image/(png|jpeg|jpg|webp|gif|svg\+xml);(base64,[a-z0-9+/=\s]+|utf8,[^\s<>"]+)$'
    );
$$;
revoke all on function private.is_valid_profile_avatar_url(text) from public, anon, authenticated;

-- 6. Backfill existing accounts safely from auth.users metadata
insert into public.profiles (id, display_name, avatar_tone, avatar_url)
select
  u.id,
  left(coalesce(
    nullif(btrim(u.raw_user_meta_data->>'full_name'), ''),
    nullif(btrim(u.raw_user_meta_data->>'name'), ''),
    ''
  ), 80),
  case
    when (u.raw_user_meta_data->>'avatar_tone') in ('slate', 'indigo', 'emerald', 'amber', 'rose')
      then u.raw_user_meta_data->>'avatar_tone'
    else 'slate'
  end,
  case
    when private.is_valid_profile_avatar_url(coalesce(nullif(btrim(u.raw_user_meta_data->>'avatar_url'), ''), nullif(btrim(u.raw_user_meta_data->>'picture'), ''), ''))
      then coalesce(nullif(btrim(u.raw_user_meta_data->>'avatar_url'), ''), nullif(btrim(u.raw_user_meta_data->>'picture'), ''), '')
    else ''
  end
from auth.users u
on conflict (id) do nothing;

insert into public.user_social_settings (user_id)
select u.id from auth.users u
on conflict (user_id) do nothing;

-- 7. Internal helpers
create or replace function private.normalize_username(raw text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select lower(regexp_replace(btrim(coalesce(raw, '')), '^@+', ''));
$$;
revoke all on function private.normalize_username(text) from public, anon, authenticated;

create or replace function private.is_valid_username(val text)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $$
  select val is not null
    and val = lower(val)
    and val ~ '^[a-z0-9](?:[a-z0-9._]{1,22}[a-z0-9])?$'
    and val !~ '\.\.';
$$;
revoke all on function private.is_valid_username(text) from public, anon, authenticated;

create or replace function private.ensure_profile_rows(uid uuid)
returns void
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  meta jsonb;
  dname text;
  tone text;
  av_url text;
begin
  if not exists (select 1 from public.profiles where id = uid) then
    select u.raw_user_meta_data into meta from auth.users u where u.id = uid;
    dname := left(coalesce(
      nullif(btrim(meta->>'full_name'), ''),
      nullif(btrim(meta->>'name'), ''),
      ''
    ), 80);
    tone := case
      when (meta->>'avatar_tone') in ('slate', 'indigo', 'emerald', 'amber', 'rose')
        then meta->>'avatar_tone'
      else 'slate'
    end;
    av_url := coalesce(nullif(btrim(meta->>'avatar_url'), ''), nullif(btrim(meta->>'picture'), ''), '');
    if not private.is_valid_profile_avatar_url(av_url) then
      av_url := '';
    end if;
    insert into public.profiles (id, display_name, avatar_tone, avatar_url)
    values (uid, dname, tone, av_url)
    on conflict (id) do nothing;
  end if;

  insert into public.user_social_settings (user_id)
  values (uid)
  on conflict (user_id) do nothing;
end;
$$;
revoke all on function private.ensure_profile_rows(uuid) from public, anon, authenticated;

create or replace function private.build_my_profile_json(uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select jsonb_build_object(
    'id', p.id,
    'username', p.username,
    'display_name', p.display_name,
    'avatar_tone', p.avatar_tone,
    'avatar_url', p.avatar_url,
    'bio', p.bio,
    'username_changed_at', p.username_changed_at,
    'can_change_username_at',
      case
        when p.username_changed_at is null then null
        else p.username_changed_at + interval '30 days'
      end,
    'discoverability', s.discoverability,
    'allow_invites_from', s.allow_invites_from,
    'show_focus_status', s.show_focus_status,
    'updated_at', p.updated_at
  )
  from public.profiles p
  join public.user_social_settings s on s.user_id = p.id
  where p.id = uid;
$$;
revoke all on function private.build_my_profile_json(uuid) from public, anon, authenticated;

-- 8. Authenticated RPCs

create or replace function public.get_my_profile()
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;
  perform private.ensure_profile_rows(uid);
  return private.build_my_profile_json(uid);
end;
$$;
revoke all on function public.get_my_profile() from public, anon, authenticated;
grant execute on function public.get_my_profile() to authenticated;

create or replace function public.check_username_availability(candidate text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  norm text := private.normalize_username(candidate);
  current_username text;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;

  if not private.take_api_budget(uid, 'username_check', 60, 30) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;

  perform private.ensure_profile_rows(uid);
  select username into current_username from public.profiles where id = uid;

  if not private.is_valid_username(norm) then
    return jsonb_build_object('available', false, 'normalized', norm, 'reason', 'INVALID_FORMAT');
  end if;

  if current_username = norm then
    return jsonb_build_object('available', false, 'normalized', norm, 'reason', 'UNCHANGED');
  end if;

  if exists (select 1 from private.reserved_usernames where username = norm) then
    return jsonb_build_object('available', false, 'normalized', norm, 'reason', 'RESERVED');
  end if;

  if exists (select 1 from public.profiles where username = norm and id <> uid) then
    return jsonb_build_object('available', false, 'normalized', norm, 'reason', 'TAKEN');
  end if;

  if exists (
    select 1 from private.username_history
    where username = norm and user_id <> uid and reserved_until > clock_timestamp()
  ) then
    return jsonb_build_object('available', false, 'normalized', norm, 'reason', 'RECENTLY_RESERVED');
  end if;

  return jsonb_build_object('available', true, 'normalized', norm, 'reason', null);
end;
$$;
revoke all on function public.check_username_availability(text) from public, anon, authenticated;
grant execute on function public.check_username_availability(text) to authenticated;

create or replace function public.claim_or_update_username(new_username text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  norm text := private.normalize_username(new_username);
  current_row public.profiles%rowtype;
  now_ts timestamptz := clock_timestamp();
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;

  if not private.take_api_budget(uid, 'username_change', 3600, 5) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;

  if not private.is_valid_username(norm) then
    raise exception 'INVALID_USERNAME' using errcode = '22023';
  end if;

  perform private.ensure_profile_rows(uid);

  -- Serialize concurrent claims on the same handle and on this user's row
  perform pg_advisory_xact_lock(hashtext('username:' || norm));
  select * into current_row from public.profiles where id = uid for update;

  if current_row.username = norm then
    raise exception 'USERNAME_UNCHANGED' using errcode = '22023';
  end if;

  -- Enforce 30-day cooldown only when changing an already-set username
  if current_row.username is not null
     and current_row.username_changed_at is not null
     and current_row.username_changed_at > now_ts - interval '30 days' then
    raise exception 'USERNAME_COOLDOWN' using errcode = 'P0001';
  end if;

  if exists (select 1 from private.reserved_usernames where username = norm) then
    raise exception 'USERNAME_RESERVED' using errcode = '22023';
  end if;

  if exists (select 1 from public.profiles where username = norm and id <> uid) then
    raise exception 'USERNAME_TAKEN' using errcode = '23505';
  end if;

  if exists (
    select 1 from private.username_history
    where username = norm and user_id <> uid and reserved_until > now_ts
  ) then
    raise exception 'USERNAME_RECENTLY_RESERVED' using errcode = '23505';
  end if;

  -- Reserve old username for 30 days to prevent impersonation
  if current_row.username is not null then
    insert into private.username_history (username, user_id, released_at, reserved_until)
    values (current_row.username, uid, now_ts, now_ts + interval '30 days');
  end if;

  update public.profiles
  set
    username = norm,
    username_changed_at = case when current_row.username is null then username_changed_at else now_ts end,
    updated_at = now_ts
  where id = uid;

  return private.build_my_profile_json(uid);
end;
$$;
revoke all on function public.claim_or_update_username(text) from public, anon, authenticated;
grant execute on function public.claim_or_update_username(text) to authenticated;

drop function if exists public.update_my_profile(text, text, text);
create or replace function public.update_my_profile(
  p_display_name text,
  p_avatar_tone text,
  p_bio text default null,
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
  cleaned_name text := btrim(coalesce(p_display_name, ''));
  cleaned_tone text := coalesce(p_avatar_tone, 'slate');
  cleaned_bio text;
  cleaned_avatar_url text;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;

  if length(cleaned_name) < 1 or length(cleaned_name) > 80 then
    raise exception 'INVALID_NAME' using errcode = '22023';
  end if;

  if cleaned_tone not in ('slate', 'indigo', 'emerald', 'amber', 'rose') then
    raise exception 'INVALID_AVATAR_TONE' using errcode = '22023';
  end if;

  perform private.ensure_profile_rows(uid);

  if p_bio is not null then
    cleaned_bio := btrim(p_bio);
    if length(cleaned_bio) > 160 then
      raise exception 'INVALID_BIO' using errcode = '22023';
    end if;
  end if;

  if p_avatar_url is not null then
    cleaned_avatar_url := btrim(p_avatar_url);
    if not private.is_valid_profile_avatar_url(cleaned_avatar_url) then
      raise exception 'INVALID_AVATAR_URL' using errcode = '22023';
    end if;
  end if;

  update public.profiles
  set
    display_name = cleaned_name,
    avatar_tone = cleaned_tone,
    avatar_url = coalesce(cleaned_avatar_url, avatar_url),
    bio = coalesce(cleaned_bio, bio),
    updated_at = clock_timestamp()
  where id = uid;

  return private.build_my_profile_json(uid);
end;
$$;
revoke all on function public.update_my_profile(text, text, text, text) from public, anon, authenticated;
grant execute on function public.update_my_profile(text, text, text, text) to authenticated;

create or replace function public.update_social_settings(
  p_discoverability text,
  p_allow_invites_from text,
  p_show_focus_status boolean
)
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
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;

  if p_discoverability not in ('everyone', 'exact_only', 'nobody') then
    raise exception 'INVALID_SOCIAL_SETTINGS' using errcode = '22023';
  end if;

  if p_allow_invites_from not in ('everyone', 'connections_only', 'nobody') then
    raise exception 'INVALID_SOCIAL_SETTINGS' using errcode = '22023';
  end if;

  perform private.ensure_profile_rows(uid);

  update public.user_social_settings
  set
    discoverability = p_discoverability,
    allow_invites_from = p_allow_invites_from,
    show_focus_status = coalesce(p_show_focus_status, true),
    updated_at = clock_timestamp()
  where user_id = uid;

  return private.build_my_profile_json(uid);
end;
$$;
revoke all on function public.update_social_settings(text, text, boolean) from public, anon, authenticated;
grant execute on function public.update_social_settings(text, text, boolean) to authenticated;

create or replace function public.search_profiles(
  p_query text,
  p_limit integer default 8
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  norm text := private.normalize_username(p_query);
  escaped_prefix text;
  safe_limit integer := least(greatest(coalesce(p_limit, 8), 1), 10);
  results jsonb;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;

  if not private.take_api_budget(uid, 'profile_search', 60, 30) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;

  if length(norm) < 2 or length(norm) > 24 then
    return '[]'::jsonb;
  end if;

  -- Escape LIKE wildcards so % or _ in input cannot widen the search
  escaped_prefix := replace(replace(replace(norm, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  select coalesce(jsonb_agg(row_json), '[]'::jsonb)
  into results
  from (
    select jsonb_build_object(
      'id', p.id,
      'username', p.username,
      'display_name', p.display_name,
      'avatar_tone', p.avatar_tone,
      'avatar_url', p.avatar_url
    ) as row_json
    from public.profiles p
    join public.user_social_settings s on s.user_id = p.id
    where p.id <> uid
      and p.username is not null
      and (
        (s.discoverability = 'everyone' and p.username like escaped_prefix escape '\')
        or (s.discoverability = 'exact_only' and p.username = norm)
      )
      and not exists (
        select 1 from public.user_blocks b
        where (b.blocker_id = uid and b.blocked_id = p.id)
           or (b.blocker_id = p.id and b.blocked_id = uid)
      )
    order by
      (p.username = norm) desc,
      length(p.username) asc,
      p.username asc
    limit safe_limit
  ) sub;

  return results;
end;
$$;
revoke all on function public.search_profiles(text, integer) from public, anon, authenticated;
grant execute on function public.search_profiles(text, integer) to authenticated;

create or replace function public.block_user(target_id uuid)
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
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;

  if target_id is null or target_id = uid then
    raise exception 'INVALID_BLOCK_TARGET' using errcode = '22023';
  end if;

  if not exists (select 1 from auth.users where id = target_id) then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0002';
  end if;

  insert into public.user_blocks (blocker_id, blocked_id)
  values (uid, target_id)
  on conflict (blocker_id, blocked_id) do nothing;

  return jsonb_build_object('blocked', true, 'target_id', target_id);
end;
$$;
revoke all on function public.block_user(uuid) from public, anon, authenticated;
grant execute on function public.block_user(uuid) to authenticated;

create or replace function public.unblock_user(target_id uuid)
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
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;

  delete from public.user_blocks
  where blocker_id = uid and blocked_id = target_id;

  return jsonb_build_object('blocked', false, 'target_id', target_id);
end;
$$;
revoke all on function public.unblock_user(uuid) from public, anon, authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;

create or replace function public.list_blocked_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  results jsonb;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.blocked_id,
    'username', p.username,
    'display_name', coalesce(p.display_name, ''),
    'avatar_tone', coalesce(p.avatar_tone, 'slate'),
    'avatar_url', coalesce(p.avatar_url, ''),
    'blocked_at', b.created_at
  ) order by b.created_at desc), '[]'::jsonb)
  into results
  from public.user_blocks b
  left join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = uid;

  return results;
end;
$$;
revoke all on function public.list_blocked_users() from public, anon, authenticated;
grant execute on function public.list_blocked_users() to authenticated;

notify pgrst, 'reload schema';
commit;

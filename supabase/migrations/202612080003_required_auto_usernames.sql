-- Guarantee every user receives a unique, standardized @username automatically
-- on signup and migration backfill, while keeping custom edits collision-safe.

begin;

-- 1. Track whether a user's current handle was manually chosen (or existed before backfill)
alter table public.profiles
  add column if not exists username_is_custom boolean not null default false;

update public.profiles
set username_is_custom = true
where username is not null
  and btrim(username) <> ''
  and username_is_custom = false;

-- 2. Turkish-aware slug helper (transliterates BEFORE lower() so 'İ' maps cleanly to 'i')
create or replace function private.slugify_username_base(raw text)
returns text
language sql
immutable
set search_path = pg_catalog
as $$
  select left(
    regexp_replace(
      lower(
        translate(coalesce(raw, ''), 'ÇçĞğİıIÖöŞşÜü', 'ccggiiioossuu')
      ),
      '[^a-z0-9]+',
      '',
      'g'
    ),
    16
  );
$$;
revoke all on function private.slugify_username_base(text) from public, anon, authenticated;

-- 3. Collision-safe, advisory-locked unique username generator
create or replace function private.generate_unique_username(
  uid uuid,
  raw_display_name text default ''
)
returns text
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  slug text := private.slugify_username_base(raw_display_name);
  base text := case when length(slug) >= 3 then slug else 'user' end;
  use_short_suffix boolean := length(slug) >= 3;
  candidate text;
  suffix text;
  attempt integer;
begin
  for attempt in 1..32 loop
    if use_short_suffix and attempt <= 16 then
      suffix := floor(1000 + random() * 9000)::integer::text;
    else
      suffix := floor(100000 + random() * 900000)::integer::text;
    end if;

    candidate := base || '_' || suffix;
    perform pg_advisory_xact_lock(hashtext('username:' || candidate));

    if private.is_valid_username(candidate)
       and not exists (select 1 from private.reserved_usernames where username = candidate)
       and not exists (select 1 from public.profiles where username = candidate and id is distinct from uid)
       and not exists (
         select 1 from private.username_history
         where username = candidate and user_id is distinct from uid and reserved_until > clock_timestamp()
       ) then
      return candidate;
    end if;
  end loop;

  -- Deterministic entropy fallback if all 32 numeric draws collided
  for attempt in 1..16 loop
    suffix := substr(
      md5(coalesce(uid::text, '') || ':' || attempt::text || ':' || clock_timestamp()::text || ':' || random()::text),
      1,
      8
    );
    candidate := left(base, 15) || '_' || suffix;
    perform pg_advisory_xact_lock(hashtext('username:' || candidate));

    if private.is_valid_username(candidate)
       and not exists (select 1 from private.reserved_usernames where username = candidate)
       and not exists (select 1 from public.profiles where username = candidate and id is distinct from uid)
       and not exists (
         select 1 from private.username_history
         where username = candidate and user_id is distinct from uid and reserved_until > clock_timestamp()
       ) then
      return candidate;
    end if;
  end loop;

  raise exception 'USERNAME_GENERATION_FAILED' using errcode = 'P0001';
end;
$$;
revoke all on function private.generate_unique_username(uuid, text) from public, anon, authenticated;

-- 4. Ensure new/lazy profile initialization always assigns a unique username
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
  assigned_username text;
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
    assigned_username := private.generate_unique_username(uid, dname);

    insert into public.profiles (id, username, username_is_custom, display_name, avatar_tone, avatar_url)
    values (uid, assigned_username, false, dname, tone, av_url)
    on conflict (id) do nothing;
  end if;

  insert into public.user_social_settings (user_id)
  values (uid)
  on conflict (user_id) do nothing;
end;
$$;
revoke all on function private.ensure_profile_rows(uuid) from public, anon, authenticated;

-- 5. Backfill any auth.users missing profile rows and any profiles with NULL/empty usernames
do $$
declare
  rec record;
begin
  for rec in
    select u.id
    from auth.users u
    left join public.profiles p on p.id = u.id
    where p.id is null
  loop
    perform private.ensure_profile_rows(rec.id);
  end loop;

  for rec in
    select p.id, p.display_name
    from public.profiles p
    where p.username is null or btrim(p.username) = ''
    order by p.created_at asc, p.id asc
  loop
    update public.profiles
    set
      username = private.generate_unique_username(rec.id, rec.display_name),
      username_is_custom = false,
      updated_at = clock_timestamp()
    where id = rec.id
      and (username is null or btrim(username) = '');
  end loop;
end;
$$;

-- 6. Enforce NOT NULL and valid format at table level + defensive triggers
alter table public.profiles drop constraint if exists profiles_username_format;
alter table public.profiles alter column username set not null;
alter table public.profiles add constraint profiles_username_format check (
  username = lower(username)
  and username ~ '^[a-z0-9](?:[a-z0-9._]{1,22}[a-z0-9])?$'
  and username !~ '\.\.'
);

create or replace function private.ensure_profile_username_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if new.username is null or btrim(new.username) = '' then
      new.username := private.generate_unique_username(new.id, new.display_name);
      new.username_is_custom := false;
    else
      new.username := private.normalize_username(new.username);
    end if;
    return new;
  end if;

  if new.username is null or btrim(new.username) = '' then
    raise exception 'INVALID_USERNAME' using errcode = '22023';
  end if;
  new.username := private.normalize_username(new.username);
  return new;
end;
$$;
revoke all on function private.ensure_profile_username_trigger() from public, anon, authenticated;

drop trigger if exists ensure_profile_username on public.profiles;
create trigger ensure_profile_username
before insert or update of username on public.profiles
for each row
execute function private.ensure_profile_username_trigger();

create or replace function private.handle_new_auth_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
begin
  perform private.ensure_profile_rows(new.id);
  return new;
end;
$$;
revoke all on function private.handle_new_auth_user_profile() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert on auth.users
for each row
execute function private.handle_new_auth_user_profile();

-- 7. Project username_is_custom and allow free first customization of auto-assigned handles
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
    'username_is_custom', p.username_is_custom,
    'display_name', p.display_name,
    'avatar_tone', p.avatar_tone,
    'avatar_url', p.avatar_url,
    'cover_url', coalesce(p.cover_url, ''),
    'cover_focal_x', coalesce(p.cover_focal_x, 50),
    'cover_focal_y', coalesce(p.cover_focal_y, 50),
    'bio', p.bio,
    'username_changed_at', p.username_changed_at,
    'can_change_username_at',
      case
        when not p.username_is_custom or p.username_changed_at is null then null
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

  -- Serialize concurrent claims on the requested handle and this user's row
  perform pg_advisory_xact_lock(hashtext('username:' || norm));
  select * into current_row from public.profiles where id = uid for update;

  if current_row.username = norm then
    raise exception 'USERNAME_UNCHANGED' using errcode = '22023';
  end if;

  -- Cooldown applies only after a user has previously switched from a custom handle
  if current_row.username_is_custom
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

  -- Reserve old custom handles for 30 days; auto-assigned handles do not need cooldown reservation
  if current_row.username is not null and current_row.username_is_custom then
    insert into private.username_history (username, user_id, released_at, reserved_until)
    values (current_row.username, uid, now_ts, now_ts + interval '30 days');
  end if;

  update public.profiles
  set
    username = norm,
    username_is_custom = true,
    username_changed_at = case when not current_row.username_is_custom then username_changed_at else now_ts end,
    updated_at = now_ts
  where id = uid;

  return private.build_my_profile_json(uid);
end;
$$;
revoke all on function public.claim_or_update_username(text) from public, anon, authenticated;
grant execute on function public.claim_or_update_username(text) to authenticated;

select pg_notify('pgrst', 'reload schema');

commit;

-- Public-facing profile showcase: introduction, gallery and member references.
-- Direct table access stays closed; authenticated clients use validated RPCs.

begin;

create table if not exists public.profile_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  photo_url text not null,
  caption text not null default '' check (length(caption) <= 120),
  position smallint not null default 0 check (position between 0 and 5),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint profile_photos_url_check check (private.is_valid_profile_avatar_url(photo_url))
);

create index if not exists profile_photos_user_order_idx
  on public.profile_photos (user_id, position, created_at, id);

create table if not exists public.profile_references (
  id uuid primary key default gen_random_uuid(),
  profile_user_id uuid not null references auth.users(id) on delete cascade,
  author_user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (length(body) between 20 and 500),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint profile_references_no_self check (profile_user_id <> author_user_id),
  constraint profile_references_unique_author unique (profile_user_id, author_user_id)
);

create index if not exists profile_references_profile_idx
  on public.profile_references (profile_user_id, updated_at desc, id);

alter table public.profile_photos enable row level security;
alter table public.profile_references enable row level security;

drop policy if exists require_verified_mfa on public.profile_photos;
create policy require_verified_mfa on public.profile_photos as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists require_verified_mfa on public.profile_references;
create policy require_verified_mfa on public.profile_references as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

revoke all on table public.profile_photos, public.profile_references from public, anon, authenticated;
grant all on table public.profile_photos, public.profile_references to service_role;

create or replace function private.profile_users_blocked(first_user uuid, second_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.user_blocks b
    where (b.blocker_id = first_user and b.blocked_id = second_user)
       or (b.blocker_id = second_user and b.blocked_id = first_user)
  );
$$;

revoke all on function private.profile_users_blocked(uuid, uuid) from public, anon, authenticated;

create or replace function private.profile_reference_json(reference_row public.profile_references)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', reference_row.id,
    'author_id', reference_row.author_user_id,
    'body', reference_row.body,
    'created_at', reference_row.created_at,
    'updated_at', reference_row.updated_at,
    'author', jsonb_build_object(
      'username', p.username,
      'display_name', p.display_name,
      'avatar_tone', p.avatar_tone,
      'avatar_url', coalesce(p.avatar_url, '')
    )
  )
  from public.profiles p
  where p.id = reference_row.author_user_id;
$$;

revoke all on function private.profile_reference_json(public.profile_references) from public, anon, authenticated;

create or replace function public.get_public_profile(target_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  profile_row public.profiles;
  social_row public.user_social_settings;
  result jsonb;
begin
  if uid is null or target_id is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;

  if uid <> target_id and private.profile_users_blocked(uid, target_id) then
    raise exception 'PROFILE_NOT_AVAILABLE' using errcode = '42501';
  end if;

  select * into profile_row from public.profiles where id = target_id;
  if not found then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0002';
  end if;

  select * into social_row from public.user_social_settings where user_id = target_id;
  if uid <> target_id and coalesce(social_row.discoverability, 'everyone') = 'nobody' then
    raise exception 'PROFILE_NOT_AVAILABLE' using errcode = '42501';
  end if;

  result := jsonb_build_object(
    'id', profile_row.id,
    'username', profile_row.username,
    'display_name', profile_row.display_name,
    'avatar_tone', profile_row.avatar_tone,
    'avatar_url', coalesce(profile_row.avatar_url, ''),
    'bio', profile_row.bio,
    'is_owner', uid = target_id,
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ph.id,
        'url', ph.photo_url,
        'caption', ph.caption,
        'position', ph.position,
        'created_at', ph.created_at
      ) order by ph.position, ph.created_at, ph.id)
      from public.profile_photos ph
      where ph.user_id = target_id
    ), '[]'::jsonb),
    'references', coalesce((
      select jsonb_agg(private.profile_reference_json(r) order by r.updated_at desc, r.id)
      from public.profile_references r
      where r.profile_user_id = target_id
        and not private.profile_users_blocked(target_id, r.author_user_id)
    ), '[]'::jsonb)
  );

  return result;
end;
$$;

create or replace function public.add_profile_photo(p_photo_url text, p_caption text default '')
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  cleaned_url text := btrim(coalesce(p_photo_url, ''));
  cleaned_caption text := btrim(coalesce(p_caption, ''));
  next_position smallint;
  inserted public.profile_photos;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;
  if not private.is_valid_profile_avatar_url(cleaned_url)
     or position('/storage/v1/object/public/profile-avatars/' || uid::text || '/gallery/' in cleaned_url) = 0 then
    raise exception 'INVALID_PROFILE_PHOTO' using errcode = '22023';
  end if;
  if length(cleaned_caption) > 120 then
    raise exception 'INVALID_PROFILE_PHOTO_CAPTION' using errcode = '22023';
  end if;
  if (select count(*) from public.profile_photos where user_id = uid) >= 6 then
    raise exception 'PROFILE_PHOTO_LIMIT' using errcode = '22023';
  end if;

  select coalesce(max(position), -1) + 1 into next_position
  from public.profile_photos where user_id = uid;

  insert into public.profile_photos (user_id, photo_url, caption, position)
  values (uid, cleaned_url, cleaned_caption, least(next_position, 5))
  returning * into inserted;

  return jsonb_build_object('id', inserted.id, 'url', inserted.photo_url, 'caption', inserted.caption,
    'position', inserted.position, 'created_at', inserted.created_at);
end;
$$;

create or replace function public.delete_profile_photo(photo_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  removed public.profile_photos;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;
  delete from public.profile_photos
  where id = photo_id and user_id = uid
  returning * into removed;
  if not found then raise exception 'PROFILE_PHOTO_NOT_FOUND' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', removed.id, 'url', removed.photo_url);
end;
$$;

create or replace function public.save_profile_reference(target_id uuid, p_body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  cleaned_body text := btrim(coalesce(p_body, ''));
  saved public.profile_references;
begin
  if uid is null or target_id is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;
  if uid = target_id then raise exception 'SELF_REFERENCE_NOT_ALLOWED' using errcode = '22023'; end if;
  if length(cleaned_body) < 20 or length(cleaned_body) > 500 then
    raise exception 'INVALID_PROFILE_REFERENCE' using errcode = '22023';
  end if;
  if private.profile_users_blocked(uid, target_id) then
    raise exception 'PROFILE_NOT_AVAILABLE' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = target_id) then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0002';
  end if;

  insert into public.profile_references (profile_user_id, author_user_id, body)
  values (target_id, uid, cleaned_body)
  on conflict (profile_user_id, author_user_id) do update
  set body = excluded.body, updated_at = clock_timestamp()
  returning * into saved;

  return private.profile_reference_json(saved);
end;
$$;

create or replace function public.delete_profile_reference(reference_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  removed public.profile_references;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;
  delete from public.profile_references
  where id = reference_id and (author_user_id = uid or profile_user_id = uid)
  returning * into removed;
  if not found then raise exception 'PROFILE_REFERENCE_NOT_FOUND' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', removed.id);
end;
$$;

revoke all on function public.get_public_profile(uuid) from public, anon, authenticated;
revoke all on function public.add_profile_photo(text, text) from public, anon, authenticated;
revoke all on function public.delete_profile_photo(uuid) from public, anon, authenticated;
revoke all on function public.save_profile_reference(uuid, text) from public, anon, authenticated;
revoke all on function public.delete_profile_reference(uuid) from public, anon, authenticated;

grant execute on function public.get_public_profile(uuid) to authenticated;
grant execute on function public.add_profile_photo(text, text) to authenticated;
grant execute on function public.delete_profile_photo(uuid) to authenticated;
grant execute on function public.save_profile_reference(uuid, text) to authenticated;
grant execute on function public.delete_profile_reference(uuid) to authenticated;

select pg_notify('pgrst', 'reload schema');

commit;

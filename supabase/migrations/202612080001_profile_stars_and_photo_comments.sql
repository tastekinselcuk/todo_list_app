-- Add profile stars and profile photo comments with full privacy and MFA enforcement.

begin;

create table if not exists public.profile_stars (
  profile_user_id uuid not null references public.profiles(id) on delete cascade,
  starrer_user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (profile_user_id, starrer_user_id),
  constraint profile_stars_no_self check (profile_user_id <> starrer_user_id)
);

create index if not exists profile_stars_profile_idx
  on public.profile_stars (profile_user_id, created_at desc);

create table if not exists public.profile_photo_comments (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.profile_photos(id) on delete cascade,
  author_user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default clock_timestamp()
);

create index if not exists profile_photo_comments_photo_idx
  on public.profile_photo_comments (photo_id, created_at asc, id);

alter table public.profile_stars enable row level security;
alter table public.profile_photo_comments enable row level security;

drop policy if exists require_verified_mfa on public.profile_stars;
create policy require_verified_mfa on public.profile_stars
  as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists require_verified_mfa on public.profile_photo_comments;
create policy require_verified_mfa on public.profile_photo_comments
  as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

revoke all on table public.profile_stars, public.profile_photo_comments from public, anon, authenticated;
grant all on table public.profile_stars, public.profile_photo_comments to service_role;

create or replace function private.profile_photo_comment_json(c public.profile_photo_comments)
returns jsonb
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select jsonb_build_object(
    'id', c.id,
    'photo_id', c.photo_id,
    'author_id', c.author_user_id,
    'body', c.body,
    'created_at', c.created_at,
    'author', jsonb_build_object(
      'username', p.username,
      'display_name', coalesce(nullif(btrim(p.display_name), ''), p.username, 'Kullanıcı'),
      'avatar_tone', p.avatar_tone,
      'avatar_url', coalesce(p.avatar_url, '')
    )
  )
  from public.profiles p
  where p.id = c.author_user_id;
$$;

revoke all on function private.profile_photo_comment_json(public.profile_photo_comments) from public, anon, authenticated;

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
    'cover_url', coalesce(profile_row.cover_url, ''),
    'cover_focal_x', coalesce(profile_row.cover_focal_x, 50),
    'cover_focal_y', coalesce(profile_row.cover_focal_y, 50),
    'bio', profile_row.bio,
    'is_owner', uid = target_id,
    'star_count', (
      select count(*)::integer
      from public.profile_stars s
      where s.profile_user_id = target_id
        and not private.profile_users_blocked(target_id, s.starrer_user_id)
    ),
    'is_starred', exists(
      select 1
      from public.profile_stars s
      where s.profile_user_id = target_id
        and s.starrer_user_id = uid
    ),
    'photos', coalesce((
      select jsonb_agg(private.profile_photo_json(ph) order by ph.position, ph.created_at, ph.id)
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

create or replace function public.toggle_profile_star(target_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  social_row public.user_social_settings;
  currently_starred boolean;
begin
  if uid is null or target_id is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;
  if uid = target_id then
    raise exception 'SELF_STAR_NOT_ALLOWED' using errcode = '22023';
  end if;
  if private.profile_users_blocked(uid, target_id) then
    raise exception 'PROFILE_NOT_AVAILABLE' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = target_id) then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into social_row from public.user_social_settings where user_id = target_id;
  if coalesce(social_row.discoverability, 'everyone') = 'nobody' then
    raise exception 'PROFILE_NOT_AVAILABLE' using errcode = '42501';
  end if;

  delete from public.profile_stars
  where profile_user_id = target_id and starrer_user_id = uid;
  if found then
    currently_starred := false;
  else
    insert into public.profile_stars (profile_user_id, starrer_user_id)
    values (target_id, uid)
    on conflict do nothing;
    currently_starred := true;
  end if;

  return jsonb_build_object(
    'is_starred', currently_starred,
    'star_count', (
      select count(*)::integer
      from public.profile_stars s
      where s.profile_user_id = target_id
        and not private.profile_users_blocked(target_id, s.starrer_user_id)
    )
  );
end;
$$;

create or replace function public.list_profile_photo_comments(p_photo_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  photo_row public.profile_photos;
  social_row public.user_social_settings;
begin
  if uid is null or p_photo_id is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;

  select * into photo_row from public.profile_photos where id = p_photo_id;
  if not found then
    raise exception 'PROFILE_PHOTO_NOT_FOUND' using errcode = 'P0002';
  end if;

  if uid <> photo_row.user_id then
    if private.profile_users_blocked(uid, photo_row.user_id) then
      raise exception 'PROFILE_NOT_AVAILABLE' using errcode = '42501';
    end if;
    select * into social_row from public.user_social_settings where user_id = photo_row.user_id;
    if coalesce(social_row.discoverability, 'everyone') = 'nobody' then
      raise exception 'PROFILE_NOT_AVAILABLE' using errcode = '42501';
    end if;
  end if;

  return coalesce((
    select jsonb_agg(private.profile_photo_comment_json(c) order by c.created_at asc, c.id)
    from public.profile_photo_comments c
    where c.photo_id = p_photo_id
      and not private.profile_users_blocked(photo_row.user_id, c.author_user_id)
      and not private.profile_users_blocked(uid, c.author_user_id)
  ), '[]'::jsonb);
end;
$$;

create or replace function public.add_profile_photo_comment(p_photo_id uuid, p_body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  cleaned_body text := btrim(coalesce(p_body, ''));
  photo_row public.profile_photos;
  social_row public.user_social_settings;
  saved public.profile_photo_comments;
begin
  if uid is null or p_photo_id is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;
  if length(cleaned_body) < 1 or length(cleaned_body) > 500 then
    raise exception 'INVALID_PHOTO_COMMENT' using errcode = '22023';
  end if;

  select * into photo_row from public.profile_photos where id = p_photo_id;
  if not found then
    raise exception 'PROFILE_PHOTO_NOT_FOUND' using errcode = 'P0002';
  end if;

  if uid <> photo_row.user_id then
    if private.profile_users_blocked(uid, photo_row.user_id) then
      raise exception 'PROFILE_NOT_AVAILABLE' using errcode = '42501';
    end if;
    select * into social_row from public.user_social_settings where user_id = photo_row.user_id;
    if coalesce(social_row.discoverability, 'everyone') = 'nobody' then
      raise exception 'PROFILE_NOT_AVAILABLE' using errcode = '42501';
    end if;
  end if;

  insert into public.profile_photo_comments (photo_id, author_user_id, body)
  values (p_photo_id, uid, cleaned_body)
  returning * into saved;

  return private.profile_photo_comment_json(saved);
end;
$$;

create or replace function public.delete_profile_photo_comment(p_comment_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  removed public.profile_photo_comments;
begin
  if uid is null or p_comment_id is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;

  delete from public.profile_photo_comments c
  where c.id = p_comment_id
    and (
      c.author_user_id = uid
      or exists (
        select 1
        from public.profile_photos ph
        where ph.id = c.photo_id
          and ph.user_id = uid
      )
    )
  returning * into removed;

  if not found then
    raise exception 'PHOTO_COMMENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  return jsonb_build_object('id', removed.id);
end;
$$;

revoke all on function public.get_public_profile(uuid) from public, anon, authenticated;
revoke all on function public.toggle_profile_star(uuid) from public, anon, authenticated;
revoke all on function public.list_profile_photo_comments(uuid) from public, anon, authenticated;
revoke all on function public.add_profile_photo_comment(uuid, text) from public, anon, authenticated;
revoke all on function public.delete_profile_photo_comment(uuid) from public, anon, authenticated;

grant execute on function public.get_public_profile(uuid) to authenticated;
grant execute on function public.toggle_profile_star(uuid) to authenticated;
grant execute on function public.list_profile_photo_comments(uuid) to authenticated;
grant execute on function public.add_profile_photo_comment(uuid, text) to authenticated;
grant execute on function public.delete_profile_photo_comment(uuid) to authenticated;

select pg_notify('pgrst', 'reload schema');

commit;

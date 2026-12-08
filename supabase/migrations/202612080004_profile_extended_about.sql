-- Add extended multi-paragraph "about" field to public profiles.

begin;

alter table public.profiles
  add column if not exists about text not null default '';

alter table public.profiles
  drop constraint if exists profiles_about_length_check;

alter table public.profiles
  add constraint profiles_about_length_check check (length(about) <= 1200);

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
    'about', coalesce(p.about, ''),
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
    'about', coalesce(profile_row.about, ''),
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
revoke all on function public.get_public_profile(uuid) from public, anon, authenticated;
grant execute on function public.get_public_profile(uuid) to authenticated;

drop function if exists public.update_my_profile(text, text, text, text, text, integer, integer);

create or replace function public.update_my_profile(
  p_display_name text,
  p_avatar_tone text,
  p_bio text default null,
  p_avatar_url text default null,
  p_cover_url text default null,
  p_cover_focal_x integer default null,
  p_cover_focal_y integer default null,
  p_about text default null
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
  cleaned_cover_url text;
  cleaned_about text;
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

  if p_cover_url is not null then
    cleaned_cover_url := btrim(p_cover_url);
    if not private.is_valid_profile_avatar_url(cleaned_cover_url) then
      raise exception 'INVALID_AVATAR_URL' using errcode = '22023';
    end if;
  end if;

  if p_cover_focal_x is not null and p_cover_focal_x not between 0 and 100 then
    raise exception 'INVALID_PROFILE_PHOTO_FOCAL_POINT' using errcode = '22023';
  end if;

  if p_cover_focal_y is not null and p_cover_focal_y not between 0 and 100 then
    raise exception 'INVALID_PROFILE_PHOTO_FOCAL_POINT' using errcode = '22023';
  end if;

  if p_about is not null then
    cleaned_about := btrim(p_about);
    if length(cleaned_about) > 1200 then
      raise exception 'INVALID_ABOUT' using errcode = '22023';
    end if;
  end if;

  update public.profiles
  set
    display_name = cleaned_name,
    avatar_tone = cleaned_tone,
    avatar_url = coalesce(cleaned_avatar_url, avatar_url),
    cover_url = coalesce(cleaned_cover_url, cover_url),
    cover_focal_x = coalesce(p_cover_focal_x::smallint, cover_focal_x),
    cover_focal_y = coalesce(p_cover_focal_y::smallint, cover_focal_y),
    bio = coalesce(cleaned_bio, bio),
    about = coalesce(cleaned_about, about),
    updated_at = clock_timestamp()
  where id = uid;

  return private.build_my_profile_json(uid);
end;
$$;

revoke all on function public.update_my_profile(text, text, text, text, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.update_my_profile(text, text, text, text, text, integer, integer, text) to authenticated;

select pg_notify('pgrst', 'reload schema');

commit;

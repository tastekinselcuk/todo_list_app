-- Preserve the original gallery asset and store only its non-destructive card crop focus.

begin;

alter table public.profile_photos
  add column if not exists focal_x smallint not null default 50,
  add column if not exists focal_y smallint not null default 50;

alter table public.profile_photos
  drop constraint if exists profile_photos_focal_x_check,
  drop constraint if exists profile_photos_focal_y_check;

alter table public.profile_photos
  add constraint profile_photos_focal_x_check check (focal_x between 0 and 100),
  add constraint profile_photos_focal_y_check check (focal_y between 0 and 100);

create or replace function private.profile_photo_json(photo_row public.profile_photos)
returns jsonb
language sql
immutable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', photo_row.id,
    'url', photo_row.photo_url,
    'caption', photo_row.caption,
    'position', photo_row.position,
    'focal_x', photo_row.focal_x,
    'focal_y', photo_row.focal_y,
    'created_at', photo_row.created_at
  );
$$;

revoke all on function private.profile_photo_json(public.profile_photos) from public, anon, authenticated;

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

create or replace function public.update_profile_photo_focal_point(
  photo_id uuid,
  p_focal_x integer,
  p_focal_y integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  updated public.profile_photos;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;
  if p_focal_x is null or p_focal_y is null
     or p_focal_x not between 0 and 100
     or p_focal_y not between 0 and 100 then
    raise exception 'INVALID_PROFILE_PHOTO_FOCAL_POINT' using errcode = '22023';
  end if;

  update public.profile_photos
  set focal_x = p_focal_x::smallint,
      focal_y = p_focal_y::smallint,
      updated_at = clock_timestamp()
  where id = photo_id and user_id = uid
  returning * into updated;

  if not found then
    raise exception 'PROFILE_PHOTO_NOT_FOUND' using errcode = 'P0002';
  end if;
  return private.profile_photo_json(updated);
end;
$$;

revoke all on function public.update_profile_photo_focal_point(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.update_profile_photo_focal_point(uuid, integer, integer) to authenticated;

select pg_notify('pgrst', 'reload schema');

commit;

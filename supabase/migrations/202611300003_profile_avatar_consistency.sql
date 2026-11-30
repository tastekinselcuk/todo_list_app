-- Keep the public profile avatar used by chat/community surfaces in sync with
-- the avatar stored in Supabase Auth metadata.

begin;

alter table public.profiles
  add column if not exists avatar_url text not null default '';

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

alter table public.profiles drop constraint if exists profiles_avatar_url_check;
alter table public.profiles add constraint profiles_avatar_url_check
  check (private.is_valid_profile_avatar_url(avatar_url));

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

create or replace function private.sync_profile_avatar_from_auth()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  next_avatar_url text := coalesce(
    nullif(btrim(new.raw_user_meta_data->>'avatar_url'), ''),
    nullif(btrim(new.raw_user_meta_data->>'picture'), ''),
    ''
  );
begin
  if not private.is_valid_profile_avatar_url(next_avatar_url) then
    return new;
  end if;

  update public.profiles
  set
    avatar_url = next_avatar_url,
    updated_at = clock_timestamp()
  where id = new.id
    and avatar_url is distinct from next_avatar_url;

  return new;
end;
$$;

revoke all on function private.sync_profile_avatar_from_auth() from public, anon, authenticated;

drop trigger if exists sync_profile_avatar_from_auth on auth.users;
create trigger sync_profile_avatar_from_auth
after update of raw_user_meta_data on auth.users
for each row
execute function private.sync_profile_avatar_from_auth();

update public.profiles p
set
  avatar_url = candidate.avatar_url,
  updated_at = clock_timestamp()
from (
  select
    u.id,
    coalesce(
      nullif(btrim(u.raw_user_meta_data->>'avatar_url'), ''),
      nullif(btrim(u.raw_user_meta_data->>'picture'), ''),
      ''
    ) as avatar_url
  from auth.users u
) candidate
where p.id = candidate.id
  and p.avatar_url = ''
  and private.is_valid_profile_avatar_url(candidate.avatar_url)
  and candidate.avatar_url <> '';

select pg_notify('pgrst', 'reload schema');

commit;

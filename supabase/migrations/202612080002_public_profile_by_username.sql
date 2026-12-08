-- Add RPC lookup for public profiles by @username and reserve route keywords.

begin;

insert into private.reserved_usernames (username, reason) values
  ('myprofile', 'system'),
  ('lists', 'system'),
  ('chat', 'system'),
  ('community', 'system'),
  ('analytics', 'system'),
  ('finance', 'system'),
  ('learning', 'system'),
  ('flashcards', 'system'),
  ('workout', 'system'),
  ('routines', 'system'),
  ('tasks', 'system'),
  ('calendar', 'system'),
  ('notes', 'system'),
  ('plans', 'system'),
  ('vault', 'system'),
  ('code', 'system'),
  ('search', 'system'),
  ('trash', 'system'),
  ('u', 'system')
on conflict (username) do nothing;

create or replace function public.get_public_profile_by_username(p_username text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  normalized text := private.normalize_username(p_username);
  target_id uuid;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;

  if normalized = '' or not private.is_valid_username(normalized) then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0002';
  end if;

  select id into target_id from public.profiles where username = normalized;
  if target_id is null then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0002';
  end if;

  return public.get_public_profile(target_id);
end;
$$;

revoke all on function public.get_public_profile_by_username(text) from public, anon, authenticated;
grant execute on function public.get_public_profile_by_username(text) to authenticated;

select pg_notify('pgrst', 'reload schema');

commit;

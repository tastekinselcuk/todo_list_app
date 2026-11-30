-- Profile photos belong to public.profiles. Base64 copies in Auth metadata are
-- embedded into access tokens and can exceed Edge Function header limits.

begin;

drop trigger if exists sync_profile_avatar_from_auth on auth.users;
drop function if exists private.sync_profile_avatar_from_auth();

update auth.users
set
  raw_user_meta_data = raw_user_meta_data - 'avatar_url',
  updated_at = clock_timestamp()
where coalesce(raw_user_meta_data->>'avatar_url', '') ~* '^data:image/';

commit;

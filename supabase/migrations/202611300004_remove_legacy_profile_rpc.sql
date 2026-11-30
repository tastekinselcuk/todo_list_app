-- Remove the legacy overload so PostgREST can resolve profile updates that
-- include an avatar URL without returning PGRST203.

begin;

drop function if exists public.update_my_profile(text, text, text);

select pg_notify('pgrst', 'reload schema');

commit;

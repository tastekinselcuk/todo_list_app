-- Optional stage AFTER the community-free frontend is deployed and stale clients
-- have refreshed. Existing legacy records and historical migration history stay
-- intact. Ordinary private group creation, invitations, join/approval, leave,
-- delete, renaming, roster, membership timeline, and direct/group chat share the
-- older teams and membership substrate and MUST remain available.
-- Standalone voice rooms and the independent focus timer also remain unchanged.
-- These eight entry points had no active source or shared SQL callers after
-- the community module removal; preserve definitions for maintenance/archival
-- and disable application-role execution rather than dropping data or CASCADE.
begin;
revoke execute on function public.create_community_group(text, text, text, text, text, text, text[], integer, integer, text, text) from public, anon, authenticated;
revoke execute on function public.discover_public_groups(text, text, text, integer) from public, anon, authenticated;
revoke execute on function public.set_live_focus_status(boolean, text, integer) from public, anon, authenticated;
revoke execute on function public.record_community_focus_session(integer, text, text) from public, anon, authenticated;
revoke execute on function public.share_resource_to_group(uuid, text, text, text, uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.remove_group_shared_resource(uuid) from public, anon, authenticated;
revoke execute on function public.open_or_create_group_focus_room(uuid) from public, anon, authenticated;
revoke execute on function public.get_community_group_detail(uuid, text) from public, anon, authenticated;
commit;

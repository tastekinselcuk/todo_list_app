begin;

create or replace function public.consume_voice_room_budget(uid uuid, creating boolean)
returns boolean
language plpgsql security definer
set search_path = pg_catalog
as $$
begin
  if uid is null or creating is null then
    return false;
  end if;
  if not private.take_api_budget(uid, 'voice-room-demo', 60, 60) then
    return false;
  end if;
  if not creating then
    return true;
  end if;
  return private.take_api_budget(uid, 'voice-room-create', 60, 5)
    and private.take_api_budget(uid, 'voice-room-create', 3600, 20);
end;
$$;

revoke all on function public.consume_voice_room_budget(uuid, boolean) from public, anon, authenticated;
grant execute on function public.consume_voice_room_budget(uuid, boolean) to service_role;

delete from private.api_budgets
where bucket in ('voice-room-demo', 'voice-room-create');

commit;

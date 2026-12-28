-- Project existing authoritative membership events into the chat timeline.
-- No chat_messages inserts, notifications, counts, or fabricated historical rows.
begin;

create or replace function public.list_chat_timeline(
  p_conversation_id uuid,
  p_limit integer default 80,
  p_search text default ''
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  lim integer := least(greatest(coalesce(p_limit, 80), 1), 200);
  normal_messages jsonb;
  team uuid;
  user_cleared_at timestamptz;
  oldest_message_at timestamptz;
begin
  -- Reuse the normal read contract (authentication, MFA, current membership,
  -- search and per-user clear) before projecting any non-message event.
  normal_messages := public.list_chat_messages(p_conversation_id, lim, p_search);

  if btrim(coalesce(p_search, '')) <> '' then
    return normal_messages;
  end if;

  select c.team_id into team from public.chat_conversations c
    where c.id = p_conversation_id and c.kind = 'team';
  if team is null then return normal_messages; end if;

  select ps.cleared_at into user_cleared_at
    from public.chat_participant_states ps
    where ps.conversation_id = p_conversation_id and ps.user_id = uid;

  -- Do not evict real messages to make space for informational events.
  -- When the message page is full, show events only inside that time window.
  if jsonb_array_length(normal_messages) = lim then
    select min((item->>'created_at')::timestamptz) into oldest_message_at
      from jsonb_array_elements(normal_messages) as item;
  end if;

  return coalesce((
    select jsonb_agg(row_data order by created_at asc, event_order asc, id asc)
    from (
      select m.row_data, (m.row_data->>'created_at')::timestamptz as created_at,
        1 as event_order, (m.row_data->>'id')::uuid as id
        from jsonb_array_elements(normal_messages) as m(row_data)
      union all
      select jsonb_build_object(
        'id', ev.id,
        'conversation_id', p_conversation_id,
        'system_event', 'member_joined',
        'sender_display_name', coalesce(p.display_name, ''),
        'sender_username', p.username,
        'created_at', ev.created_at
      ), ev.created_at, 0, ev.id
      from (
        select e.id, e.actor_id, e.created_at
        from public.team_activity_events e
        where e.team_id = team and e.event_type = 'member_joined'
          and (user_cleared_at is null or e.created_at > user_cleared_at)
          and (oldest_message_at is null or e.created_at >= oldest_message_at)
          -- Keep the same block privacy boundary as group focus and receipts.
          and not exists (
            select 1 from public.user_blocks b
            where (b.blocker_id = uid and b.blocked_id = e.actor_id)
              or (b.blocker_id = e.actor_id and b.blocked_id = uid)
          )
        order by e.created_at desc, e.id desc
        limit lim
      ) ev
      left join public.profiles p on p.id = ev.actor_id
    ) timeline
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.list_chat_timeline(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.list_chat_timeline(uuid, integer, text) to authenticated;

commit;

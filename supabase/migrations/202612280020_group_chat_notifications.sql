-- Add ordinary group notices without changing direct or mention notification semantics.
-- Only references are persisted; existing privacy projections re-check access on each read.
begin;
create or replace function private.notify_group_chat_message()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.deleted_at is not null then return null; end if;
  insert into public.notifications(user_id,kind,actor_id,entity_type,entity_id,payload)
  select tm.user_id,'chat_message',new.sender_id,'chat_conversation',c.id,
    jsonb_build_object('conversation_id',c.id,'message_id',new.id)
  from public.chat_conversations c
  join public.teams t on t.id=c.team_id and t.archived_at is null
  join public.team_members tm on tm.team_id=t.id
  left join public.chat_participant_states ps on ps.conversation_id=c.id and ps.user_id=tm.user_id
  where c.id=new.conversation_id and c.kind='team'
    and tm.user_id<>new.sender_id
    and not coalesce(ps.muted,false)
    -- The existing send RPC creates a single notice for each mentioned member.
    and not (tm.user_id=any(coalesce(new.mentions,'{}'::uuid[])))
    and private.chat_notice_visible(jsonb_build_object('conversation_id',c.id,'message_id',new.id),tm.user_id)
    and not exists (
      select 1 from public.notifications n
      where n.user_id=tm.user_id and n.kind in ('chat_message','chat_mention')
        and n.entity_id=c.id and n.payload->>'message_id'=new.id::text
    );
  return null;
end;
$$;
revoke all on function private.notify_group_chat_message() from public,anon,authenticated;
drop trigger if exists group_chat_notices_after_insert on public.chat_messages;
create trigger group_chat_notices_after_insert after insert on public.chat_messages
  for each row execute function private.notify_group_chat_message();
commit;

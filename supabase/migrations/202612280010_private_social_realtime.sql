-- Server-only, recipient-scoped Realtime invalidations. No conversation or message
-- identifiers, profile information, or content in the payload.
begin;

create or replace function private.signal_user_inbox(p_uid uuid, p_scope text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_uid is null or p_scope not in ('chat','social','focus') then return; end if;
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    -- Optional transport: the authoritative transaction and RPC reads must still work.
    begin
      perform realtime.send('{}'::jsonb, 'changed', p_scope || '-user-v2:' || p_uid::text, true);
    exception when others then
      -- Preserve the data transaction on transport outages. No public fallback.
      null;
    end;
  end if;
end;
$$;
revoke all on function private.signal_user_inbox(uuid,text) from public, anon, authenticated;

do $$ begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists private_social_inbox_read on realtime.messages';
    execute 'create policy private_social_inbox_read on realtime.messages for select to authenticated using
      (extension = ''broadcast'' and (select public.session_mfa_satisfied()) and
       realtime.topic() in (''chat-user-v2:''||(select auth.uid())::text,
                           ''social-user-v2:''||(select auth.uid())::text,
                           ''focus-user-v2:''||(select auth.uid())::text))';
    execute 'drop policy if exists private_social_inbox_restrict_read on realtime.messages';
    execute 'create policy private_social_inbox_restrict_read on realtime.messages as restrictive for select to authenticated using
      (not (realtime.topic() like ''chat-user-v2:%'' or realtime.topic() like ''social-user-v2:%'' or realtime.topic() like ''focus-user-v2:%'')
       or (extension = ''broadcast'' and (select public.session_mfa_satisfied()) and
          realtime.topic() in (''chat-user-v2:''||(select auth.uid())::text,''social-user-v2:''||(select auth.uid())::text,''focus-user-v2:''||(select auth.uid())::text)))';
    execute 'drop policy if exists private_social_inbox_anon_read on realtime.messages';
    execute 'create policy private_social_inbox_anon_read on realtime.messages as restrictive for select to anon using
      (not (realtime.topic() like ''chat-user-v2:%'' or realtime.topic() like ''social-user-v2:%'' or realtime.topic() like ''focus-user-v2:%''))';
    -- Even if a generic permissive publish policy exists, these namespaces are server-only.
    execute 'drop policy if exists private_social_inbox_no_client_publish on realtime.messages';
    execute 'create policy private_social_inbox_no_client_publish on realtime.messages as restrictive for insert to authenticated, anon with check
      (not (realtime.topic() like ''chat-user-v2:%'' or realtime.topic() like ''social-user-v2:%'' or realtime.topic() like ''focus-user-v2:%''))';
  end if;
end $$;

create or replace function private.signal_chat_conversation(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare recipient uuid;
begin
  for recipient in
    select distinct r.uid from (
      select c.dm_user_a uid from public.chat_conversations c where c.id=p_id and c.kind='dm'
      union all select c.dm_user_b from public.chat_conversations c where c.id=p_id and c.kind='dm'
      union all select tm.user_id from public.chat_conversations c
        join public.teams t on t.id=c.team_id and t.archived_at is null
        join public.team_members tm on tm.team_id=t.id where c.id=p_id and c.kind='team'
    ) r where r.uid is not null
  loop
    perform private.signal_user_inbox(recipient,'chat');
    -- Chat preview changes also invalidate the recipient's notification view.
    perform private.signal_user_inbox(recipient,'social');
  end loop;
end;
$$;
revoke all on function private.signal_chat_conversation(uuid) from public, anon, authenticated;

create or replace function private.signal_chat_row()
returns trigger language plpgsql security definer set search_path = '' as $$
declare cid uuid; mid uuid;
begin
  if tg_table_name='chat_conversations' then
    if tg_op='DELETE' then
      perform private.signal_user_inbox(old.dm_user_a,'chat');
      perform private.signal_user_inbox(old.dm_user_b,'chat');
      perform private.signal_user_inbox(old.dm_user_a,'social');
      perform private.signal_user_inbox(old.dm_user_b,'social');
      return null;
    end if;
    cid:=new.id;
  elsif tg_table_name='chat_message_reactions' then
    mid:=case when tg_op='DELETE' then old.message_id else new.message_id end;
    select conversation_id into cid from public.chat_messages where id=mid;
  elsif tg_table_name='chat_participant_states' then
    if tg_op='UPDATE' and old.last_read_at is not distinct from new.last_read_at
      and old.last_read_message_count=new.last_read_message_count
      and old.cleared_at is not distinct from new.cleared_at
      and old.deleted_at is not distinct from new.deleted_at then
      perform private.signal_user_inbox(new.user_id,'chat');
      return null;
    end if;
    cid:=case when tg_op='DELETE' then old.conversation_id else new.conversation_id end;
  else
    cid:=case when tg_op='DELETE' then old.conversation_id else new.conversation_id end;
  end if;
  if cid is not null then perform private.signal_chat_conversation(cid); end if;
  return null;
end;
$$;
revoke all on function private.signal_chat_row() from public, anon, authenticated;
drop trigger if exists chat_privacy_signal on public.chat_conversations;
create trigger chat_privacy_signal after insert or update or delete on public.chat_conversations
  for each row execute function private.signal_chat_row();
drop trigger if exists chat_privacy_signal on public.chat_messages;
create trigger chat_privacy_signal after insert or update or delete on public.chat_messages
  for each row execute function private.signal_chat_row();
drop trigger if exists chat_privacy_signal on public.chat_message_reactions;
create trigger chat_privacy_signal after insert or update or delete on public.chat_message_reactions
  for each row execute function private.signal_chat_row();
drop trigger if exists chat_privacy_signal on public.chat_participant_states;
create trigger chat_privacy_signal after insert or update or delete on public.chat_participant_states
  for each row execute function private.signal_chat_row();

create or replace function private.signal_social_row()
returns trigger language plpgsql security definer set search_path = '' as $$
declare a uuid; b uuid;
begin
  if tg_table_name='notifications' then
    a:=case when tg_op='DELETE' then old.user_id else new.user_id end;
  elsif tg_table_name='social_invitations' then
    a:=case when tg_op='DELETE' then old.sender_id else new.sender_id end;
    b:=case when tg_op='DELETE' then old.recipient_id else new.recipient_id end;
  elsif tg_table_name='user_connections' then
    a:=case when tg_op='DELETE' then old.user_a else new.user_a end;
    b:=case when tg_op='DELETE' then old.user_b else new.user_b end;
  elsif tg_table_name='user_blocks' then
    a:=case when tg_op='DELETE' then old.blocker_id else new.blocker_id end;
    b:=case when tg_op='DELETE' then old.blocked_id else new.blocked_id end;
  end if;
  perform private.signal_user_inbox(a,'social');
  perform private.signal_user_inbox(b,'social');
  if tg_table_name='user_blocks' then
    perform private.signal_user_inbox(a,'chat');
    perform private.signal_user_inbox(b,'chat');
    perform private.signal_user_inbox(a,'focus');
    perform private.signal_user_inbox(b,'focus');
  end if;
  return null;
end;
$$;
revoke all on function private.signal_social_row() from public, anon, authenticated;
drop trigger if exists social_privacy_signal on public.notifications;
create trigger social_privacy_signal after insert or update or delete on public.notifications
  for each row execute function private.signal_social_row();
drop trigger if exists social_privacy_signal on public.social_invitations;
create trigger social_privacy_signal after insert or update or delete on public.social_invitations
  for each row execute function private.signal_social_row();
drop trigger if exists social_privacy_signal on public.user_connections;
create trigger social_privacy_signal after insert or update or delete on public.user_connections
  for each row execute function private.signal_social_row();
drop trigger if exists social_privacy_signal on public.user_blocks;
create trigger social_privacy_signal after insert or update or delete on public.user_blocks
  for each row execute function private.signal_social_row();

create or replace function private.signal_chat_membership_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare tid uuid; cid uuid; recipient uuid;
begin
  if tg_table_name='team_members' then
    tid:=case when tg_op='DELETE' then old.team_id else new.team_id end;
    recipient:=case when tg_op='DELETE' then old.user_id else new.user_id end;
    -- Former member's own channel gets a revocation signal even though they are
    -- no longer among the eligible recipients of conversation changes.
    perform private.signal_user_inbox(recipient,'chat');
    perform private.signal_user_inbox(recipient,'social');
    perform private.signal_user_inbox(recipient,'focus');
  else
    tid:=case when tg_op='DELETE' then old.id else new.id end;
    for recipient in select user_id from public.team_members where team_id=tid loop
      perform private.signal_user_inbox(recipient,'chat');
      perform private.signal_user_inbox(recipient,'social');
    end loop;
  end if;
  select id into cid from public.chat_conversations where team_id=tid;
  if cid is not null then perform private.signal_chat_conversation(cid); end if;
  return null;
end;
$$;
revoke all on function private.signal_chat_membership_change() from public, anon, authenticated;
drop trigger if exists chat_privacy_membership_signal on public.team_members;
create trigger chat_privacy_membership_signal after insert or update or delete on public.team_members
  for each row execute function private.signal_chat_membership_change();
drop trigger if exists chat_privacy_team_signal on public.teams;
create trigger chat_privacy_team_signal after update of archived_at on public.teams
  for each row when (old.archived_at is distinct from new.archived_at)
  execute function private.signal_chat_membership_change();

create or replace function private.signal_focus_room_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare rid uuid; recipient uuid;
begin
  if tg_table_name='focus_room_members' then
    rid:=case when tg_op='DELETE' then old.room_id else new.room_id end;
    recipient:=case when tg_op='DELETE' then old.user_id else new.user_id end;
    perform private.signal_user_inbox(recipient,'focus');
  else
    rid:=case when tg_op='DELETE' then old.id else new.id end;
  end if;
  for recipient in select user_id from public.focus_room_members where room_id=rid and left_at is null loop
    perform private.signal_user_inbox(recipient,'focus');
  end loop;
  return null;
end;
$$;
revoke all on function private.signal_focus_room_change() from public, anon, authenticated;
drop trigger if exists focus_privacy_signal on public.focus_rooms;
create trigger focus_privacy_signal after insert or update or delete on public.focus_rooms
  for each row execute function private.signal_focus_room_change();
drop trigger if exists focus_privacy_signal on public.focus_room_members;
create trigger focus_privacy_signal after insert or update or delete on public.focus_room_members
  for each row execute function private.signal_focus_room_change();

commit;

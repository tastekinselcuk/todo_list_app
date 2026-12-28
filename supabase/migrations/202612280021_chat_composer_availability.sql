-- Preserve the authorized conversation summary and expose only neutral messaging availability.
begin;
create or replace function private.chat_conversation_summary_json(p_conversation_id uuid, p_uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select jsonb_build_object(
    'id', c.id,
    'kind', c.kind,
    'team_id', c.team_id,
    'title', case
      when c.kind = 'team' then t.name
      else coalesce(nullif(btrim(pp.display_name), ''), case when pp.username is not null then '@' || pp.username else 'Member' end)
    end,
    'topic', coalesce(c.topic, ''),
    'avatar_tone', case when c.kind = 'team' then coalesce(t.avatar_tone, 'indigo') else coalesce(pp.avatar_tone, 'slate') end,
    'avatar_url', case when c.kind = 'team' then coalesce(t.avatar_url, '') else coalesce(pp.avatar_url, '') end,
    'peer_user_id', case when c.kind = 'dm' then (case when c.dm_user_a = p_uid then c.dm_user_b else c.dm_user_a end) else null end,
    'peer_username', case when c.kind = 'dm' then pp.username else null end,
    'peer_display_name', case when c.kind = 'dm' then coalesce(pp.display_name, '') else '' end,
    'team_category', case when c.kind = 'team' then t.category else null end,
    'team_group_code', case when c.kind = 'team' then t.group_code else null end,
    'member_count', case when c.kind = 'team' then coalesce(t.member_count, 0) else 2 end,
    'live_focus_count', case when c.kind = 'team' then (
      select count(*)::integer
      from public.team_members tm
      join public.user_live_focus ulf on ulf.user_id = tm.user_id
      left join public.user_social_settings uss on uss.user_id = tm.user_id
      where tm.team_id = t.id
        and ulf.is_focusing
        and (ulf.ends_at is null or ulf.ends_at > clock_timestamp())
        and coalesce(uss.show_focus_status, true)
    ) else 0 end,
    'is_peer_focusing', case when c.kind = 'dm' then (
      coalesce(puss.show_focus_status, true)
      and not private.chat_dm_blocked(c.id)
      and coalesce(pulf.is_focusing, false)
      and (pulf.ends_at is null or pulf.ends_at > clock_timestamp())
    ) else false end,
    'peer_focus_label', case when c.kind = 'dm'
      and coalesce(puss.show_focus_status, true)
      and not private.chat_dm_blocked(c.id)
      and coalesce(pulf.is_focusing, false)
      and (pulf.ends_at is null or pulf.ends_at > clock_timestamp())
      then coalesce(pulf.focus_label, '') else '' end,
    'last_message_at', lm.created_at,
    'last_message_preview', coalesce(left(regexp_replace(lm.body,'\s+',' ','g'),160),''),
    'last_sender_id', lm.sender_id,
    'last_sender_name', case when lm.sender_id is null then '' else coalesce(nullif(btrim(lp.display_name),''),case when lp.username is not null then '@'||lp.username else '' end) end,
    'message_count', case when ps.cleared_at is null then c.message_count else (
      select count(*)::integer from public.chat_messages m2 where m2.conversation_id=c.id
        and m2.deleted_at is null and m2.created_at>ps.cleared_at) end,
    'unread_count', case
      when greatest(0, c.message_count - coalesce(ps.last_read_message_count, 0)) > 0 then greatest(0, c.message_count - coalesce(ps.last_read_message_count, 0))
      when coalesce(ps.marked_unread, false) then 1
      else 0
    end,
    'marked_unread', coalesce(ps.marked_unread, false),
    'muted', coalesce(ps.muted, false),
    'pinned', coalesce(ps.pinned, false),
    'favorited', coalesce(ps.favorited, false),
    'archived', (ps.archived_at is not null),
    'archived_at', ps.archived_at,
    'cleared_at', ps.cleared_at,
    'deleted_at', ps.deleted_at,
    'is_peer_blocked', case when c.kind = 'dm' then exists (
      select 1 from public.user_blocks ub
      where ub.blocker_id = p_uid
        and ub.blocked_id = (case when c.dm_user_a = p_uid then c.dm_user_b else c.dm_user_a end)
    ) else false end,
    -- Report only generic messaging availability, never the other person's block direction.
    'can_send_message', case when c.kind = 'dm' then not private.chat_dm_blocked(c.id) else true end,
    'custom_list_ids', coalesce((
      select jsonb_agg(cli.list_id order by cli.created_at asc)
      from public.chat_custom_list_items cli
      where cli.conversation_id = c.id and cli.user_id = p_uid
    ), '[]'::jsonb),
    'created_at', c.created_at
  )
  from public.chat_conversations c
  left join public.teams t on t.id = c.team_id
  left join public.profiles pp on pp.id = case when c.kind = 'dm' then (case when c.dm_user_a = p_uid then c.dm_user_b else c.dm_user_a end) else null end
  left join public.user_social_settings puss on puss.user_id = pp.id
  left join public.user_live_focus pulf on pulf.user_id = pp.id
  left join public.chat_participant_states ps on ps.conversation_id = c.id and ps.user_id = p_uid
  left join lateral (
    select m.created_at,m.sender_id,m.body from public.chat_messages m
    where m.conversation_id=c.id and m.deleted_at is null and (ps.cleared_at is null or m.created_at>ps.cleared_at)
    order by m.created_at desc,m.id desc limit 1
  ) lm on true
  left join public.profiles lp on lp.id = lm.sender_id
  where c.id = p_conversation_id and private.can_access_chat_conversation(c.id,p_uid);
$$;

notify pgrst, 'reload schema';
commit;

-- Server-owned, relationship-scoped online presence with an explicit opt-out.
-- Clients cannot publish identities, read the global roster, or choose expiry.
begin;
alter table public.user_social_settings add column if not exists show_online_status boolean not null default true;

create table if not exists private.online_presence_leases (
  user_id uuid not null references auth.users(id) on delete cascade,
  lease_id uuid not null,
  expires_at timestamptz not null,
  primary key(user_id,lease_id)
);
create index if not exists online_presence_expiry_idx on private.online_presence_leases(expires_at);
revoke all on table private.online_presence_leases from public, anon, authenticated;

create or replace function private.presence_users_blocked(a uuid,b uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.user_blocks x where (x.blocker_id=a and x.blocked_id=b) or (x.blocker_id=b and x.blocked_id=a));
$$;
revoke all on function private.presence_users_blocked(uuid,uuid) from public, anon, authenticated;

create or replace function private.online_status_visible(p_viewer uuid,p_target uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select p_viewer is not null and p_target is not null and (
    p_viewer=p_target or (
      not private.presence_users_blocked(p_viewer,p_target)
      and exists(select 1 from public.user_social_settings s where s.user_id=p_target and s.show_online_status)
      and (
        exists(select 1 from public.user_connections c where c.user_a=least(p_viewer,p_target) and c.user_b=greatest(p_viewer,p_target))
        or exists(select 1 from public.chat_conversations c where c.kind='dm' and c.dm_user_a=least(p_viewer,p_target) and c.dm_user_b=greatest(p_viewer,p_target))
        or exists(select 1 from public.team_members a join public.team_members b on b.team_id=a.team_id
          join public.teams t on t.id=a.team_id where a.user_id=p_viewer and b.user_id=p_target and t.archived_at is null)
        or exists(select 1 from public.focus_room_members a join public.focus_room_members b on b.room_id=a.room_id
          join public.focus_rooms r on r.id=a.room_id where a.user_id=p_viewer and b.user_id=p_target
          and a.left_at is null and b.left_at is null and r.status<>'ended')
      )
    )
  );
$$;
revoke all on function private.online_status_visible(uuid,uuid) from public, anon, authenticated;

create or replace function public.heartbeat_my_online_presence(p_lease_id uuid)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=auth.uid(); now_ts timestamptz:=clock_timestamp();
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  if p_lease_id is null then raise exception 'INVALID_PRESENCE_LEASE' using errcode='22023'; end if;
  if not private.take_api_budget(uid,'online_presence_heartbeat',60,30) then raise exception 'RATE_LIMITED' using errcode='P0001'; end if;
  -- Lock per user and purge expired leases opportunistically under bounded lifetime.
  perform pg_advisory_xact_lock(hashtextextended('online-presence:'||uid::text,0));
  delete from private.online_presence_leases where user_id=uid and expires_at<=now_ts;
  if not exists(select 1 from public.user_social_settings where user_id=uid and show_online_status) then
    delete from private.online_presence_leases where user_id=uid;
    return false;
  end if;
  -- Bound each user's active session entries even if arbitrary lease IDs are submitted.
  if not exists(select 1 from private.online_presence_leases where user_id=uid and lease_id=p_lease_id)
      and (select count(*) from private.online_presence_leases where user_id=uid)>=12 then return false; end if;
  insert into private.online_presence_leases(user_id,lease_id,expires_at) values(uid,p_lease_id,now_ts+interval '90 seconds')
    on conflict(user_id,lease_id) do update set expires_at=excluded.expires_at;
  -- Clear only a bounded batch of expired entries, never active ones.
  delete from private.online_presence_leases l using (
    select user_id,lease_id from private.online_presence_leases where expires_at<=now_ts order by expires_at limit 50
  ) stale where l.user_id=stale.user_id and l.lease_id=stale.lease_id and l.expires_at<=now_ts;
  return true;
end;
$$;
revoke all on function public.heartbeat_my_online_presence(uuid) from public, anon, authenticated;
grant execute on function public.heartbeat_my_online_presence(uuid) to authenticated;

create or replace function public.drop_my_online_presence(p_lease_id uuid)
returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
  if auth.uid() is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  delete from private.online_presence_leases where user_id=auth.uid() and lease_id=p_lease_id;
  return true;
end;
$$;
revoke all on function public.drop_my_online_presence(uuid) from public, anon, authenticated;
grant execute on function public.drop_my_online_presence(uuid) to authenticated;

create or replace function public.visible_online_user_ids(p_user_ids uuid[])
returns uuid[] language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=auth.uid(); result uuid[];
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  if coalesce(cardinality(p_user_ids),0)>100 then raise exception 'INVALID_PRESENCE_TARGETS' using errcode='22023'; end if;
  if not private.take_api_budget(uid,'online_presence_read',60,60) then raise exception 'RATE_LIMITED' using errcode='P0001'; end if;
  select coalesce(array_agg(distinct t.id),'{}'::uuid[]) into result from unnest(coalesce(p_user_ids,'{}'::uuid[])) t(id)
    where private.online_status_visible(uid,t.id)
      and exists(select 1 from private.online_presence_leases l where l.user_id=t.id and l.expires_at>clock_timestamp());
  return result;
end;
$$;
revoke all on function public.visible_online_user_ids(uuid[]) from public, anon, authenticated;
grant execute on function public.visible_online_user_ids(uuid[]) to authenticated;

-- Keep historical and live raw labels private. Authoritative group snapshot
-- and aggregated leaderboard RPCs already enforce the focus-label preference.
drop policy if exists user_focus_logs_select on public.user_focus_logs;
create policy user_focus_logs_select on public.user_focus_logs for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists user_live_focus_select on public.user_live_focus;
create policy user_live_focus_select on public.user_live_focus for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists focus_room_members_select on public.focus_room_members;
create policy focus_room_members_select on public.focus_room_members for select to authenticated using(user_id=(select auth.uid()));
-- Membership-derived room data is exposed only by the authorized snapshot.
drop policy if exists focus_rooms_member_select on public.focus_rooms;
create policy focus_rooms_member_select on public.focus_rooms for select to authenticated using(host_id=(select auth.uid()));

create or replace function private.online_visibility_changed()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not new.show_online_status then delete from private.online_presence_leases where user_id=new.user_id; end if;
  return null;
end;
$$;
revoke all on function private.online_visibility_changed() from public, anon, authenticated;
drop trigger if exists online_privacy_visibility_changed on public.user_social_settings;
create trigger online_privacy_visibility_changed after update of show_online_status on public.user_social_settings
  for each row when(old.show_online_status is distinct from new.show_online_status)
  execute function private.online_visibility_changed();

create or replace function private.build_my_profile_json(uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select jsonb_build_object(
    'id', p.id,
    'username', p.username,
    'username_is_custom', p.username_is_custom,
    'display_name', p.display_name,
    'avatar_tone', p.avatar_tone,
    'avatar_url', p.avatar_url,
    'cover_url', coalesce(p.cover_url, ''),
    'cover_focal_x', coalesce(p.cover_focal_x, 50),
    'cover_focal_y', coalesce(p.cover_focal_y, 50),
    'bio', p.bio,
    'about', coalesce(p.about, ''),
    'username_changed_at', p.username_changed_at,
    'can_change_username_at',
      case
        when not p.username_is_custom or p.username_changed_at is null then null
        else p.username_changed_at + interval '30 days'
      end,
    'discoverability', s.discoverability,
    'allow_invites_from', s.allow_invites_from,
    'show_focus_status', s.show_focus_status,
    'show_online_status', s.show_online_status,
    'updated_at', p.updated_at
  )
  from public.profiles p
  join public.user_social_settings s on s.user_id = p.id
  where p.id = uid;
$$;

create or replace function public.update_social_visibility(p_discoverability text,p_allow_invites_from text,p_show_focus_status boolean,p_show_online_status boolean)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'PROFILE_ACCESS_DENIED' using errcode='42501'; end if;
  if p_show_online_status is null then raise exception 'INVALID_SOCIAL_SETTINGS' using errcode='22023'; end if;
  perform public.update_social_settings(p_discoverability,p_allow_invites_from,p_show_focus_status);
  update public.user_social_settings set show_online_status=p_show_online_status,updated_at=clock_timestamp() where user_id=uid;
  return private.build_my_profile_json(uid);
end;
$$;
revoke all on function public.update_social_visibility(text,text,boolean,boolean) from public, anon, authenticated;
grant execute on function public.update_social_visibility(text,text,boolean,boolean) to authenticated;

create or replace function private.build_focus_room_json(p_room_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', r.id,
    'host_id', r.host_id,
    'title', r.title,
    'visibility', r.visibility,
    'invite_code', r.invite_code,
    'max_participants', r.max_participants,
    'focus_minutes', r.focus_minutes,
    'break_minutes', r.break_minutes,
    'status', r.status,
    'paused_phase', r.paused_phase,
    'phase_started_at', r.phase_started_at,
    'phase_ends_at', r.phase_ends_at,
    'remaining_seconds_on_pause', r.remaining_seconds_on_pause,
    'session_seq', r.session_seq,
    'state_version', r.state_version,
    'server_now', clock_timestamp(),
    'online_user_ids', (select coalesce(jsonb_agg(rm.user_id),'[]'::jsonb) from public.focus_room_members rm where rm.room_id=r.id and rm.left_at is null and private.online_status_visible(auth.uid(),rm.user_id) and exists(select 1 from private.online_presence_leases l where l.user_id=rm.user_id and l.expires_at>clock_timestamp())),
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', m.user_id,
        'role', m.role,
        'username', p.username,
        'display_name', coalesce(p.display_name, ''),
        'avatar_tone', coalesce(p.avatar_tone, 'slate'),
        'focus_label', case when (m.user_id=auth.uid() or coalesce(s.show_focus_status,true)) and not private.presence_users_blocked(auth.uid(),m.user_id) then m.focus_label else '' end,
        'joined_at', m.joined_at
      ) order by (m.role = 'host') desc, m.joined_at asc), '[]'::jsonb)
      from public.focus_room_members m
      left join public.profiles p on p.id = m.user_id
      left join public.user_social_settings s on s.user_id = m.user_id
      where m.room_id = r.id and m.left_at is null
    )
  )
  from public.focus_rooms r
  where r.id = p_room_id;
$$;

create or replace function public.get_community_group_detail(
  p_team_id uuid,
  p_leaderboard_period text default 'week'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  t public.teams%rowtype;
  is_mem boolean;
  my_role text;
  period text := case when p_leaderboard_period in ('day', 'week', 'all') then p_leaderboard_period else 'week' end;
  since_ts timestamptz;
  week_start timestamptz := date_trunc('week', clock_timestamp());
  weekly_team_sec bigint;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into t from public.teams where id = p_team_id and archived_at is null;
  if t.id is null then
    raise exception 'TEAM_NOT_FOUND' using errcode = 'P0002';
  end if;

  is_mem := private.is_team_member(t.id, uid);
  if not is_mem and t.visibility not in ('public', 'unlisted') then
    raise exception 'TEAM_ACCESS_DENIED' using errcode = '42501';
  end if;

  my_role := private.team_member_role(t.id, uid);
  since_ts := case
    when period = 'day' then date_trunc('day', clock_timestamp())
    when period = 'week' then week_start
    else null
  end;

  select coalesce(sum(ufl.duration_seconds), 0)::bigint into weekly_team_sec
  from public.user_focus_logs ufl
  join public.team_members tm on tm.team_id = t.id and tm.user_id = ufl.user_id
  where ufl.completed_at >= week_start;

  return jsonb_build_object(
    'id', t.id,
    'name', t.name,
    'description', t.description,
    'avatar_tone', t.avatar_tone,
    'avatar_url', t.avatar_url,
    'owner_id', t.owner_id,
    'visibility', t.visibility,
    'join_policy', t.join_policy,
    'group_code', t.group_code,
    'category', t.category,
    'tags', t.tags,
    'max_members', t.max_members,
    'member_count', t.member_count,
    'total_focus_seconds', t.total_focus_seconds,
    'weekly_focus_goal_minutes', t.weekly_focus_goal_minutes,
    'weekly_team_focus_seconds', weekly_team_sec,
    'pinned_announcement', t.pinned_announcement,
    'default_focus_room_id', t.default_focus_room_id,
    'my_role', my_role,
    'is_member', is_mem,
    'has_pending_request', exists (
      select 1 from public.team_join_requests jr
      where jr.team_id = t.id and jr.user_id = uid and jr.status = 'pending'
    ),
    'pending_requests_count', case when my_role in ('owner', 'admin') then (
      select count(*)::integer from public.team_join_requests jr
      where jr.team_id = t.id and jr.status = 'pending'
    ) else 0 end,
    'created_at', t.created_at,
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', tm.user_id,
        'role', tm.role,
        'username', p.username,
        'display_name', coalesce(p.display_name, ''),
        'avatar_tone', coalesce(p.avatar_tone, 'slate'),
        'joined_at', tm.joined_at,
        'is_focusing', (
          ulf.is_focusing = true
          and ulf.updated_at > clock_timestamp() - interval '3 hours'
          and (ulf.ends_at is null or ulf.ends_at > clock_timestamp() - interval '15 minutes')
          and coalesce(uss.show_focus_status, true)
          and is_mem and not private.presence_users_blocked(uid,tm.user_id)
        ),
        'focus_label', case
          when ulf.is_focusing = true
            and ulf.updated_at > clock_timestamp() - interval '3 hours'
            and (ulf.ends_at is null or ulf.ends_at > clock_timestamp() - interval '15 minutes')
            and coalesce(uss.show_focus_status, true)
          and is_mem and not private.presence_users_blocked(uid,tm.user_id)
          then coalesce(ulf.focus_label, '')
          else ''
        end
      ) order by (tm.role = 'owner') desc, tm.joined_at asc), '[]'::jsonb)
      from public.team_members tm
      left join public.profiles p on p.id = tm.user_id
      left join public.user_live_focus ulf on ulf.user_id = tm.user_id
      left join public.user_social_settings uss on uss.user_id = tm.user_id
      where tm.team_id = t.id
    ),
    'leaderboard', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', lb.user_id,
        'role', lb.role,
        'username', lb.username,
        'display_name', lb.display_name,
        'avatar_tone', lb.avatar_tone,
        'focus_seconds', lb.focus_seconds,
        'is_focusing', lb.is_focusing,
        'focus_label', lb.focus_label
      ) order by lb.focus_seconds desc, lb.is_focusing desc, lb.joined_at asc), '[]'::jsonb)
      from (
        select
          tm.user_id,
          tm.role,
          tm.joined_at,
          p.username,
          coalesce(p.display_name, '') as display_name,
          coalesce(p.avatar_tone, 'slate') as avatar_tone,
          coalesce((
            select sum(ufl.duration_seconds)::bigint
            from public.user_focus_logs ufl
            where ufl.user_id = tm.user_id
              and (since_ts is null or ufl.completed_at >= since_ts)
          ), 0)::bigint as focus_seconds,
          (
            ulf.is_focusing = true
            and ulf.updated_at > clock_timestamp() - interval '3 hours'
            and (ulf.ends_at is null or ulf.ends_at > clock_timestamp() - interval '15 minutes')
            and coalesce(uss.show_focus_status, true)
          and is_mem and not private.presence_users_blocked(uid,tm.user_id)
          ) as is_focusing,
          case
            when ulf.is_focusing = true
              and ulf.updated_at > clock_timestamp() - interval '3 hours'
              and (ulf.ends_at is null or ulf.ends_at > clock_timestamp() - interval '15 minutes')
              and coalesce(uss.show_focus_status, true)
          and is_mem and not private.presence_users_blocked(uid,tm.user_id)
            then coalesce(ulf.focus_label, '')
            else ''
          end as focus_label
        from public.team_members tm
        left join public.profiles p on p.id = tm.user_id
        left join public.user_live_focus ulf on ulf.user_id = tm.user_id
        left join public.user_social_settings uss on uss.user_id = tm.user_id
        where tm.team_id = t.id
      ) lb
    ),
    'projects', case when is_mem then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', wp.id,
        'name', wp.name,
        'workspace_id', wp.workspace_id,
        'created_at', wp.created_at,
        'todo_count', (select count(*)::integer from public.work_tasks wt where wt.project_id = wp.id and wt.deleted_at is null and wt.status = 'todo'),
        'doing_count', (select count(*)::integer from public.work_tasks wt where wt.project_id = wp.id and wt.deleted_at is null and wt.status = 'doing'),
        'done_count', (select count(*)::integer from public.work_tasks wt where wt.project_id = wp.id and wt.deleted_at is null and wt.status = 'done')
      ) order by wp.created_at desc), '[]'::jsonb)
      from public.work_projects wp
      where wp.team_id = t.id and not wp.archived
    ) else '[]'::jsonb end,
    'shared_resources', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', tsc.id,
        'team_id', tsc.team_id,
        'module', tsc.module,
        'title', tsc.title,
        'description', tsc.description,
        'collection_id', tsc.collection_id,
        'project_id', tsc.project_id,
        'access_mode', tsc.access_mode,
        'shared_by', tsc.shared_by,
        'shared_by_username', sp.username,
        'shared_by_name', coalesce(sp.display_name, ''),
        'created_at', tsc.created_at
      ) order by tsc.created_at desc), '[]'::jsonb)
      from public.team_shared_collections tsc
      left join public.profiles sp on sp.id = tsc.shared_by
      where tsc.team_id = t.id
    ),
    'activity_events', case when is_mem then (
      select coalesce(jsonb_agg(ev_row), '[]'::jsonb)
      from (
        select jsonb_build_object(
          'id', ev.id,
          'event_type', ev.event_type,
          'actor_id', ev.actor_id,
          'actor_username', ap.username,
          'actor_name', coalesce(ap.display_name, ''),
          'payload', ev.payload,
          'created_at', ev.created_at
        ) as ev_row
        from public.team_activity_events ev
        left join public.profiles ap on ap.id = ev.actor_id
        where ev.team_id = t.id
        order by ev.created_at desc
        limit 40
      ) sub_ev
    ) else '[]'::jsonb end
  );
end;
$$;

commit;

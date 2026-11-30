-- Phase 3: Collaborative Pomodoro Focus Rooms with server-authoritative phase sync,
-- individual participation crediting, automatic host transfer, and @username invitations.
-- Apply after 202611210002_social_invitations_and_notifications.sql.
begin;

create table if not exists public.focus_rooms (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 80),
  visibility text not null default 'invite_only' check (visibility in ('invite_only', 'link_only')),
  invite_code text unique check (invite_code is null or invite_code ~ '^[a-z0-9]{8,24}$'),
  max_participants integer not null default 12 check (max_participants between 2 and 30),
  focus_minutes integer not null default 25 check (focus_minutes between 5 and 120),
  break_minutes integer not null default 5 check (break_minutes between 1 and 45),
  status text not null default 'idle' check (status in ('idle', 'focus', 'break', 'paused', 'ended')),
  paused_phase text check (paused_phase is null or paused_phase in ('focus', 'break')),
  phase_started_at timestamptz,
  phase_ends_at timestamptz,
  remaining_seconds_on_pause integer check (remaining_seconds_on_pause is null or remaining_seconds_on_pause >= 0),
  session_seq integer not null default 0,
  state_version integer not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz
);

create index if not exists focus_rooms_host_status_idx on public.focus_rooms (host_id, status);

create table if not exists public.focus_room_members (
  room_id uuid not null references public.focus_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'participant' check (role in ('host', 'participant')),
  focus_label text not null default '' check (length(focus_label) <= 120),
  joined_at timestamptz not null default clock_timestamp(),
  left_at timestamptz,
  primary key (room_id, user_id)
);

create index if not exists focus_room_members_user_active_idx
  on public.focus_room_members (user_id, room_id)
  where left_at is null;

create table if not exists public.focus_room_participations (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.focus_rooms(id) on delete cascade,
  session_seq integer not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  credited_seconds integer not null default 0 check (credited_seconds >= 0),
  unique (room_id, session_seq, user_id)
);

create index if not exists focus_room_participations_user_idx
  on public.focus_room_participations (user_id, started_at desc);

-- RLS & privileges
alter table public.focus_rooms enable row level security;
alter table public.focus_room_members enable row level security;
alter table public.focus_room_participations enable row level security;

create or replace function private.is_focus_room_member(p_room_id uuid, p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.focus_room_members
    where room_id = p_room_id and user_id = p_uid and left_at is null
  );
$$;
revoke all on function private.is_focus_room_member(uuid, uuid) from public, anon, authenticated;

drop policy if exists require_verified_mfa on public.focus_rooms;
create policy require_verified_mfa on public.focus_rooms as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists focus_rooms_member_select on public.focus_rooms;
create policy focus_rooms_member_select on public.focus_rooms
  for select to authenticated
  using (host_id = auth.uid() or private.is_focus_room_member(id, auth.uid()));

drop policy if exists require_verified_mfa on public.focus_room_members;
create policy require_verified_mfa on public.focus_room_members as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists focus_room_members_select on public.focus_room_members;
create policy focus_room_members_select on public.focus_room_members
  for select to authenticated
  using (user_id = auth.uid() or private.is_focus_room_member(room_id, auth.uid()));

drop policy if exists require_verified_mfa on public.focus_room_participations;
create policy require_verified_mfa on public.focus_room_participations as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists focus_room_participations_self_select on public.focus_room_participations;
create policy focus_room_participations_self_select on public.focus_room_participations
  for select to authenticated
  using (user_id = auth.uid());

revoke all on table public.focus_rooms, public.focus_room_members, public.focus_room_participations from public, anon, authenticated;
grant select on table public.focus_rooms, public.focus_room_members, public.focus_room_participations to authenticated;
grant all on table public.focus_rooms, public.focus_room_members, public.focus_room_participations to service_role;

-- Internal snapshot builder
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
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', m.user_id,
        'role', m.role,
        'username', p.username,
        'display_name', coalesce(p.display_name, ''),
        'avatar_tone', coalesce(p.avatar_tone, 'slate'),
        'focus_label', case when coalesce(s.show_focus_status, true) then m.focus_label else '' end,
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
revoke all on function private.build_focus_room_json(uuid) from public, anon, authenticated;

-- Credit individual elapsed focus seconds cleanly (never multiplies by participant count)
create or replace function private.credit_focus_participations(p_room_id uuid, p_seq integer, p_cap_seconds integer, p_only_user uuid default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  now_ts timestamptz := clock_timestamp();
begin
  if p_seq <= 0 then return; end if;
  update public.focus_room_participations
  set
    ended_at = now_ts,
    credited_seconds = least(
      p_cap_seconds,
      credited_seconds + greatest(0, floor(extract(epoch from (now_ts - started_at)))::integer)
    )
  where room_id = p_room_id
    and session_seq = p_seq
    and ended_at is null
    and (p_only_user is null or user_id = p_only_user);
end;
$$;
revoke all on function private.credit_focus_participations(uuid, integer, integer, uuid) from public, anon, authenticated;

-- RPCs
create or replace function public.create_focus_room(
  p_title text,
  p_focus_minutes integer default 25,
  p_break_minutes integer default 5,
  p_visibility text default 'invite_only'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  cleaned text := btrim(coalesce(p_title, ''));
  code text := lower(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  rid uuid;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not private.take_api_budget(uid, 'focus_room_create', 3600, 15) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;
  if length(cleaned) < 1 or length(cleaned) > 80 then
    raise exception 'INVALID_ROOM_TITLE' using errcode = '22023';
  end if;
  if p_focus_minutes < 5 or p_focus_minutes > 120 or p_break_minutes < 1 or p_break_minutes > 45 then
    raise exception 'INVALID_ROOM_DURATION' using errcode = '22023';
  end if;
  if p_visibility not in ('invite_only', 'link_only') then
    raise exception 'INVALID_ROOM_VISIBILITY' using errcode = '22023';
  end if;

  perform private.ensure_profile_rows(uid);

  insert into public.focus_rooms (host_id, title, visibility, invite_code, focus_minutes, break_minutes)
  values (uid, cleaned, p_visibility, code, p_focus_minutes, p_break_minutes)
  returning id into rid;

  insert into public.focus_room_members (room_id, user_id, role)
  values (rid, uid, 'host');

  return private.build_focus_room_json(rid);
end;
$$;
revoke all on function public.create_focus_room(text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.create_focus_room(text, integer, integer, text) to authenticated;

create or replace function public.invite_user_to_focus_room(p_room_id uuid, p_recipient_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  r public.focus_rooms%rowtype;
  inv_id uuid;
  sender_username text;
  sender_name text;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not private.take_api_budget(uid, 'send_invite', 3600, 40) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;

  select * into r from public.focus_rooms where id = p_room_id;
  if r.id is null or r.status = 'ended' then
    raise exception 'ROOM_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not private.is_focus_room_member(r.id, uid) then
    raise exception 'ROOM_ACCESS_DENIED' using errcode = '42501';
  end if;

  perform private.assert_can_invite(uid, p_recipient_id, 'focus_room');

  if private.is_focus_room_member(r.id, p_recipient_id) then
    raise exception 'ALREADY_MEMBER' using errcode = '23505';
  end if;

  perform private.ensure_profile_rows(uid);
  select username, display_name into sender_username, sender_name from public.profiles where id = uid;

  insert into public.social_invitations (kind, target_id, role, sender_id, recipient_id, metadata)
  values (
    'focus_room', r.id, 'participant', uid, p_recipient_id,
    jsonb_build_object('room_title', r.title, 'sender_username', sender_username, 'sender_name', coalesce(sender_name, ''))
  )
  on conflict do nothing
  returning id into inv_id;

  if inv_id is null then
    raise exception 'INVITE_ALREADY_PENDING' using errcode = '23505';
  end if;

  insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
  values (
    p_recipient_id, 'focus_room_invite', uid, 'social_invitation', inv_id,
    jsonb_build_object('room_id', r.id, 'room_title', r.title, 'actor_username', sender_username, 'actor_name', coalesce(sender_name, ''))
  );

  return jsonb_build_object('id', inv_id, 'room_id', r.id, 'recipient_id', p_recipient_id);
end;
$$;
revoke all on function public.invite_user_to_focus_room(uuid, uuid) from public, anon, authenticated;
grant execute on function public.invite_user_to_focus_room(uuid, uuid) to authenticated;

create or replace function public.join_focus_room_by_code(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  r public.focus_rooms%rowtype;
  active_count integer;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into r from public.focus_rooms where invite_code = lower(btrim(coalesce(p_code, ''))) for update;
  if r.id is null or r.status = 'ended' or r.visibility <> 'link_only' then
    raise exception 'ROOM_NOT_FOUND' using errcode = 'P0002';
  end if;

  if not private.is_focus_room_member(r.id, uid) then
    select count(*) into active_count from public.focus_room_members where room_id = r.id and left_at is null;
    if active_count >= r.max_participants then
      raise exception 'ROOM_FULL' using errcode = 'P0001';
    end if;
    perform private.ensure_profile_rows(uid);
    insert into public.focus_room_members (room_id, user_id, role, left_at)
    values (r.id, uid, 'participant', null)
    on conflict (room_id, user_id) do update set left_at = null, joined_at = clock_timestamp();
  end if;

  if r.status = 'focus' and r.session_seq > 0 then
    insert into public.focus_room_participations (room_id, session_seq, user_id, started_at)
    values (r.id, r.session_seq, uid, clock_timestamp())
    on conflict (room_id, session_seq, user_id) do update set started_at = clock_timestamp(), ended_at = null;
  end if;

  return private.build_focus_room_json(r.id);
end;
$$;
revoke all on function public.join_focus_room_by_code(text) from public, anon, authenticated;
grant execute on function public.join_focus_room_by_code(text) to authenticated;

create or replace function public.get_focus_room(p_room_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not private.is_focus_room_member(p_room_id, uid) then
    raise exception 'ROOM_ACCESS_DENIED' using errcode = '42501';
  end if;
  return private.build_focus_room_json(p_room_id);
end;
$$;
revoke all on function public.get_focus_room(uuid) from public, anon, authenticated;
grant execute on function public.get_focus_room(uuid) to authenticated;

create or replace function public.list_my_focus_rooms()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  return (
    select coalesce(jsonb_agg(private.build_focus_room_json(r.id) order by r.created_at desc), '[]'::jsonb)
    from public.focus_rooms r
    join public.focus_room_members m on m.room_id = r.id and m.user_id = uid and m.left_at is null
    where r.status <> 'ended'
  );
end;
$$;
revoke all on function public.list_my_focus_rooms() from public, anon, authenticated;
grant execute on function public.list_my_focus_rooms() to authenticated;

create or replace function public.update_focus_room_label(p_room_id uuid, p_label text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not private.is_focus_room_member(p_room_id, uid) then
    raise exception 'ROOM_ACCESS_DENIED' using errcode = '42501';
  end if;
  update public.focus_room_members
  set focus_label = left(btrim(coalesce(p_label, '')), 120)
  where room_id = p_room_id and user_id = uid and left_at is null;

  return private.build_focus_room_json(p_room_id);
end;
$$;
revoke all on function public.update_focus_room_label(uuid, text) from public, anon, authenticated;
grant execute on function public.update_focus_room_label(uuid, text) to authenticated;

create or replace function public.control_focus_room(p_room_id uuid, p_action text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  r public.focus_rooms%rowtype;
  now_ts timestamptz := clock_timestamp();
  remaining_sec integer;
  next_seq integer;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into r from public.focus_rooms where id = p_room_id for update;
  if r.id is null or r.status = 'ended' then
    raise exception 'ROOM_NOT_FOUND' using errcode = 'P0002';
  end if;
  if r.host_id <> uid then
    raise exception 'HOST_REQUIRED' using errcode = '42501';
  end if;

  if p_action = 'start_focus' then
    if r.status = 'focus' then
      perform private.credit_focus_participations(r.id, r.session_seq, r.focus_minutes * 60);
    end if;
    next_seq := r.session_seq + 1;
    update public.focus_rooms
    set
      status = 'focus',
      paused_phase = null,
      phase_started_at = now_ts,
      phase_ends_at = now_ts + make_interval(mins => r.focus_minutes),
      remaining_seconds_on_pause = null,
      session_seq = next_seq,
      state_version = r.state_version + 1
    where id = r.id;

    insert into public.focus_room_participations (room_id, session_seq, user_id, started_at)
    select r.id, next_seq, m.user_id, now_ts
    from public.focus_room_members m
    where m.room_id = r.id and m.left_at is null
    on conflict do nothing;

  elsif p_action = 'start_break' then
    if r.status = 'focus' then
      perform private.credit_focus_participations(r.id, r.session_seq, r.focus_minutes * 60);
    end if;
    update public.focus_rooms
    set
      status = 'break',
      paused_phase = null,
      phase_started_at = now_ts,
      phase_ends_at = now_ts + make_interval(mins => r.break_minutes),
      remaining_seconds_on_pause = null,
      state_version = r.state_version + 1
    where id = r.id;

  elsif p_action = 'pause' then
    if r.status not in ('focus', 'break') then
      raise exception 'INVALID_ROOM_TRANSITION' using errcode = 'P0001';
    end if;
    if r.status = 'focus' then
      perform private.credit_focus_participations(r.id, r.session_seq, r.focus_minutes * 60);
    end if;
    remaining_sec := greatest(0, ceil(extract(epoch from (r.phase_ends_at - now_ts)))::integer);
    update public.focus_rooms
    set
      status = 'paused',
      paused_phase = r.status,
      remaining_seconds_on_pause = remaining_sec,
      phase_ends_at = null,
      state_version = r.state_version + 1
    where id = r.id;

  elsif p_action = 'resume' then
    if r.status <> 'paused' or r.paused_phase is null then
      raise exception 'INVALID_ROOM_TRANSITION' using errcode = 'P0001';
    end if;
    remaining_sec := greatest(1, coalesce(r.remaining_seconds_on_pause, r.focus_minutes * 60));
    update public.focus_rooms
    set
      status = r.paused_phase,
      paused_phase = null,
      phase_started_at = now_ts,
      phase_ends_at = now_ts + make_interval(secs => remaining_sec),
      remaining_seconds_on_pause = null,
      state_version = r.state_version + 1
    where id = r.id;

    if r.paused_phase = 'focus' and r.session_seq > 0 then
      update public.focus_room_participations
      set started_at = now_ts, ended_at = null
      where room_id = r.id and session_seq = r.session_seq
        and user_id in (select user_id from public.focus_room_members where room_id = r.id and left_at is null);
    end if;

  elsif p_action = 'reset' then
    if r.status = 'focus' then
      perform private.credit_focus_participations(r.id, r.session_seq, r.focus_minutes * 60);
    end if;
    update public.focus_rooms
    set
      status = 'idle',
      paused_phase = null,
      phase_started_at = null,
      phase_ends_at = null,
      remaining_seconds_on_pause = null,
      state_version = r.state_version + 1
    where id = r.id;

  elsif p_action = 'end' then
    if r.status = 'focus' then
      perform private.credit_focus_participations(r.id, r.session_seq, r.focus_minutes * 60);
    end if;
    update public.focus_rooms
    set status = 'ended', ended_at = now_ts, phase_ends_at = null, state_version = r.state_version + 1
    where id = r.id;
    update public.focus_room_members set left_at = coalesce(left_at, now_ts) where room_id = r.id;

  else
    raise exception 'INVALID_ROOM_ACTION' using errcode = '22023';
  end if;

  return private.build_focus_room_json(r.id);
end;
$$;
revoke all on function public.control_focus_room(uuid, text) from public, anon, authenticated;
grant execute on function public.control_focus_room(uuid, text) to authenticated;

create or replace function public.leave_focus_room(p_room_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  r public.focus_rooms%rowtype;
  next_host uuid;
  now_ts timestamptz := clock_timestamp();
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into r from public.focus_rooms where id = p_room_id for update;
  if r.id is null then
    raise exception 'ROOM_NOT_FOUND' using errcode = 'P0002';
  end if;

  if r.status = 'focus' then
    perform private.credit_focus_participations(r.id, r.session_seq, r.focus_minutes * 60, uid);
  end if;

  update public.focus_room_members
  set left_at = now_ts
  where room_id = r.id and user_id = uid and left_at is null;

  if r.host_id = uid and r.status <> 'ended' then
    select user_id into next_host
    from public.focus_room_members
    where room_id = r.id and left_at is null
    order by joined_at asc
    limit 1;

    if next_host is not null then
      update public.focus_rooms set host_id = next_host, state_version = r.state_version + 1 where id = r.id;
      update public.focus_room_members set role = 'host' where room_id = r.id and user_id = next_host;
    else
      update public.focus_rooms set status = 'ended', ended_at = now_ts, state_version = r.state_version + 1 where id = r.id;
    end if;
  end if;

  return jsonb_build_object('left', true, 'room_id', r.id, 'new_host_id', next_host);
end;
$$;
revoke all on function public.leave_focus_room(uuid) from public, anon, authenticated;
grant execute on function public.leave_focus_room(uuid) to authenticated;

-- Extend respond_social_invitation to also accept focus_room invitations
create or replace function public.respond_social_invitation(
  p_invitation_id uuid,
  p_decision text,
  p_target_workspace_id uuid default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  inv public.social_invitations%rowtype;
  col public.module_collections%rowtype;
  room public.focus_rooms%rowtype;
  active_count integer;
  resolved_wid uuid;
  actor_username text;
  actor_name text;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  if p_decision not in ('accept', 'decline') then
    raise exception 'INVALID_DECISION' using errcode = '22023';
  end if;

  select * into inv from public.social_invitations where id = p_invitation_id for update;
  if inv.id is null or inv.recipient_id <> uid then
    raise exception 'INVITE_INVALID' using errcode = 'P0002';
  end if;

  if inv.status <> 'pending' then
    raise exception 'INVITE_USED' using errcode = 'P0001';
  end if;

  if inv.expires_at <= clock_timestamp() then
    update public.social_invitations set status = 'expired' where id = inv.id;
    raise exception 'INVITE_EXPIRED' using errcode = 'P0001';
  end if;

  if p_decision = 'decline' then
    update public.social_invitations set status = 'declined', responded_at = clock_timestamp() where id = inv.id;
    update public.notifications set read_at = coalesce(read_at, clock_timestamp()) where user_id = uid and entity_id = inv.id;
    return jsonb_build_object('id', inv.id, 'status', 'declined');
  end if;

  if inv.kind = 'connection' then
    insert into public.user_connections (user_a, user_b)
    values (least(inv.sender_id, uid), greatest(inv.sender_id, uid))
    on conflict do nothing;

  elsif inv.kind = 'collection' then
    if p_target_workspace_id is not null then
      select id into resolved_wid from public.workspaces
      where id = p_target_workspace_id and user_id = uid and archived_at is null;
    else
      select id into resolved_wid from public.workspaces
      where user_id = uid and archived_at is null
      order by is_default desc, created_at asc
      limit 1;
    end if;

    if resolved_wid is null then
      raise exception 'WORKSPACE_ACCESS_DENIED' using errcode = '42501';
    end if;

    perform public.ensure_module_bindings(resolved_wid);
    select * into col from public.module_collections where id = inv.target_id for update;
    if col.id is null then raise exception 'INVITE_INVALID' using errcode = 'P0002'; end if;

    if exists (
      select 1 from public.workspace_module_bindings
      where workspace_id = resolved_wid and module = col.module
        and collection_id <> personal_collection_id and collection_id <> col.id
    ) then
      raise exception 'ALREADY_SHARED' using errcode = '23505';
    end if;

    if exists (
      select 1 from public.collection_members
      where collection_id = col.id and user_id = uid and role <> 'owner' and role <> inv.role
    ) then
      raise exception 'ALREADY_MEMBER' using errcode = '23505';
    end if;

    insert into public.collection_members (collection_id, user_id, role)
    values (col.id, uid, case when col.owner_id = uid then 'owner' else inv.role end)
    on conflict do nothing;

    update public.workspace_module_bindings set collection_id = col.id where workspace_id = resolved_wid and module = col.module;
    update public.workspaces set active_modules = array(select distinct unnest(active_modules || array[col.module])) where id = resolved_wid;

  elsif inv.kind = 'focus_room' then
    select * into room from public.focus_rooms where id = inv.target_id for update;
    if room.id is null or room.status = 'ended' then
      raise exception 'ROOM_NOT_FOUND' using errcode = 'P0002';
    end if;
    if not private.is_focus_room_member(room.id, uid) then
      select count(*) into active_count from public.focus_room_members where room_id = room.id and left_at is null;
      if active_count >= room.max_participants then
        raise exception 'ROOM_FULL' using errcode = 'P0001';
      end if;
      perform private.ensure_profile_rows(uid);
      insert into public.focus_room_members (room_id, user_id, role, left_at)
      values (room.id, uid, 'participant', null)
      on conflict (room_id, user_id) do update set left_at = null, joined_at = clock_timestamp();
    end if;
    if room.status = 'focus' and room.session_seq > 0 then
      insert into public.focus_room_participations (room_id, session_seq, user_id, started_at)
      values (room.id, room.session_seq, uid, clock_timestamp())
      on conflict (room_id, session_seq, user_id) do update set started_at = clock_timestamp(), ended_at = null;
    end if;
  end if;

  update public.social_invitations set status = 'accepted', responded_at = clock_timestamp() where id = inv.id;
  update public.notifications set read_at = coalesce(read_at, clock_timestamp()) where user_id = uid and entity_id = inv.id;

  perform private.ensure_profile_rows(uid);
  select username, display_name into actor_username, actor_name from public.profiles where id = uid;

  insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
  values (
    inv.sender_id, 'invitation_accepted', uid, 'social_invitation', inv.id,
    jsonb_build_object('invitation_kind', inv.kind, 'module', inv.module, 'actor_username', actor_username, 'actor_name', coalesce(actor_name, ''))
  );

  return jsonb_build_object(
    'id', inv.id, 'status', 'accepted', 'kind', inv.kind,
    'workspace_id', resolved_wid, 'module', inv.module, 'target_id', inv.target_id
  );
end;
$$;
revoke all on function public.respond_social_invitation(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.respond_social_invitation(uuid, text, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

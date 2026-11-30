-- Phase 4: Teams, role-based membership, team task assignment, and "Assigned to me" tracking.
-- Apply after 202611210003_focus_rooms.sql.
begin;

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80),
  description text not null default '' check (length(description) <= 240),
  owner_id uuid not null references auth.users(id) on delete cascade,
  avatar_tone text not null default 'indigo' check (avatar_tone in ('slate', 'indigo', 'emerald', 'amber', 'rose')),
  archived_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

create table if not exists public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member', 'guest')),
  joined_at timestamptz not null default clock_timestamp(),
  primary key (team_id, user_id)
);

create index if not exists team_members_user_idx on public.team_members (user_id, team_id);

create table if not exists public.team_tasks (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 180),
  description text not null default '' check (length(description) <= 10000),
  status text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  priority text not null default 'none' check (priority in ('none', 'low', 'medium', 'high')),
  due_on date check (due_on is null or due_on between date '1900-01-01' and date '2100-12-31'),
  created_by uuid not null references auth.users(id) on delete cascade,
  assignee_id uuid references auth.users(id) on delete set null,
  assigned_by uuid references auth.users(id) on delete set null,
  version integer not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz
);

create index if not exists team_tasks_team_idx on public.team_tasks (team_id, status, created_at desc) where deleted_at is null;
create index if not exists team_tasks_assignee_idx on public.team_tasks (assignee_id, status, created_at desc) where deleted_at is null and assignee_id is not null;

-- RLS & helpers
create or replace function private.is_team_member(p_team_id uuid, p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.team_members
    where team_id = p_team_id and user_id = p_uid
  );
$$;
revoke all on function private.is_team_member(uuid, uuid) from public, anon, authenticated;

create or replace function private.team_member_role(p_team_id uuid, p_uid uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select role from public.team_members where team_id = p_team_id and user_id = p_uid;
$$;
revoke all on function private.team_member_role(uuid, uuid) from public, anon, authenticated;

alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_tasks enable row level security;

drop policy if exists require_verified_mfa on public.teams;
create policy require_verified_mfa on public.teams as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists teams_member_select on public.teams;
create policy teams_member_select on public.teams
  for select to authenticated
  using (archived_at is null and private.is_team_member(id, auth.uid()));

drop policy if exists require_verified_mfa on public.team_members;
create policy require_verified_mfa on public.team_members as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists team_members_select on public.team_members;
create policy team_members_select on public.team_members
  for select to authenticated
  using (private.is_team_member(team_id, auth.uid()));

drop policy if exists require_verified_mfa on public.team_tasks;
create policy require_verified_mfa on public.team_tasks as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists team_tasks_member_select on public.team_tasks;
create policy team_tasks_member_select on public.team_tasks
  for select to authenticated
  using (deleted_at is null and private.is_team_member(team_id, auth.uid()));

revoke all on table public.teams, public.team_members, public.team_tasks from public, anon, authenticated;
grant select on table public.teams, public.team_members, public.team_tasks to authenticated;
grant all on table public.teams, public.team_members, public.team_tasks to service_role;

-- RPCs
create or replace function public.create_team(
  p_name text,
  p_description text default '',
  p_avatar_tone text default 'indigo'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  cleaned_name text := btrim(coalesce(p_name, ''));
  cleaned_desc text := left(btrim(coalesce(p_description, '')), 240);
  tone text := case when p_avatar_tone in ('slate','indigo','emerald','amber','rose') then p_avatar_tone else 'indigo' end;
  tid uuid;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not private.take_api_budget(uid, 'team_create', 3600, 10) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;
  if length(cleaned_name) < 1 or length(cleaned_name) > 80 then
    raise exception 'INVALID_TEAM_NAME' using errcode = '22023';
  end if;

  perform private.ensure_profile_rows(uid);

  insert into public.teams (name, description, owner_id, avatar_tone)
  values (cleaned_name, cleaned_desc, uid, tone)
  returning id into tid;

  insert into public.team_members (team_id, user_id, role)
  values (tid, uid, 'owner');

  return jsonb_build_object('id', tid, 'name', cleaned_name, 'description', cleaned_desc, 'avatar_tone', tone, 'role', 'owner');
end;
$$;
revoke all on function public.create_team(text, text, text) from public, anon, authenticated;
grant execute on function public.create_team(text, text, text) to authenticated;

create or replace function public.list_my_teams()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id,
      'name', t.name,
      'description', t.description,
      'avatar_tone', t.avatar_tone,
      'owner_id', t.owner_id,
      'my_role', my.role,
      'created_at', t.created_at,
      'members', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'user_id', tm.user_id,
          'role', tm.role,
          'username', p.username,
          'display_name', coalesce(p.display_name, ''),
          'avatar_tone', coalesce(p.avatar_tone, 'slate'),
          'joined_at', tm.joined_at
        ) order by (tm.role = 'owner') desc, tm.joined_at asc), '[]'::jsonb)
        from public.team_members tm
        left join public.profiles p on p.id = tm.user_id
        where tm.team_id = t.id
      )
    ) order by t.created_at desc), '[]'::jsonb)
    from public.teams t
    join public.team_members my on my.team_id = t.id and my.user_id = uid
    where t.archived_at is null
  );
end;
$$;
revoke all on function public.list_my_teams() from public, anon, authenticated;
grant execute on function public.list_my_teams() to authenticated;

create or replace function public.invite_user_to_team(
  p_team_id uuid,
  p_recipient_id uuid,
  p_role text default 'member'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  caller_role text;
  t public.teams%rowtype;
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
  if p_role not in ('admin', 'member') then
    raise exception 'INVALID_ROLE' using errcode = '22023';
  end if;

  select * into t from public.teams where id = p_team_id and archived_at is null;
  if t.id is null then
    raise exception 'TEAM_NOT_FOUND' using errcode = 'P0002';
  end if;

  caller_role := private.team_member_role(t.id, uid);
  if caller_role not in ('owner', 'admin') then
    raise exception 'TEAM_ADMIN_REQUIRED' using errcode = '42501';
  end if;

  perform private.assert_can_invite(uid, p_recipient_id, 'team');

  if private.is_team_member(t.id, p_recipient_id) then
    raise exception 'ALREADY_MEMBER' using errcode = '23505';
  end if;

  perform private.ensure_profile_rows(uid);
  select username, display_name into sender_username, sender_name from public.profiles where id = uid;

  insert into public.social_invitations (kind, target_id, role, sender_id, recipient_id, metadata)
  values (
    'team', t.id, p_role, uid, p_recipient_id,
    jsonb_build_object('team_name', t.name, 'sender_username', sender_username, 'sender_name', coalesce(sender_name, ''))
  )
  on conflict do nothing
  returning id into inv_id;

  if inv_id is null then
    raise exception 'INVITE_ALREADY_PENDING' using errcode = '23505';
  end if;

  insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
  values (
    p_recipient_id, 'invitation_received', uid, 'social_invitation', inv_id,
    jsonb_build_object('invitation_kind', 'team', 'team_id', t.id, 'team_name', t.name, 'actor_username', sender_username, 'actor_name', coalesce(sender_name, ''))
  );

  return jsonb_build_object('id', inv_id, 'team_id', t.id, 'recipient_id', p_recipient_id, 'role', p_role);
end;
$$;
revoke all on function public.invite_user_to_team(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.invite_user_to_team(uuid, uuid, text) to authenticated;

create or replace function public.create_team_task(
  p_team_id uuid,
  p_title text,
  p_assignee_id uuid default null,
  p_priority text default 'none',
  p_due_on date default null,
  p_description text default ''
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  caller_role text;
  cleaned_title text := btrim(coalesce(p_title, ''));
  tid uuid;
  actor_username text;
  actor_name text;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  caller_role := private.team_member_role(p_team_id, uid);
  if caller_role is null or caller_role = 'guest' then
    raise exception 'TEAM_ACCESS_DENIED' using errcode = '42501';
  end if;

  if length(cleaned_title) < 1 or length(cleaned_title) > 180 then
    raise exception 'INVALID_TASK_TITLE' using errcode = '22023';
  end if;
  if p_priority not in ('none', 'low', 'medium', 'high') then
    raise exception 'INVALID_PRIORITY' using errcode = '22023';
  end if;

  if p_assignee_id is not null and not private.is_team_member(p_team_id, p_assignee_id) then
    raise exception 'ASSIGNEE_NOT_IN_TEAM' using errcode = '42501';
  end if;

  insert into public.team_tasks (team_id, title, description, priority, due_on, created_by, assignee_id, assigned_by)
  values (
    p_team_id, cleaned_title, left(coalesce(p_description, ''), 10000), p_priority, p_due_on,
    uid, p_assignee_id, case when p_assignee_id is not null then uid else null end
  )
  returning id into tid;

  if p_assignee_id is not null and p_assignee_id <> uid then
    perform private.ensure_profile_rows(uid);
    select username, display_name into actor_username, actor_name from public.profiles where id = uid;
    insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
    values (
      p_assignee_id, 'task_assigned', uid, 'team_task', tid,
      jsonb_build_object('team_id', p_team_id, 'title', cleaned_title, 'actor_username', actor_username, 'actor_name', coalesce(actor_name, ''))
    );
  end if;

  return (select to_jsonb(tk) from public.team_tasks tk where tk.id = tid);
end;
$$;
revoke all on function public.create_team_task(uuid, text, uuid, text, date, text) from public, anon, authenticated;
grant execute on function public.create_team_task(uuid, text, uuid, text, date, text) to authenticated;

create or replace function public.update_team_task(
  p_task_id uuid,
  p_status text default null,
  p_assignee_id uuid default null,
  p_clear_assignee boolean default false,
  p_priority text default null,
  p_title text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  tk public.team_tasks%rowtype;
  caller_role text;
  next_assignee uuid;
  actor_username text;
  actor_name text;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into tk from public.team_tasks where id = p_task_id and deleted_at is null for update;
  if tk.id is null then
    raise exception 'TASK_NOT_FOUND' using errcode = 'P0002';
  end if;

  caller_role := private.team_member_role(tk.team_id, uid);
  if caller_role is null or caller_role = 'guest' then
    raise exception 'TEAM_ACCESS_DENIED' using errcode = '42501';
  end if;

  if p_status is not null and p_status not in ('todo', 'doing', 'done') then
    raise exception 'INVALID_STATUS' using errcode = '22023';
  end if;
  if p_priority is not null and p_priority not in ('none', 'low', 'medium', 'high') then
    raise exception 'INVALID_PRIORITY' using errcode = '22023';
  end if;

  next_assignee := case when p_clear_assignee then null else coalesce(p_assignee_id, tk.assignee_id) end;
  if next_assignee is not null and not private.is_team_member(tk.team_id, next_assignee) then
    raise exception 'ASSIGNEE_NOT_IN_TEAM' using errcode = '42501';
  end if;

  update public.team_tasks
  set
    status = coalesce(p_status, status),
    priority = coalesce(p_priority, priority),
    title = coalesce(nullif(btrim(p_title), ''), title),
    assignee_id = next_assignee,
    assigned_by = case when next_assignee is distinct from tk.assignee_id then uid else assigned_by end,
    version = version + 1,
    updated_at = clock_timestamp()
  where id = tk.id;

  if next_assignee is not null and next_assignee is distinct from tk.assignee_id and next_assignee <> uid then
    perform private.ensure_profile_rows(uid);
    select username, display_name into actor_username, actor_name from public.profiles where id = uid;
    insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
    values (
      next_assignee, 'task_assigned', uid, 'team_task', tk.id,
      jsonb_build_object('team_id', tk.team_id, 'title', coalesce(nullif(btrim(p_title), ''), tk.title), 'actor_username', actor_username, 'actor_name', coalesce(actor_name, ''))
    );
  end if;

  return (select to_jsonb(r) from public.team_tasks r where r.id = tk.id);
end;
$$;
revoke all on function public.update_team_task(uuid, text, uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.update_team_task(uuid, text, uuid, boolean, text, text) to authenticated;

create or replace function public.list_team_tasks(
  p_team_id uuid default null,
  p_assigned_to_me boolean default false
)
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

  if p_team_id is not null and not private.is_team_member(p_team_id, uid) then
    raise exception 'TEAM_ACCESS_DENIED' using errcode = '42501';
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', tk.id,
      'team_id', tk.team_id,
      'team_name', t.name,
      'title', tk.title,
      'description', tk.description,
      'status', tk.status,
      'priority', tk.priority,
      'due_on', tk.due_on,
      'assignee_id', tk.assignee_id,
      'assignee_username', ap.username,
      'assignee_name', coalesce(ap.display_name, ''),
      'assignee_tone', coalesce(ap.avatar_tone, 'slate'),
      'created_by', tk.created_by,
      'version', tk.version,
      'created_at', tk.created_at
    ) order by tk.created_at desc), '[]'::jsonb)
    from public.team_tasks tk
    join public.teams t on t.id = tk.team_id and t.archived_at is null
    join public.team_members tm on tm.team_id = tk.team_id and tm.user_id = uid
    left join public.profiles ap on ap.id = tk.assignee_id
    where tk.deleted_at is null
      and (p_team_id is null or tk.team_id = p_team_id)
      and (not p_assigned_to_me or tk.assignee_id = uid)
  );
end;
$$;
revoke all on function public.list_team_tasks(uuid, boolean) from public, anon, authenticated;
grant execute on function public.list_team_tasks(uuid, boolean) to authenticated;

create or replace function public.remove_team_member(p_team_id uuid, p_target_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  caller_role text := private.team_member_role(p_team_id, uid);
  target_role text := private.team_member_role(p_team_id, p_target_user_id);
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if target_role is null then
    raise exception 'MEMBER_NOT_FOUND' using errcode = 'P0002';
  end if;
  if target_role = 'owner' then
    raise exception 'CANNOT_REMOVE_OWNER' using errcode = '42501';
  end if;
  if uid <> p_target_user_id and caller_role not in ('owner', 'admin') then
    raise exception 'TEAM_ADMIN_REQUIRED' using errcode = '42501';
  end if;

  delete from public.team_members where team_id = p_team_id and user_id = p_target_user_id;
  return jsonb_build_object('removed', true, 'team_id', p_team_id, 'user_id', p_target_user_id);
end;
$$;
revoke all on function public.remove_team_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_team_member(uuid, uuid) to authenticated;

-- Extend respond_social_invitation to also accept team invitations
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
  tm public.teams%rowtype;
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
  if inv.id is null or inv.recipient_id <> uid then raise exception 'INVITE_INVALID' using errcode = 'P0002'; end if;
  if inv.status <> 'pending' then raise exception 'INVITE_USED' using errcode = 'P0001'; end if;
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
      order by is_default desc, created_at asc limit 1;
    end if;
    if resolved_wid is null then raise exception 'WORKSPACE_ACCESS_DENIED' using errcode = '42501'; end if;
    perform public.ensure_module_bindings(resolved_wid);
    select * into col from public.module_collections where id = inv.target_id for update;
    if col.id is null then raise exception 'INVITE_INVALID' using errcode = 'P0002'; end if;
    if exists (select 1 from public.workspace_module_bindings where workspace_id = resolved_wid and module = col.module and collection_id <> personal_collection_id and collection_id <> col.id) then
      raise exception 'ALREADY_SHARED' using errcode = '23505';
    end if;
    if exists (select 1 from public.collection_members where collection_id = col.id and user_id = uid and role <> 'owner' and role <> inv.role) then
      raise exception 'ALREADY_MEMBER' using errcode = '23505';
    end if;
    insert into public.collection_members (collection_id, user_id, role)
    values (col.id, uid, case when col.owner_id = uid then 'owner' else inv.role end) on conflict do nothing;
    update public.workspace_module_bindings set collection_id = col.id where workspace_id = resolved_wid and module = col.module;
    update public.workspaces set active_modules = array(select distinct unnest(active_modules || array[col.module])) where id = resolved_wid;

  elsif inv.kind = 'focus_room' then
    select * into room from public.focus_rooms where id = inv.target_id for update;
    if room.id is null or room.status = 'ended' then raise exception 'ROOM_NOT_FOUND' using errcode = 'P0002'; end if;
    if not private.is_focus_room_member(room.id, uid) then
      select count(*) into active_count from public.focus_room_members where room_id = room.id and left_at is null;
      if active_count >= room.max_participants then raise exception 'ROOM_FULL' using errcode = 'P0001'; end if;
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

  elsif inv.kind = 'team' then
    select * into tm from public.teams where id = inv.target_id and archived_at is null for update;
    if tm.id is null then raise exception 'TEAM_NOT_FOUND' using errcode = 'P0002'; end if;
    perform private.ensure_profile_rows(uid);
    insert into public.team_members (team_id, user_id, role)
    values (tm.id, uid, case when inv.role in ('admin', 'member') then inv.role else 'member' end)
    on conflict do nothing;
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

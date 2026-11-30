-- Collaborative Work Tasks & Team Projects integration for Liste, Pano, and Takvim.
-- Unifies @username task assignment, team-linked projects, cross-workspace task handshake,
-- and real-time notifications directly into work_projects, work_tasks, and work_blocks.
-- Apply after 202611210004_teams_and_task_assignments.sql.
begin;

-- 1. Link work_projects optionally to a team (Shared Team Projects)
alter table public.work_projects
  add column if not exists team_id uuid references public.teams(id) on delete set null;

create index if not exists work_projects_team_idx
  on public.work_projects (team_id)
  where team_id is not null;

-- Relax composite project/task workspace foreign keys so team members and assignees
-- can reference shared team projects and schedule personal work_blocks on shared tasks.
alter table public.work_tasks
  drop constraint if exists work_tasks_project_id_workspace_id_fkey;

alter table public.work_tasks
  drop constraint if exists work_tasks_project_id_fkey;

alter table public.work_tasks
  add constraint work_tasks_project_id_fkey
  foreign key (project_id) references public.work_projects(id) on delete set null;

alter table public.work_blocks
  drop constraint if exists work_blocks_task_id_workspace_id_fkey;

alter table public.work_blocks
  drop constraint if exists work_blocks_task_id_fkey;

alter table public.work_blocks
  add constraint work_blocks_task_id_fkey
  foreign key (task_id) references public.work_tasks(id) on delete cascade;

-- 2. Add @username assignment & status columns to work_tasks
alter table public.work_tasks
  add column if not exists assignee_id uuid references auth.users(id) on delete set null,
  add column if not exists assigned_by uuid references auth.users(id) on delete set null,
  add column if not exists assignment_status text not null default 'none'
    check (assignment_status in ('none', 'pending', 'accepted', 'declined')),
  add column if not exists assigned_at timestamptz;

create index if not exists work_tasks_assignee_idx
  on public.work_tasks (assignee_id, assignment_status, created_at desc)
  where deleted_at is null and assignee_id is not null;

-- 3. Bridge table mapping accepted external task assignments to the assignee's workspace
create table if not exists public.work_task_shares (
  task_id uuid not null references public.work_tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  accepted_at timestamptz not null default clock_timestamp(),
  primary key (task_id, user_id)
);

create index if not exists work_task_shares_workspace_idx
  on public.work_task_shares (workspace_id, user_id);

alter table public.work_task_shares enable row level security;

drop policy if exists require_verified_mfa on public.work_task_shares;
create policy require_verified_mfa on public.work_task_shares as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists work_task_shares_select on public.work_task_shares;
create policy work_task_shares_select on public.work_task_shares
  for select to authenticated
  using (user_id = auth.uid());

revoke all on table public.work_task_shares from public, anon, authenticated;
grant select on table public.work_task_shares to authenticated;
grant all on table public.work_task_shares to service_role;

-- 4. Extend social_invitations and notifications constraints for task_assignment handshake
alter table public.social_invitations
  drop constraint if exists social_invitations_kind_check;

alter table public.social_invitations
  add constraint social_invitations_kind_check
  check (kind in ('connection', 'collection', 'focus_room', 'team', 'task_assignment'));

alter table public.notifications
  drop constraint if exists notifications_kind_check;

alter table public.notifications
  add constraint notifications_kind_check
  check (kind in ('invitation_received', 'invitation_accepted', 'task_assigned', 'task_status_changed', 'focus_room_invite', 'system'));

-- 5. Internal authorization helpers for collaborative projects and tasks
create or replace function private.can_access_work_project(
  p_project_id uuid,
  p_wid uuid,
  p_uid uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select exists (
    select 1
    from public.work_projects p
    left join public.teams tm on tm.id = p.team_id and tm.archived_at is null
    where p.id = p_project_id
      and (
        (p.workspace_id = p_wid and p.user_id = p_uid)
        or (p.team_id is not null and tm.id is not null and private.is_team_member(p.team_id, p_uid))
      )
  );
$$;
revoke all on function private.can_access_work_project(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function private.can_access_work_task(
  p_task_id uuid,
  p_wid uuid,
  p_uid uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select exists (
    select 1
    from public.work_tasks t
    left join public.work_projects p on p.id = t.project_id
    left join public.teams tm on tm.id = p.team_id and tm.archived_at is null
    where t.id = p_task_id
      and t.deleted_at is null
      and (
        (t.workspace_id = p_wid and t.user_id = p_uid)
        or (p.team_id is not null and tm.id is not null and private.is_team_member(p.team_id, p_uid))
        or (
          t.assignee_id = p_uid
          and t.assignment_status = 'accepted'
          and (
            exists (
              select 1 from public.work_task_shares wts
              where wts.task_id = t.id and wts.user_id = p_uid and wts.workspace_id = p_wid
            )
            or not exists (
              select 1 from public.work_task_shares wts
              where wts.task_id = t.id and wts.user_id = p_uid
            )
          )
        )
      )
  );
$$;
revoke all on function private.can_access_work_task(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function private.can_assign_work_user(
  p_actor_id uuid,
  p_assignee_id uuid,
  p_team_id uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select
    p_assignee_id is not null
    and (
      p_assignee_id = p_actor_id
      or (p_team_id is not null and private.is_team_member(p_team_id, p_assignee_id))
      or private.are_connected(p_actor_id, p_assignee_id)
      or exists (
        select 1
        from public.team_members m1
        join public.team_members m2 on m2.team_id = m1.team_id
        join public.teams t on t.id = m1.team_id and t.archived_at is null
        where m1.user_id = p_actor_id and m2.user_id = p_assignee_id
      )
    );
$$;
revoke all on function private.can_assign_work_user(uuid, uuid, uuid) from public, anon, authenticated;

--Update RLS select policies on work_projects and work_tasks so team members and assignees can read rows
drop policy if exists work_owner on public.work_projects;
create policy work_owner on public.work_projects
  for select to authenticated
  using (
    (user_id = auth.uid() and exists (select 1 from public.workspaces w where w.id = workspace_id and w.user_id = auth.uid() and w.archived_at is null))
    or (team_id is not null and private.is_team_member(team_id, auth.uid()))
  );

drop policy if exists work_owner on public.work_tasks;
create policy work_owner on public.work_tasks
  for select to authenticated
  using (
    (user_id = auth.uid() and exists (select 1 from public.workspaces w where w.id = workspace_id and w.user_id = auth.uid() and w.archived_at is null))
    or (assignee_id = auth.uid() and assignment_status in ('pending', 'accepted'))
    or (project_id is not null and exists (select 1 from public.work_projects p where p.id = project_id and p.team_id is not null and private.is_team_member(p.team_id, auth.uid())))
  );

-- 6. JSON enrichment functions for work_blocks, work_projects, and work_tasks
create or replace function public.work_block_data(b public.work_blocks)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  select to_jsonb(b) || jsonb_build_object(
    'task_title', t.title,
    'task_status', case
      when cardinality(b.subtask_ids) > 0 and exists (
        select 1 from jsonb_array_elements(coalesce(t.checklist, '[]'::jsonb)) c
        where c->>'id' = any(b.subtask_ids)
      ) then
        case
          when not exists (
            select 1 from jsonb_array_elements(t.checklist) c
            where c->>'id' = any(b.subtask_ids) and not (c->>'done')::boolean
          ) then 'done'
          else 'todo'
        end
      else t.status
    end,
    'project_id', t.project_id,
    'subtask_titles', coalesce((
      select jsonb_agg(c->>'title' order by n)
      from jsonb_array_elements(coalesce(t.checklist, '[]'::jsonb)) with ordinality as items(c, n)
      where c->>'id' = any(b.subtask_ids)
    ), '[]'::jsonb)
  )
  from (select 1) dummy
  left join public.work_tasks t on t.id = b.task_id
$$;
revoke all on function public.work_block_data(public.work_blocks) from public, anon, authenticated;

create or replace function public.work_project_data(p public.work_projects)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  select to_jsonb(p) || jsonb_build_object(
    'team_id', p.team_id,
    'team_name', tm.name,
    'team_tone', tm.avatar_tone,
    'is_shared', (p.team_id is not null and tm.id is not null),
    'is_owner', (p.user_id = auth.uid())
  )
  from (select 1) dummy
  left join public.teams tm on tm.id = p.team_id and tm.archived_at is null
$$;
revoke all on function public.work_project_data(public.work_projects) from public, anon, authenticated;

create or replace function public.work_task_data(t public.work_tasks, wid uuid)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  select to_jsonb(t) || jsonb_build_object(
    'scheduled_blocks', coalesce((
      select jsonb_agg(public.work_block_data(b) order by b.starts_at, b.id)
      from public.work_blocks b
      where b.task_id = t.id
        and b.workspace_id = wid
        and b.user_id = auth.uid()
        and b.deleted_at is null
    ), '[]'::jsonb),
    'assignee_id', t.assignee_id,
    'assignee_username', ap.username,
    'assignee_name', coalesce(ap.display_name, ''),
    'assignee_tone', coalesce(ap.avatar_tone, 'slate'),
    'assigned_by', t.assigned_by,
    'assigned_by_username', bp.username,
    'assigned_by_name', coalesce(bp.display_name, ''),
    'owner_username', op.username,
    'owner_name', coalesce(op.display_name, ''),
    'assignment_status', coalesce(t.assignment_status, 'none'),
    'is_owner', (t.user_id = auth.uid()),
    'team_id', wp.team_id,
    'team_name', tm.name
  )
  from (select 1) dummy
  left join public.profiles ap on ap.id = t.assignee_id
  left join public.profiles bp on bp.id = t.assigned_by
  left join public.profiles op on op.id = t.user_id
  left join public.work_projects wp on wp.id = t.project_id
  left join public.teams tm on tm.id = wp.team_id and tm.archived_at is null
$$;
revoke all on function public.work_task_data(public.work_tasks, uuid) from public, anon, authenticated;

-- 7. Collaborative work_mutate (supports team projects, @username assignment, and handshake/notifications)
create or replace function public.work_mutate(
  wid uuid,
  entity text,
  operation text,
  rid uuid,
  payload jsonb,
  expected_version integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  t text;
  old_row jsonb;
  changes jsonb;
  answer jsonb;
  pid uuid;
  tid uuid;
  tm_id uuid;
  project_team_id uuid;
  next_assignee uuid;
  old_assignee uuid;
  next_assign_status text;
  next_assigned_by uuid;
  next_assigned_at timestamptz;
  inv_id uuid;
  actor_username text;
  actor_name text;
  item jsonb;
  steps text[];
  saved_project public.work_projects;
  saved_task public.work_tasks;
begin
  if uid is null then
    raise exception 'WORK_ACCESS_DENIED' using errcode = '42501';
  end if;

  perform 1 from public.workspaces where id = wid and user_id = uid and archived_at is null for update;
  if not found then
    raise exception 'WORK_ACCESS_DENIED' using errcode = '42501';
  end if;

  t := case entity when 'project' then 'work_projects' when 'task' then 'work_tasks' when 'block' then 'work_blocks' end;
  if t is null or rid is null or operation is null or operation not in ('create', 'update', 'move', 'restore', 'purge') or payload is null or jsonb_typeof(payload) <> 'object' then
    raise exception 'INVALID_WORK_INPUT';
  end if;
  if entity = 'project' and operation not in ('create', 'update') then
    raise exception 'INVALID_WORK_INPUT';
  end if;

  if exists (
    select 1 from jsonb_object_keys(payload) k
    where k <> all (
      case entity
        when 'project' then array['name', 'archived', 'team_id']
        when 'task' then array['title', 'description', 'status', 'priority', 'project_id', 'due_on', 'estimate_minutes', 'checklist', 'assignee_id']
        else array['task_id', 'title', 'starts_at', 'ends_at', 'timezone', 'subtask_ids']
      end
    )
  ) then
    raise exception 'INVALID_WORK_INPUT';
  end if;

  execute format('select to_jsonb(r) from public.%I r where id = $1 for update', t) into old_row using rid;

  if old_row is not null then
    if entity = 'project' then
      if not (
        (old_row->>'workspace_id' = wid::text and old_row->>'user_id' = uid::text)
        or (old_row->>'team_id' is not null and private.team_member_role((old_row->>'team_id')::uuid, uid) in ('owner', 'admin', 'member'))
      ) then
        raise exception 'WORK_ACCESS_DENIED' using errcode = '42501';
      end if;
    elsif entity = 'task' then
      if operation in ('move', 'restore', 'purge') then
        if not (
          (old_row->>'workspace_id' = wid::text and old_row->>'user_id' = uid::text)
          or (old_row->>'project_id' is not null and exists (
            select 1 from public.work_projects wp
            where wp.id = (old_row->>'project_id')::uuid
              and wp.team_id is not null
              and private.team_member_role(wp.team_id, uid) in ('owner', 'admin', 'member')
          ))
        ) then
          raise exception 'WORK_ACCESS_DENIED' using errcode = '42501';
        end if;
      else
        if not (
          (old_row->>'workspace_id' = wid::text and old_row->>'user_id' = uid::text)
          or private.can_access_work_task(rid, wid, uid)
        ) then
          raise exception 'WORK_ACCESS_DENIED' using errcode = '42501';
        end if;
      end if;
    else
      if old_row->>'workspace_id' <> wid::text or old_row->>'user_id' <> uid::text then
        raise exception 'WORK_ACCESS_DENIED' using errcode = '42501';
      end if;
    end if;
  end if;

  if operation = 'create' and old_row is not null then
    if old_row->>'deleted_at' is not null then
      raise exception 'WORK_CONFLICT';
    end if;
    return old_row;
  elsif operation <> 'create' then
    if old_row is null then
      raise exception 'WORK_UNAVAILABLE';
    end if;
    if expected_version is null or expected_version <> (old_row->>'version')::integer then
      raise exception 'WORK_CONFLICT';
    end if;
  end if;

  if operation in ('move', 'restore', 'purge') then
    if operation = 'move' and old_row->>'deleted_at' is not null then
      raise exception 'WORK_CONFLICT';
    end if;
    if operation <> 'move' and old_row->>'deleted_at' is null then
      raise exception 'WORK_CONFLICT';
    end if;
    if operation = 'restore' and (old_row->>'deleted_at')::timestamptz <= clock_timestamp() - interval '30 days' then
      raise exception 'TRASH_EXPIRED';
    end if;
    if operation = 'purge' then
      execute format('delete from public.%I where id = $1', t) using rid;
      return old_row;
    end if;
    execute format('update public.%I set deleted_at = $2, version = version + 1 where id = $1 returning to_jsonb(%I.*)', t, t)
      into answer
      using rid, case when operation = 'move' then clock_timestamp() else null::timestamptz end;
    return answer;
  end if;

  if old_row->>'deleted_at' is not null then
    raise exception 'WORK_UNAVAILABLE';
  end if;

  changes := coalesce(old_row, '{}'::jsonb) || payload;

  if entity = 'project' then
    if coalesce(length(btrim(changes->>'name')), 0) not between 1 and 100 then
      raise exception 'INVALID_WORK_INPUT';
    end if;
    tm_id := nullif(changes->>'team_id', '')::uuid;
    if tm_id is not null then
      if not exists (select 1 from public.teams where id = tm_id and archived_at is null)
         or coalesce(private.team_member_role(tm_id, uid), 'guest') = 'guest' then
        raise exception 'WORK_ACCESS_DENIED' using errcode = '42501';
      end if;
    end if;
    if operation = 'create' then
      insert into public.work_projects (id, workspace_id, user_id, name, team_id)
      values (rid, wid, uid, btrim(changes->>'name'), tm_id)
      returning * into saved_project;
    else
      update public.work_projects
      set
        name = btrim(changes->>'name'),
        archived = coalesce((changes->>'archived')::boolean, false),
        team_id = tm_id,
        version = version + 1
      where id = rid
      returning * into saved_project;
    end if;
    return public.work_project_data(saved_project);

  elsif entity = 'task' then
    pid := nullif(changes->>'project_id', '')::uuid;
    project_team_id := null;
    if pid is not null then
      if not private.can_access_work_project(pid, wid, uid) then
        raise exception 'INVALID_WORK_PROJECT';
      end if;
      select team_id into project_team_id from public.work_projects where id = pid;
      if (operation = 'create' or pid::text is distinct from old_row->>'project_id')
         and exists (select 1 from public.work_projects where id = pid and archived) then
        raise exception 'WORK_PROJECT_ARCHIVED';
      end if;
    end if;

    changes := jsonb_build_object(
      'description', '',
      'status', 'todo',
      'priority', 'none',
      'estimate_minutes', 30,
      'checklist', '[]'::jsonb
    ) || changes;

    if coalesce(length(btrim(changes->>'title')), 0) not between 1 and 180
       or changes->>'description' is null or length(changes->>'description') > 20000
       or changes->>'status' is null or changes->>'priority' is null or changes->>'estimate_minutes' is null
       or changes->'checklist' is null or jsonb_typeof(changes->'checklist') <> 'array'
       or jsonb_array_length(changes->'checklist') > 50 then
      raise exception 'INVALID_WORK_INPUT';
    end if;

    for item in select value from jsonb_array_elements(changes->'checklist') loop
      if jsonb_typeof(item) <> 'object'
         or coalesce(length(item->>'id'), 0) not between 1 and 80
         or coalesce(length(btrim(item->>'title')), 0) not between 1 and 180
         or jsonb_typeof(item->'done') is distinct from 'boolean'
         or exists (select 1 from jsonb_object_keys(item) k where k not in ('id', 'title', 'done')) then
        raise exception 'INVALID_WORK_CHECKLIST';
      end if;
    end loop;

    if (select count(distinct value->>'id') from jsonb_array_elements(changes->'checklist')) <> jsonb_array_length(changes->'checklist') then
      raise exception 'INVALID_WORK_CHECKLIST';
    end if;

    -- Resolve @username assignment & handshake state
    old_assignee := nullif(old_row->>'assignee_id', '')::uuid;
    if payload ? 'assignee_id' then
      next_assignee := nullif(payload->>'assignee_id', '')::uuid;
    else
      next_assignee := old_assignee;
    end if;

    if next_assignee is null then
      next_assign_status := 'none';
      next_assigned_by := null;
      next_assigned_at := null;
    elsif next_assignee is not distinct from old_assignee and old_row is not null then
      next_assign_status := coalesce(old_row->>'assignment_status', 'accepted');
      next_assigned_by := coalesce(nullif(old_row->>'assigned_by', '')::uuid, uid);
      next_assigned_at := coalesce(nullif(old_row->>'assigned_at', '')::timestamptz, clock_timestamp());
      -- Upgrading a project into a team project where the pending assignee is already a team member auto-accepts
      if next_assign_status = 'pending' and project_team_id is not null and private.is_team_member(project_team_id, next_assignee) then
        next_assign_status := 'accepted';
      end if;
    else
      if not private.can_assign_work_user(uid, next_assignee, project_team_id) then
        raise exception 'ASSIGNEE_NOT_CONNECTED' using errcode = '42501';
      end if;
      next_assigned_by := uid;
      next_assigned_at := clock_timestamp();
      if next_assignee = uid or (project_team_id is not null and private.is_team_member(project_team_id, next_assignee)) then
        next_assign_status := 'accepted';
      else
        next_assign_status := 'pending';
      end if;
    end if;

    if operation = 'create' then
      insert into public.work_tasks (
        id, workspace_id, user_id, title, description, status, priority,
        project_id, due_on, estimate_minutes, checklist,
        assignee_id, assigned_by, assignment_status, assigned_at
      )
      values (
        rid, wid, uid, btrim(changes->>'title'), changes->>'description', changes->>'status', changes->>'priority',
        pid, nullif(changes->>'due_on', '')::date, (changes->>'estimate_minutes')::integer, changes->'checklist',
        next_assignee, next_assigned_by, next_assign_status, next_assigned_at
      )
      returning * into saved_task;
    else
      update public.work_tasks
      set
        title = btrim(changes->>'title'),
        description = changes->>'description',
        status = changes->>'status',
        priority = changes->>'priority',
        project_id = pid,
        due_on = nullif(changes->>'due_on', '')::date,
        estimate_minutes = (changes->>'estimate_minutes')::integer,
        checklist = changes->'checklist',
        assignee_id = next_assignee,
        assigned_by = next_assigned_by,
        assignment_status = next_assign_status,
        assigned_at = next_assigned_at,
        version = version + 1,
        updated_at = clock_timestamp()
      where id = rid
      returning * into saved_task;
    end if;

    -- Handle invitation & notification side-effects when assignee changes
    if next_assignee is distinct from old_assignee then
      update public.social_invitations
      set status = 'revoked', responded_at = clock_timestamp()
      where kind = 'task_assignment' and target_id = rid and status = 'pending';

      if next_assignee is not null and next_assignee <> uid then
        perform private.ensure_profile_rows(uid);
        select username, display_name into actor_username, actor_name from public.profiles where id = uid;

        if next_assign_status = 'accepted' then
          -- Senaryo A: Shared Team Project -> instant assignment notification
          insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
          values (
            next_assignee, 'task_assigned', uid, 'work_task', rid,
            jsonb_build_object(
              'task_id', rid,
              'title', saved_task.title,
              'project_id', pid,
              'team_id', project_team_id,
              'actor_username', actor_username,
              'actor_name', coalesce(actor_name, ''),
              'requires_approval', false
            )
          );
        else
          -- Senaryo B: Personal / Cross-Workspace Connection -> approval handshake invitation
          insert into public.social_invitations (kind, target_id, module, role, sender_id, recipient_id, metadata)
          values (
            'task_assignment', rid, 'tasks', 'editor', uid, next_assignee,
            jsonb_build_object(
              'task_id', rid,
              'task_title', saved_task.title,
              'sender_username', actor_username,
              'sender_name', coalesce(actor_name, '')
            )
          )
          on conflict do nothing
          returning id into inv_id;

          insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
          values (
            next_assignee, 'task_assigned', uid, 'social_invitation', coalesce(inv_id, rid),
            jsonb_build_object(
              'invitation_kind', 'task_assignment',
              'invitation_id', inv_id,
              'task_id', rid,
              'title', saved_task.title,
              'actor_username', actor_username,
              'actor_name', coalesce(actor_name, ''),
              'requires_approval', true
            )
          );
        end if;
      end if;
    end if;

    -- Notify task creator when a collaborator/assignee changes task status to done
    if operation = 'update'
       and saved_task.user_id <> uid
       and saved_task.status = 'done'
       and (old_row->>'status') is distinct from 'done' then
      perform private.ensure_profile_rows(uid);
      select username, display_name into actor_username, actor_name from public.profiles where id = uid;
      insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
      values (
        saved_task.user_id, 'task_status_changed', uid, 'work_task', rid,
        jsonb_build_object(
          'task_id', rid,
          'title', saved_task.title,
          'status', saved_task.status,
          'actor_username', actor_username,
          'actor_name', coalesce(actor_name, '')
        )
      );
    end if;

    return public.work_task_data(saved_task, wid);

  else
    tid := nullif(changes->>'task_id', '')::uuid;
    if tid is not null and not private.can_access_work_task(tid, wid, uid) then
      raise exception 'INVALID_WORK_TASK';
    end if;
    if jsonb_typeof(coalesce(changes->'subtask_ids', '[]'::jsonb)) <> 'array' then
      raise exception 'INVALID_WORK_SUBTASK';
    end if;
    select coalesce(array_agg(value #>> '{}'), '{}'::text[])
      into steps
      from jsonb_array_elements(coalesce(changes->'subtask_ids', '[]'::jsonb));

    if not (payload ? 'subtask_ids') then
      steps := array(
        select x from unnest(steps) x
        where exists (
          select 1 from public.work_tasks tk, jsonb_array_elements(tk.checklist) c
          where tk.id = tid and c->>'id' = x
        )
      );
    end if;

    if cardinality(steps) > 50
       or (select count(distinct x) from unnest(steps) x) <> cardinality(steps)
       or (tid is null and cardinality(steps) > 0)
       or exists (
         select 1 from unnest(steps) x
         where not exists (
           select 1 from public.work_tasks tk, jsonb_array_elements(tk.checklist) c
           where tk.id = tid and c->>'id' = x
         )
       ) then
      raise exception 'INVALID_WORK_SUBTASK';
    end if;

    if not exists (select 1 from pg_timezone_names where name = coalesce(changes->>'timezone', 'UTC')) then
      raise exception 'INVALID_WORK_TIMEZONE';
    end if;
    if changes->>'starts_at' is null or changes->>'ends_at' is null
       or (tid is null and coalesce(length(btrim(changes->>'title')), 0) not between 1 and 180) then
      raise exception 'INVALID_WORK_INPUT';
    end if;

    if operation = 'create' then
      insert into public.work_blocks (id, workspace_id, user_id, task_id, title, starts_at, ends_at, timezone, subtask_ids)
      values (
        rid, wid, uid, tid, coalesce(btrim(changes->>'title'), ''),
        (changes->>'starts_at')::timestamptz, (changes->>'ends_at')::timestamptz,
        coalesce(changes->>'timezone', 'UTC'), steps
      )
      returning to_jsonb(work_blocks.*) into answer;
    else
      update public.work_blocks
      set
        task_id = tid,
        title = coalesce(btrim(changes->>'title'), ''),
        starts_at = (changes->>'starts_at')::timestamptz,
        ends_at = (changes->>'ends_at')::timestamptz,
        timezone = coalesce(changes->>'timezone', 'UTC'),
        subtask_ids = steps,
        version = version + 1
      where id = rid
      returning to_jsonb(work_blocks.*) into answer;
    end if;
  end if;

  return answer;
exception
  when invalid_text_representation or datetime_field_overflow or check_violation or not_null_violation then
    raise exception 'INVALID_WORK_INPUT';
end;
$$;
revoke all on function public.work_mutate(uuid, text, text, uuid, jsonb, integer) from public, anon, authenticated;
grant execute on function public.work_mutate(uuid, text, text, uuid, jsonb, integer) to authenticated;

-- 8. Collaborative work_load (returns projects, tasks, teams, and assignable @username collaborators)
create or replace function public.work_load(
  wid uuid,
  selected_project uuid default null,
  after_created timestamptz default null,
  after_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  answer jsonb;
begin
  if uid is null or not exists (select 1 from public.workspaces where id = wid and user_id = uid and archived_at is null) then
    raise exception 'WORK_ACCESS_DENIED' using errcode = '42501';
  end if;
  if (after_created is null) <> (after_id is null) then
    raise exception 'INVALID_WORK_CURSOR';
  end if;

  with accessible_projects as materialized (
    select p.*
    from public.work_projects p
    left join public.teams tm on tm.id = p.team_id and tm.archived_at is null
    where (p.workspace_id = wid and p.user_id = uid)
       or (p.team_id is not null and tm.id is not null and private.is_team_member(p.team_id, uid))
  ),
  filtered as materialized (
    select t.*
    from public.work_tasks t
    where t.deleted_at is null
      and (
        (t.workspace_id = wid and t.user_id = uid)
        or (t.project_id in (select ap.id from accessible_projects ap where ap.team_id is not null))
        or (
          t.assignee_id = uid
          and t.assignment_status = 'accepted'
          and (
            exists (
              select 1 from public.work_task_shares wts
              where wts.task_id = t.id and wts.user_id = uid and wts.workspace_id = wid
            )
            or not exists (
              select 1 from public.work_task_shares wts
              where wts.task_id = t.id and wts.user_id = uid
            )
          )
        )
      )
      and (
        selected_project is null
        or t.project_id = selected_project
        or (selected_project = '00000000-0000-0000-0000-000000000000'::uuid and t.project_id is null)
      )
  ),
  page as (
    select * from filtered
    where after_created is null or (created_at, id) < (after_created, after_id)
    order by created_at desc, id desc
    limit 101
  ),
  shown as (
    select * from page
    order by created_at desc, id desc
    limit 100
  ),
  collab_ids as (
    select uid as user_id
    union
    select case when c.user_a = uid then c.user_b else c.user_a end as user_id
    from public.user_connections c
    where c.user_a = uid or c.user_b = uid
    union
    select tm2.user_id
    from public.team_members tm1
    join public.teams t on t.id = tm1.team_id and t.archived_at is null
    join public.team_members tm2 on tm2.team_id = tm1.team_id
    where tm1.user_id = uid
  )
  select jsonb_build_object(
    'projects', coalesce((
      select jsonb_agg(public.work_project_data(p) order by p.archived, (p.team_id is not null) desc, p.created_at)
      from accessible_projects p
    ), '[]'::jsonb),
    'tasks', jsonb_build_object(
      'items', coalesce((
        select jsonb_agg(public.work_task_data(s, wid) order by s.created_at desc, s.id desc)
        from shown s
      ), '[]'::jsonb),
      'total', (select count(*) from filtered),
      'counts', (
        select jsonb_build_object(
          'todo', count(*) filter (where status = 'todo'),
          'doing', count(*) filter (where status = 'doing'),
          'done', count(*) filter (where status = 'done'),
          'assigned_to_me', count(*) filter (where assignee_id = uid and assignment_status = 'accepted'),
          'assigned_by_me', count(*) filter (where assigned_by = uid and assignee_id is not null and assignee_id <> uid)
        )
        from filtered
      ),
      'has_more', (select count(*) > 100 from page),
      'cursor', (
        select jsonb_build_object('id', id, 'created_at', created_at)
        from shown
        order by created_at, id
        limit 1
      )
    ),
    'teams', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'avatar_tone', t.avatar_tone,
        'my_role', tm.role
      ) order by t.created_at desc)
      from public.teams t
      join public.team_members tm on tm.team_id = t.id and tm.user_id = uid
      where t.archived_at is null and tm.role <> 'guest'
    ), '[]'::jsonb),
    'collaborators', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', cid.user_id,
        'username', p.username,
        'display_name', coalesce(p.display_name, ''),
        'avatar_tone', coalesce(p.avatar_tone, 'slate'),
        'is_self', (cid.user_id = uid),
        'team_ids', coalesce((
          select jsonb_agg(tm.team_id)
          from public.team_members tm
          join public.teams t on t.id = tm.team_id and t.archived_at is null
          where tm.user_id = cid.user_id
        ), '[]'::jsonb)
      ) order by (cid.user_id = uid) desc, coalesce(p.username, p.display_name, ''))
      from collab_ids cid
      left join public.profiles p on p.id = cid.user_id
    ), '[]'::jsonb)
  ) into answer;

  return answer;
end;
$$;
revoke all on function public.work_load(uuid, uuid, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.work_load(uuid, uuid, timestamptz, uuid) to authenticated;

-- 9. Collaborative work_task & work_calendar & work_project_delete
create or replace function public.work_task(wid uuid, tid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select public.work_task_data(t, wid)
  from public.work_tasks t
  where exists (select 1 from public.workspaces w where w.id = wid and w.user_id = auth.uid() and w.archived_at is null)
    and t.id = tid
    and t.deleted_at is null
    and private.can_access_work_task(t.id, wid, auth.uid())
$$;
revoke all on function public.work_task(uuid, uuid) from public, anon, authenticated;
grant execute on function public.work_task(uuid, uuid) to authenticated;

create or replace function public.work_calendar(
  wid uuid,
  range_start timestamptz,
  range_end timestamptz,
  selected_project uuid default null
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
  if uid is null or not exists (select 1 from public.workspaces where id = wid and user_id = uid and archived_at is null) then
    raise exception 'WORK_ACCESS_DENIED' using errcode = '42501';
  end if;
  if range_start is null or range_end is null or not isfinite(range_start) or not isfinite(range_end) or range_end <= range_start or range_end > range_start + interval '63 days' then
    raise exception 'INVALID_WORK_RANGE';
  end if;

  return jsonb_build_object(
    'blocks', coalesce((
      select jsonb_agg(public.work_block_data(b) order by b.starts_at, b.id)
      from public.work_blocks b
      left join public.work_tasks t on t.id = b.task_id
      where b.workspace_id = wid
        and b.user_id = uid
        and b.deleted_at is null
        and (b.task_id is null or t.deleted_at is null)
        and b.starts_at < range_end
        and b.ends_at > range_start
        and (
          selected_project is null
          or t.project_id = selected_project
          or (selected_project = '00000000-0000-0000-0000-000000000000'::uuid and t.project_id is null)
        )
    ), '[]'::jsonb),
    'deadlines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id,
        'title', t.title,
        'due_on', t.due_on,
        'status', t.status,
        'assignee_id', t.assignee_id,
        'assignee_username', ap.username
      ))
      from public.work_tasks t
      left join public.profiles ap on ap.id = t.assignee_id
      where t.deleted_at is null
        and t.due_on >= range_start::date
        and t.due_on <= range_end::date
        and private.can_access_work_task(t.id, wid, uid)
        and (
          selected_project is null
          or t.project_id = selected_project
          or (selected_project = '00000000-0000-0000-0000-000000000000'::uuid and t.project_id is null)
        )
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.work_calendar(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.work_calendar(uuid, timestamptz, timestamptz, uuid) to authenticated;

create or replace function public.work_project_delete(
  wid uuid,
  pid uuid,
  expected_version integer
)
returns boolean
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  proj public.work_projects;
begin
  perform 1 from public.workspaces where id = wid and user_id = uid and archived_at is null for update;
  if not found then
    raise exception 'WORK_ACCESS_DENIED' using errcode = '42501';
  end if;

  select * into proj from public.work_projects where id = pid for update;
  if not found then
    raise exception 'WORK_CONFLICT';
  end if;

  if not (
    (proj.workspace_id = wid and proj.user_id = uid)
    or (proj.team_id is not null and private.team_member_role(proj.team_id, uid) in ('owner', 'admin'))
  ) then
    raise exception 'WORK_ACCESS_DENIED' using errcode = '42501';
  end if;

  if proj.version <> expected_version then
    raise exception 'WORK_CONFLICT';
  end if;

  update public.work_tasks
  set project_id = null, version = version + 1, updated_at = clock_timestamp()
  where project_id = pid;

  delete from public.work_projects where id = pid;
  return true;
end;
$$;
revoke all on function public.work_project_delete(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.work_project_delete(uuid, uuid, integer) to authenticated;

-- 10. Include shared team tasks and accepted assigned tasks in global workspace search
create or replace function public.workspace_search_documents(wid uuid)
returns table(module text, record_id uuid, child_id text, title text, body text, meta jsonb, created_at timestamptz)
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  with bound as materialized (
    select b.module, b.collection_id
    from public.workspace_module_bindings b
    join public.workspaces w on w.id = b.workspace_id
    join public.module_collections c on c.id = b.collection_id and c.module = b.module
    where w.id = wid
      and w.user_id = auth.uid()
      and w.archived_at is null
      and b.module = any(w.active_modules)
      and b.module <> 'secure'
      and public.collection_access(b.collection_id)
  ), docs as (
    select 'detailed'::text module, r.id record_id, null::text child_id, r.title,
      r.description body, '{}'::jsonb meta, r.created_at
      from public.todos r join bound b on b.module = 'detailed' and r.collection_id = b.collection_id and r.deleted_at is null
    union all select 'quick', r.id, null, left(r.content, 100), r.content, '{}', r.created_at
      from public.quick_notes r join bound b on b.module = 'quick' and r.collection_id = b.collection_id and r.deleted_at is null
    union all select 'plans', r.id, null, r.title, r.reason, jsonb_build_object('period', r.period, 'date', r.period_date), r.created_at
      from public.plans r join bound b on b.module = 'plans' and r.collection_id = b.collection_id and r.deleted_at is null
    union all select 'code', r.id, null, r.title, '', '{}', r.created_at
      from public.code_snippets r join bound b on b.module = 'code' and r.collection_id = b.collection_id and r.deleted_at is null
    union all select 'pomodoro', r.id, null, r.title, '', '{}', r.created_at
      from public.pomo_tasks r join bound b on b.module = 'pomodoro' and r.collection_id = b.collection_id and r.deleted_at is null
    union all select 'periodic', r.id, null, r.title, r.notes, '{}', r.created_at
      from public.periodic_tasks r join bound b on b.module = 'periodic' and r.collection_id = b.collection_id and r.deleted_at is null
    union all select 'activities', r.id, null, r.title, concat_ws(' ', r.subtitle, r.notes), '{}', r.created_at
      from public.activity_items r join bound b on b.module = 'activities' and r.collection_id = b.collection_id and r.deleted_at is null
    union all select 'learning', r.id, null, r.title, '', '{}', r.created_at
      from public.learning_subjects r join bound b on b.module = 'learning' and r.collection_id = b.collection_id and r.deleted_at is null
    union all select 'learning', r.id, x->>'id', concat_ws(' · ', r.title, x->>'title'), '', '{}', r.created_at
      from public.learning_subjects r join bound b on b.module = 'learning' and r.collection_id = b.collection_id and r.deleted_at is null
      cross join lateral jsonb_array_elements(r.topics) x
    union all select 'flashcards', r.id, null, r.title, '', '{}', r.created_at
      from public.flashcard_decks r join bound b on b.module = 'flashcards' and r.collection_id = b.collection_id and r.deleted_at is null
    union all select 'flashcards', r.id, x->>'id', concat_ws(' · ', r.title, x->>'front'), x->>'back', '{}', r.created_at
      from public.flashcard_decks r join bound b on b.module = 'flashcards' and r.collection_id = b.collection_id and r.deleted_at is null
      cross join lateral jsonb_array_elements(r.cards) x
    union all select 'workout', r.id, null, r.title, '', '{}', r.created_at
      from public.workout_routines r join bound b on b.module = 'workout' and r.collection_id = b.collection_id and r.deleted_at is null
    union all select 'workout', r.id, x->>'id', concat_ws(' · ', r.title, x->>'name'), x->>'notes', '{}', r.created_at
      from public.workout_routines r join bound b on b.module = 'workout' and r.collection_id = b.collection_id and r.deleted_at is null
      cross join lateral jsonb_array_elements(r.exercises) x
    union all select 'tasks', r.id, null, r.title, r.description, '{}', r.created_at
      from public.work_tasks r
      join public.workspaces w on w.id = wid
      where w.id = wid
        and w.user_id = auth.uid()
        and w.archived_at is null
        and r.deleted_at is null
        and 'tasks' = any(w.active_modules)
        and private.can_access_work_task(r.id, wid, auth.uid())
  )
  select d.module, d.record_id, d.child_id, public.workspace_search_text(d.title), public.workspace_search_text(d.body), d.meta, d.created_at
  from docs d
$$;
revoke all on function public.workspace_search_documents(uuid) from public, anon, authenticated;

-- 11. Extend respond_social_invitation to handle task_assignment handshake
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
  tk public.work_tasks%rowtype;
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
    if inv.kind = 'task_assignment' and inv.target_id is not null then
      update public.work_tasks
      set assignment_status = 'declined', version = version + 1, updated_at = clock_timestamp()
      where id = inv.target_id and assignee_id = uid;
    end if;
    update public.social_invitations set status = 'declined', responded_at = clock_timestamp() where id = inv.id;
    update public.notifications set read_at = coalesce(read_at, clock_timestamp()) where user_id = uid and (entity_id = inv.id or entity_id = inv.target_id);
    return jsonb_build_object('id', inv.id, 'status', 'declined', 'kind', inv.kind, 'target_id', inv.target_id);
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
    if resolved_wid is null then
      raise exception 'WORKSPACE_ACCESS_DENIED' using errcode = '42501';
    end if;
    perform public.ensure_module_bindings(resolved_wid);
    select * into col from public.module_collections where id = inv.target_id for update;
    if col.id is null then
      raise exception 'INVITE_INVALID' using errcode = 'P0002';
    end if;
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

  elsif inv.kind = 'team' then
    select * into tm from public.teams where id = inv.target_id and archived_at is null for update;
    if tm.id is null then
      raise exception 'TEAM_NOT_FOUND' using errcode = 'P0002';
    end if;
    perform private.ensure_profile_rows(uid);
    insert into public.team_members (team_id, user_id, role)
    values (tm.id, uid, case when inv.role in ('admin', 'member') then inv.role else 'member' end)
    on conflict do nothing;

  elsif inv.kind = 'task_assignment' then
    if p_target_workspace_id is not null then
      select id into resolved_wid from public.workspaces
      where id = p_target_workspace_id and user_id = uid and archived_at is null;
    else
      select id into resolved_wid from public.workspaces
      where user_id = uid and archived_at is null
      order by is_default desc, created_at asc limit 1;
    end if;
    if resolved_wid is null then
      raise exception 'WORKSPACE_ACCESS_DENIED' using errcode = '42501';
    end if;
    select * into tk from public.work_tasks where id = inv.target_id and deleted_at is null for update;
    if tk.id is null then
      raise exception 'INVITE_INVALID' using errcode = 'P0002';
    end if;
    update public.work_tasks
    set assignment_status = 'accepted', version = version + 1, updated_at = clock_timestamp()
    where id = tk.id and assignee_id = uid;

    insert into public.work_task_shares (task_id, user_id, workspace_id, accepted_at)
    values (tk.id, uid, resolved_wid, clock_timestamp())
    on conflict (task_id, user_id) do update
      set workspace_id = excluded.workspace_id, accepted_at = clock_timestamp();

    update public.workspaces
    set active_modules = array(select distinct unnest(active_modules || array['tasks']))
    where id = resolved_wid;
  end if;

  update public.social_invitations set status = 'accepted', responded_at = clock_timestamp() where id = inv.id;
  update public.notifications set read_at = coalesce(read_at, clock_timestamp()) where user_id = uid and (entity_id = inv.id or entity_id = inv.target_id);

  perform private.ensure_profile_rows(uid);
  select username, display_name into actor_username, actor_name from public.profiles where id = uid;

  insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
  values (
    inv.sender_id, 'invitation_accepted', uid,
    case when inv.kind = 'task_assignment' then 'work_task' else 'social_invitation' end,
    case when inv.kind = 'task_assignment' then inv.target_id else inv.id end,
    jsonb_build_object(
      'invitation_kind', inv.kind,
      'module', inv.module,
      'task_id', case when inv.kind = 'task_assignment' then inv.target_id else null end,
      'title', inv.metadata->>'task_title',
      'actor_username', actor_username,
      'actor_name', coalesce(actor_name, '')
    )
  );

  return jsonb_build_object(
    'id', inv.id,
    'status', 'accepted',
    'kind', inv.kind,
    'workspace_id', resolved_wid,
    'module', inv.module,
    'target_id', inv.target_id
  );
end;
$$;
revoke all on function public.respond_social_invitation(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.respond_social_invitation(uuid, text, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;

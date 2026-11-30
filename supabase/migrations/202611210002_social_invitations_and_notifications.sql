-- Phase 2: Bidirectional connections, unified social invitations, in-app notifications,
-- and @username direct tab sharing on top of existing module_collections.
-- Apply after 202611210001_user_profiles_identity.sql and tab_sharing_permissions.sql.
begin;

-- 1. Bidirectional user connections (canonical ordering user_a < user_b)
create table if not exists public.user_connections (
  user_a uuid not null references auth.users(id) on delete cascade,
  user_b uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_a, user_b),
  constraint user_connections_canonical check (user_a < user_b)
);

create index if not exists user_connections_user_b_idx on public.user_connections (user_b, user_a);

alter table public.user_connections enable row level security;

drop policy if exists require_verified_mfa on public.user_connections;
create policy require_verified_mfa on public.user_connections as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists user_connections_participant_select on public.user_connections;
create policy user_connections_participant_select on public.user_connections
  for select to authenticated
  using (user_a = auth.uid() or user_b = auth.uid());

revoke all on table public.user_connections from public, anon, authenticated;
grant select on table public.user_connections to authenticated;
grant all on table public.user_connections to service_role;

-- 2. Unified invitations table (connections, tab sharing, focus rooms, teams)
create table if not exists public.social_invitations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('connection', 'collection', 'focus_room', 'team')),
  target_id uuid,
  module text,
  role text not null default 'viewer' check (role in ('viewer', 'editor', 'member', 'admin', 'participant')),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'expired', 'revoked')),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  expires_at timestamptz not null default clock_timestamp() + interval '7 days',
  created_at timestamptz not null default clock_timestamp(),
  responded_at timestamptz,
  constraint social_invitations_no_self check (sender_id <> recipient_id)
);

create unique index if not exists social_invitations_pending_unique
  on public.social_invitations (
    kind,
    coalesce(target_id, '00000000-0000-0000-0000-000000000000'::uuid),
    sender_id,
    recipient_id
  )
  where status = 'pending';

create index if not exists social_invitations_recipient_idx
  on public.social_invitations (recipient_id, status, created_at desc);

create index if not exists social_invitations_sender_idx
  on public.social_invitations (sender_id, status, created_at desc);

create index if not exists social_invitations_target_idx
  on public.social_invitations (target_id, status)
  where target_id is not null;

alter table public.social_invitations enable row level security;

drop policy if exists require_verified_mfa on public.social_invitations;
create policy require_verified_mfa on public.social_invitations as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists social_invitations_party_select on public.social_invitations;
create policy social_invitations_party_select on public.social_invitations
  for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());

revoke all on table public.social_invitations from public, anon, authenticated;
grant select on table public.social_invitations to authenticated;
grant all on table public.social_invitations to service_role;

-- 3. In-app notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('invitation_received', 'invitation_accepted', 'task_assigned', 'focus_room_invite', 'system')),
  actor_id uuid references auth.users(id) on delete set null,
  entity_type text not null default '',
  entity_id uuid,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  read_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

create index if not exists notifications_user_unread_idx
  on public.notifications (user_id)
  where read_at is null;

alter table public.notifications enable row level security;

drop policy if exists require_verified_mfa on public.notifications;
create policy require_verified_mfa on public.notifications as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

drop policy if exists notifications_owner_select on public.notifications;
create policy notifications_owner_select on public.notifications
  for select to authenticated
  using (user_id = auth.uid());

revoke all on table public.notifications from public, anon, authenticated;
grant select on table public.notifications to authenticated;
grant all on table public.notifications to service_role;

-- 4. Internal authorization helpers for invitations
create or replace function private.are_connected(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_connections
    where user_a = least(a, b) and user_b = greatest(a, b)
  );
$$;
revoke all on function private.are_connected(uuid, uuid) from public, anon, authenticated;

create or replace function private.assert_can_invite(sender uuid, recipient uuid, invite_kind text)
returns void
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  policy text;
begin
  if sender is null or recipient is null or sender = recipient then
    raise exception 'INVALID_INVITE_TARGET' using errcode = '22023';
  end if;

  if not exists (select 1 from auth.users where id = recipient) then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.user_blocks
    where (blocker_id = sender and blocked_id = recipient)
       or (blocker_id = recipient and blocked_id = sender)
  ) then
    raise exception 'USER_BLOCKED' using errcode = '42501';
  end if;

  perform private.ensure_profile_rows(recipient);
  select allow_invites_from into policy from public.user_social_settings where user_id = recipient;

  if policy = 'nobody' then
    raise exception 'INVITES_DISABLED' using errcode = '42501';
  end if;

  if policy = 'connections_only' and invite_kind <> 'connection' and not private.are_connected(sender, recipient) then
    raise exception 'CONNECTIONS_ONLY' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.assert_can_invite(uuid, uuid, text) from public, anon, authenticated;

-- 5. Enrich existing collection_details with @username / avatar_tone and pending direct invites
create or replace function public.collection_details(cid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.collection_member(cid) then
    raise exception 'ACCESS_DENIED';
  end if;

  return jsonb_build_object(
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', m.user_id,
        'role', m.role,
        'label', coalesce(
          nullif(btrim(p.display_name), ''),
          case when p.username is not null then '@' || p.username else null end,
          nullif(split_part(u.email, '@', 1), ''),
          'Member'
        ),
        'username', p.username,
        'avatar_tone', coalesce(p.avatar_tone, 'slate')
      ) order by m.created_at), '[]'::jsonb)
      from public.collection_members m
      join auth.users u on u.id = m.user_id
      left join public.profiles p on p.id = m.user_id
      where m.collection_id = cid
    ),
    'invites', case when public.collection_owner(cid) then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', id,
        'expires_at', expires_at,
        'used_at', used_at,
        'revoked_at', revoked_at,
        'invite_role', invite_role
      ) order by created_at desc), '[]'::jsonb)
      from public.collection_invites
      where collection_id = cid and expires_at > now()
    ) else '[]'::jsonb end,
    'direct_invites', case when public.collection_owner(cid) then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', si.id,
        'recipient_id', si.recipient_id,
        'username', p.username,
        'display_name', coalesce(p.display_name, ''),
        'avatar_tone', coalesce(p.avatar_tone, 'slate'),
        'role', si.role,
        'expires_at', si.expires_at,
        'created_at', si.created_at
      ) order by si.created_at desc), '[]'::jsonb)
      from public.social_invitations si
      left join public.profiles p on p.id = si.recipient_id
      where si.kind = 'collection'
        and si.target_id = cid
        and si.status = 'pending'
        and si.expires_at > clock_timestamp()
    ) else '[]'::jsonb end
  );
end;
$$;
revoke all on function public.collection_details(uuid) from public, anon, authenticated;
grant execute on function public.collection_details(uuid) to authenticated;

-- 6. Invite a user by UUID (resolved via @username search) directly to a shared tab collection
create or replace function public.invite_user_to_collection(
  wid uuid,
  module_id text,
  p_recipient_id uuid,
  invite_role text default 'viewer'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  cid uuid;
  ws_name text;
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

  if invite_role is null or invite_role not in ('viewer', 'editor') then
    raise exception 'INVALID_ROLE' using errcode = '22023';
  end if;

  perform private.assert_can_invite(uid, p_recipient_id, 'collection');
  perform public.ensure_module_bindings(wid);

  select b.collection_id, w.name into cid, ws_name
  from public.workspace_module_bindings b
  join public.workspaces w on w.id = b.workspace_id
  where b.workspace_id = wid and b.module = module_id;

  if cid is null then
    raise exception 'MODULE_NOT_SHAREABLE' using errcode = '22023';
  end if;

  perform 1 from public.module_collections where id = cid for update;
  if not public.collection_owner(cid) then
    raise exception 'OWNER_REQUIRED' using errcode = '42501';
  end if;

  if module_id = 'secure' then
    if to_regprocedure('public.vault_collection_ready(uuid)') is null or not public.vault_collection_ready(cid) then
      raise exception 'VAULT_UPGRADE_REQUIRED' using errcode = 'P0001';
    end if;
  end if;

  if exists (select 1 from public.collection_members where collection_id = cid and user_id = p_recipient_id) then
    raise exception 'ALREADY_MEMBER' using errcode = '23505';
  end if;

  -- Expire any stale pending invite before inserting
  update public.social_invitations
  set status = 'expired'
  where kind = 'collection' and target_id = cid and sender_id = uid and recipient_id = p_recipient_id
    and status = 'pending' and expires_at <= clock_timestamp();

  if exists (
    select 1 from public.social_invitations
    where kind = 'collection' and target_id = cid and sender_id = uid and recipient_id = p_recipient_id
      and status = 'pending'
  ) then
    raise exception 'INVITE_ALREADY_PENDING' using errcode = '23505';
  end if;

  perform private.ensure_profile_rows(uid);
  select username, display_name into sender_username, sender_name from public.profiles where id = uid;

  insert into public.social_invitations (
    kind, target_id, module, role, sender_id, recipient_id, metadata
  ) values (
    'collection', cid, module_id, invite_role, uid, p_recipient_id,
    jsonb_build_object(
      'workspace_name', coalesce(ws_name, ''),
      'module', module_id,
      'role', invite_role,
      'sender_username', sender_username,
      'sender_name', coalesce(sender_name, '')
    )
  )
  returning id into inv_id;

  update public.module_collections set shared = true where id = cid;

  insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
  values (
    p_recipient_id,
    'invitation_received',
    uid,
    'social_invitation',
    inv_id,
    jsonb_build_object(
      'invitation_kind', 'collection',
      'module', module_id,
      'role', invite_role,
      'workspace_name', coalesce(ws_name, ''),
      'actor_username', sender_username,
      'actor_name', coalesce(sender_name, '')
    )
  );

  return jsonb_build_object(
    'id', inv_id,
    'collection_id', cid,
    'module', module_id,
    'role', invite_role,
    'recipient_id', p_recipient_id
  );
end;
$$;
revoke all on function public.invite_user_to_collection(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.invite_user_to_collection(uuid, text, uuid, text) to authenticated;

-- 7. Connection requests
create or replace function public.send_connection_request(p_recipient_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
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

  perform private.assert_can_invite(uid, p_recipient_id, 'connection');

  if private.are_connected(uid, p_recipient_id) then
    raise exception 'ALREADY_CONNECTED' using errcode = '23505';
  end if;

  if exists (
    select 1 from public.social_invitations
    where kind = 'connection' and status = 'pending' and expires_at > clock_timestamp()
      and ((sender_id = uid and recipient_id = p_recipient_id) or (sender_id = p_recipient_id and recipient_id = uid))
  ) then
    raise exception 'INVITE_ALREADY_PENDING' using errcode = '23505';
  end if;

  perform private.ensure_profile_rows(uid);
  select username, display_name into sender_username, sender_name from public.profiles where id = uid;

  insert into public.social_invitations (kind, role, sender_id, recipient_id, metadata)
  values (
    'connection', 'member', uid, p_recipient_id,
    jsonb_build_object('sender_username', sender_username, 'sender_name', coalesce(sender_name, ''))
  )
  returning id into inv_id;

  insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
  values (
    p_recipient_id, 'invitation_received', uid, 'social_invitation', inv_id,
    jsonb_build_object(
      'invitation_kind', 'connection',
      'actor_username', sender_username,
      'actor_name', coalesce(sender_name, '')
    )
  );

  return jsonb_build_object('id', inv_id, 'recipient_id', p_recipient_id);
end;
$$;
revoke all on function public.send_connection_request(uuid) from public, anon, authenticated;
grant execute on function public.send_connection_request(uuid) to authenticated;

-- 8. Respond to a social invitation (accept / decline)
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
    update public.social_invitations
    set status = 'declined', responded_at = clock_timestamp()
    where id = inv.id;

    update public.notifications
    set read_at = coalesce(read_at, clock_timestamp())
    where user_id = uid and entity_id = inv.id;

    return jsonb_build_object('id', inv.id, 'status', 'declined');
  end if;

  -- Accept flow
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

    update public.workspace_module_bindings
    set collection_id = col.id
    where workspace_id = resolved_wid and module = col.module;

    update public.workspaces
    set active_modules = array(select distinct unnest(active_modules || array[col.module]))
    where id = resolved_wid;
  end if;

  update public.social_invitations
  set status = 'accepted', responded_at = clock_timestamp()
  where id = inv.id;

  update public.notifications
  set read_at = coalesce(read_at, clock_timestamp())
  where user_id = uid and entity_id = inv.id;

  perform private.ensure_profile_rows(uid);
  select username, display_name into actor_username, actor_name from public.profiles where id = uid;

  insert into public.notifications (user_id, kind, actor_id, entity_type, entity_id, payload)
  values (
    inv.sender_id,
    'invitation_accepted',
    uid,
    'social_invitation',
    inv.id,
    jsonb_build_object(
      'invitation_kind', inv.kind,
      'module', inv.module,
      'actor_username', actor_username,
      'actor_name', coalesce(actor_name, '')
    )
  );

  return jsonb_build_object(
    'id', inv.id,
    'status', 'accepted',
    'kind', inv.kind,
    'workspace_id', resolved_wid,
    'module', inv.module
  );
end;
$$;
revoke all on function public.respond_social_invitation(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.respond_social_invitation(uuid, text, uuid) to authenticated;

create or replace function public.revoke_social_invitation(p_invitation_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  updated_id uuid;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  update public.social_invitations
  set status = 'revoked', responded_at = clock_timestamp()
  where id = p_invitation_id and sender_id = uid and status = 'pending'
  returning id into updated_id;

  if updated_id is null then
    raise exception 'INVITE_INVALID' using errcode = 'P0002';
  end if;

  return jsonb_build_object('id', updated_id, 'status', 'revoked');
end;
$$;
revoke all on function public.revoke_social_invitation(uuid) from public, anon, authenticated;
grant execute on function public.revoke_social_invitation(uuid) to authenticated;

create or replace function public.list_my_invitations()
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

  return jsonb_build_object(
    'incoming', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', si.id,
        'kind', si.kind,
        'target_id', si.target_id,
        'module', si.module,
        'role', si.role,
        'metadata', si.metadata,
        'expires_at', si.expires_at,
        'created_at', si.created_at,
        'sender', jsonb_build_object(
          'id', si.sender_id,
          'username', p.username,
          'display_name', coalesce(p.display_name, ''),
          'avatar_tone', coalesce(p.avatar_tone, 'slate')
        )
      ) order by si.created_at desc), '[]'::jsonb)
      from public.social_invitations si
      left join public.profiles p on p.id = si.sender_id
      where si.recipient_id = uid and si.status = 'pending' and si.expires_at > clock_timestamp()
    ),
    'outgoing', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', si.id,
        'kind', si.kind,
        'target_id', si.target_id,
        'module', si.module,
        'role', si.role,
        'metadata', si.metadata,
        'expires_at', si.expires_at,
        'created_at', si.created_at,
        'recipient', jsonb_build_object(
          'id', si.recipient_id,
          'username', p.username,
          'display_name', coalesce(p.display_name, ''),
          'avatar_tone', coalesce(p.avatar_tone, 'slate')
        )
      ) order by si.created_at desc), '[]'::jsonb)
      from public.social_invitations si
      left join public.profiles p on p.id = si.recipient_id
      where si.sender_id = uid and si.status = 'pending' and si.expires_at > clock_timestamp()
    )
  );
end;
$$;
revoke all on function public.list_my_invitations() from public, anon, authenticated;
grant execute on function public.list_my_invitations() to authenticated;

create or replace function public.list_my_connections()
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
      'id', other_id,
      'username', p.username,
      'display_name', coalesce(p.display_name, ''),
      'avatar_tone', coalesce(p.avatar_tone, 'slate'),
      'connected_at', c.created_at
    ) order by c.created_at desc), '[]'::jsonb)
    from (
      select case when user_a = uid then user_b else user_a end as other_id, created_at
      from public.user_connections
      where user_a = uid or user_b = uid
    ) c
    left join public.profiles p on p.id = c.other_id
  );
end;
$$;
revoke all on function public.list_my_connections() from public, anon, authenticated;
grant execute on function public.list_my_connections() to authenticated;

create or replace function public.remove_connection(other_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  delete from public.user_connections
  where user_a = least(uid, other_user_id) and user_b = greatest(uid, other_user_id);

  return jsonb_build_object('removed', true, 'user_id', other_user_id);
end;
$$;
revoke all on function public.remove_connection(uuid) from public, anon, authenticated;
grant execute on function public.remove_connection(uuid) to authenticated;

create or replace function public.list_notifications(p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  safe_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  return (
    select coalesce(jsonb_agg(row_json), '[]'::jsonb)
    from (
      select jsonb_build_object(
        'id', n.id,
        'kind', n.kind,
        'actor_id', n.actor_id,
        'entity_type', n.entity_type,
        'entity_id', n.entity_id,
        'payload', n.payload,
        'read_at', n.read_at,
        'created_at', n.created_at
      ) as row_json
      from public.notifications n
      where n.user_id = uid
      order by n.created_at desc
      limit safe_limit
    ) sub
  );
end;
$$;
revoke all on function public.list_notifications(integer) from public, anon, authenticated;
grant execute on function public.list_notifications(integer) to authenticated;

create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  affected integer;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  if p_ids is null then
    update public.notifications
    set read_at = clock_timestamp()
    where user_id = uid and read_at is null;
  else
    update public.notifications
    set read_at = clock_timestamp()
    where user_id = uid and read_at is null and id = any(p_ids);
  end if;

  get diagnostics affected = row_count;
  return jsonb_build_object('updated', affected);
end;
$$;
revoke all on function public.mark_notifications_read(uuid[]) from public, anon, authenticated;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

notify pgrst, 'reload schema';

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.notifications;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.social_invitations;
    exception when duplicate_object then null;
    end;
  end if;
end;
$$;

commit;

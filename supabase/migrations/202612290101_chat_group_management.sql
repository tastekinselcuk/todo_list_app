begin;
-- Preserve existing team identities and membership history; expose owner-only role
-- changes and bounded invitation administration using the existing group model.
create or replace function public.set_chat_group_member_role(p_team_id uuid, p_target_user_id uuid, p_role text)
returns jsonb language plpgsql volatile security definer
set search_path = public, private, pg_temp as $$
declare
  uid uuid := auth.uid();
  target_role text;
  owner_uid uuid;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not private.take_api_budget(uid, 'group_role', 3600, 40) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;
  select owner_id into owner_uid from public.teams where id=p_team_id and archived_at is null for update;
  if owner_uid is distinct from uid or private.team_member_role(p_team_id,uid) is distinct from 'owner' then
    raise exception 'TEAM_OWNER_REQUIRED' using errcode = '42501';
  end if;
  select role into target_role from public.team_members where team_id=p_team_id and user_id=p_target_user_id for update;
  if target_role is null then raise exception 'MEMBER_NOT_FOUND' using errcode='P0002'; end if;
  if p_target_user_id=uid or p_role is null or p_role not in ('admin','member','owner') then
    raise exception 'INVALID_ROLE' using errcode='22023';
  end if;
  if p_role='owner' then
    update public.team_members set role='admin' where team_id=p_team_id and user_id=uid;
    update public.teams set owner_id=p_target_user_id,updated_at=clock_timestamp() where id=p_team_id;
  end if;
  update public.team_members set role=p_role where team_id=p_team_id and user_id=p_target_user_id;
  return jsonb_build_object('team_id',p_team_id,'user_id',p_target_user_id,'role',p_role);
end;
$$;
revoke all on function public.set_chat_group_member_role(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.set_chat_group_member_role(uuid,uuid,text) to authenticated;

create or replace function public.list_chat_group_invitations(p_team_id uuid)
returns jsonb language plpgsql stable security definer
set search_path=public,private,pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied()
      or coalesce(private.team_member_role(p_team_id,uid),'') not in ('owner','admin') then
    raise exception 'TEAM_ADMIN_REQUIRED' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'recipient_id',i.recipient_id,
      'display_name',coalesce(p.display_name,''),'username',p.username,'expires_at',i.expires_at,
      'can_revoke',private.team_member_role(p_team_id,uid)='owner' or i.sender_id=uid)
      order by i.created_at desc)
    from public.social_invitations i left join public.profiles p on p.id=i.recipient_id
    where i.kind='team' and i.target_id=p_team_id and i.status='pending' and i.expires_at>now()),'[]'::jsonb);
end; $$;
revoke all on function public.list_chat_group_invitations(uuid) from public,anon,authenticated;
grant execute on function public.list_chat_group_invitations(uuid) to authenticated;

create or replace function public.revoke_chat_group_invitation(p_team_id uuid,p_invitation_id uuid)
returns jsonb language plpgsql volatile security definer
set search_path=public,private,pg_temp as $$
declare uid uuid:=auth.uid(); caller_role text; updated_id uuid;
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  caller_role:=private.team_member_role(p_team_id,uid);
  if coalesce(caller_role,'') not in ('owner','admin') then raise exception 'TEAM_ADMIN_REQUIRED' using errcode='42501'; end if;
  update public.social_invitations set status='revoked',responded_at=clock_timestamp()
    where id=p_invitation_id and kind='team' and target_id=p_team_id and status='pending'
      and (caller_role='owner' or sender_id=uid) returning id into updated_id;
  if updated_id is null then raise exception 'INVITE_INVALID' using errcode='P0002'; end if;
  update public.notifications set read_at=coalesce(read_at,clock_timestamp())
    where entity_id=updated_id and entity_type='social_invitation';
  return jsonb_build_object('id',updated_id,'status','revoked');
end; $$;
revoke all on function public.revoke_chat_group_invitation(uuid,uuid) from public,anon,authenticated;
grant execute on function public.revoke_chat_group_invitation(uuid,uuid) to authenticated;

-- Owner/admin member removal preserves sole ownership and serializes with role changes.
create or replace function public.remove_team_member(p_team_id uuid,p_target_user_id uuid)
returns jsonb language plpgsql volatile security definer
set search_path=public,private,pg_temp as $$
declare uid uuid:=auth.uid(); caller_role text; target_role text; locked_team uuid;
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
  select id into locked_team from public.teams where id=p_team_id and archived_at is null for update;
  if locked_team is null then raise exception 'TEAM_NOT_FOUND' using errcode='P0002'; end if;
  caller_role:=private.team_member_role(p_team_id,uid);
  if caller_role is null or (uid<>p_target_user_id and caller_role not in ('owner','admin')) then
    raise exception 'TEAM_ADMIN_REQUIRED' using errcode='42501';
  end if;
  target_role:=private.team_member_role(p_team_id,p_target_user_id);
  if target_role is null then raise exception 'MEMBER_NOT_FOUND' using errcode='P0002'; end if;
  if target_role='owner' then raise exception 'CANNOT_REMOVE_OWNER' using errcode='42501'; end if;
  if caller_role='admin' and target_role='admin' and uid<>p_target_user_id then
    raise exception 'TEAM_OWNER_REQUIRED' using errcode='42501';
  end if;
  delete from public.team_members where team_id=p_team_id and user_id=p_target_user_id;
  return jsonb_build_object('removed',true,'team_id',p_team_id,'user_id',p_target_user_id);
end; $$;
revoke all on function public.remove_team_member(uuid,uuid) from public,anon,authenticated;
grant execute on function public.remove_team_member(uuid,uuid) to authenticated;

-- Invitation acceptance is transactional: membership inserted by the existing RPC
-- is rolled back if its inviter has lost authorization or the group is over capacity.
create or replace function private.validate_chat_group_invite_transition()
returns trigger language plpgsql security definer set search_path=public,private,pg_temp as $$
declare caller_role text; capacity integer;
begin
  if new.kind <> 'team' then return new; end if;
  if tg_op='INSERT' then
    caller_role:=private.team_member_role(new.target_id,new.sender_id);
    if coalesce(caller_role,'') not in ('owner','admin') or (new.role='admin' and caller_role<>'owner') then
      raise exception 'TEAM_ADMIN_REQUIRED' using errcode='42501';
    end if;
  elsif old.status='pending' and new.status='accepted' then
    caller_role:=private.team_member_role(old.target_id,old.sender_id);
    if coalesce(caller_role,'') not in ('owner','admin') or (old.role='admin' and caller_role<>'owner') then
      raise exception 'INVITE_INVALID' using errcode='42501';
    end if;
    select max_members into capacity from public.teams where id=old.target_id and archived_at is null for update;
    if capacity is null then raise exception 'TEAM_NOT_FOUND' using errcode='P0002'; end if;
    if (select count(*) from public.team_members where team_id=old.target_id)>capacity then
      raise exception 'TEAM_FULL' using errcode='P0001';
    end if;
  end if;
  return new;
end; $$;
revoke all on function private.validate_chat_group_invite_transition() from public,anon,authenticated;
drop trigger if exists validate_chat_group_invite_transition on public.social_invitations;
create trigger validate_chat_group_invite_transition before insert or update on public.social_invitations
for each row execute function private.validate_chat_group_invite_transition();
commit;

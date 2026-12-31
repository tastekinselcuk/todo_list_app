-- Staging only: native push registrations and delivery claims. No provider
-- credentials, sender, trigger or production notification behavior is added.
begin;

create table private.mobile_push_devices (
  installation_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null, -- deliberately not a cascading FK: keep the generation tombstone
  platform text check(platform in ('android','ios')),
  token text check(token is null or (octet_length(token) between 16 and 2048 and token !~ '[[:space:][:cntrl:]]')),
  generation bigint not null check(generation between 1 and 9007199254740991),
  registered_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check ((token is null) = (revoked_at is not null)),
  check (token is null or platform is not null)
);
alter table private.mobile_push_devices enable row level security;
revoke all on table private.mobile_push_devices from public,anon,authenticated,service_role;
create unique index mobile_push_token_unique on private.mobile_push_devices(platform,token) where token is not null;
create index mobile_push_user_active on private.mobile_push_devices(user_id,expires_at) where revoked_at is null;

create table private.mobile_push_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications(id) on delete cascade,
  installation_id uuid not null references private.mobile_push_devices(installation_id) on delete cascade,
  generation bigint not null,
  state text not null check(state in ('pending','leased','sent','invalid','cancelled')),
  lease_id uuid,
  lease_until timestamptz,
  next_attempt timestamptz not null default clock_timestamp(),
  attempts integer not null check(attempts between 1 and 3),
  created_at timestamptz not null default clock_timestamp(),
  unique(notification_id,installation_id)
);
alter table private.mobile_push_deliveries enable row level security;
revoke all on table private.mobile_push_deliveries from public,anon,authenticated,service_role;

-- Stable, random installation ID is a local secret, not an enumerable account
-- identifier. Generation is strictly monotonic across logout/account switch;
-- equal-generation exact retries are idempotent, never reactivations.
create function public.register_mobile_push(p_installation_id uuid,p_platform text,p_token text,p_generation bigint,p_expected_user_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); device private.mobile_push_devices%rowtype; sid uuid; claims jsonb:=coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb;
begin
 if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 if uid is distinct from p_expected_user_id then return false; end if;
 if coalesce(claims->>'session_id','') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then return false; end if;
 sid:=(claims->>'session_id')::uuid;
 if not exists(select 1 from auth.sessions where id=sid and user_id=uid) then return false; end if;
 if p_installation_id is null or p_platform is null or p_platform not in ('android','ios') or
    p_token is null or octet_length(p_token) not between 16 and 2048 or p_token ~ '[[:space:][:cntrl:]]' or
    p_generation is null or p_generation not between 1 and 9007199254740991 then return false; end if;
 -- Serializes installation reassignment, rotation and revoke. The row is
 -- retained as a tombstone to fence delayed requests from older accounts.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,1));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_installation_id::text,0));
 select * into device from private.mobile_push_devices where installation_id=p_installation_id for update;
 if found then
   if p_generation<device.generation or (device.platform is not null and p_platform<>device.platform) then return false; end if;
   if p_generation=device.generation then
     return coalesce(device.user_id=uid and device.session_id=sid and device.token=p_token and device.revoked_at is null,false) and device.expires_at>clock_timestamp();
   end if;
 end if;
 -- Bound account registrations and tombstones without evicting another device.
 if (device.installation_id is null or device.user_id<>uid) and
   (select count(*) from private.mobile_push_devices where user_id=uid)>=50 then return false; end if;
 if (select count(*) from private.mobile_push_devices where user_id=uid and installation_id<>p_installation_id
   and revoked_at is null and expires_at>clock_timestamp())>=10 then return false; end if;
 -- A provider token already associated with another installation is rejected
 -- without identifying its owner; normal same-install token rotation works.
 if exists(select 1 from private.mobile_push_devices where platform=p_platform and token=p_token and installation_id<>p_installation_id) then return false; end if;
 begin
   insert into private.mobile_push_devices(installation_id,user_id,session_id,platform,token,generation,registered_at,expires_at,revoked_at)
   values(p_installation_id,uid,sid,p_platform,p_token,p_generation,clock_timestamp(),clock_timestamp()+interval '30 days',null)
   on conflict(installation_id) do update set user_id=excluded.user_id,session_id=excluded.session_id,platform=excluded.platform,token=excluded.token,generation=excluded.generation,
     registered_at=excluded.registered_at,expires_at=excluded.expires_at,revoked_at=null;
 exception when unique_violation then return false;
 end;
 update private.mobile_push_deliveries set state='cancelled',lease_id=null,lease_until=null
 where installation_id=p_installation_id and state in ('pending','leased');
 return true;
end $$;
revoke all on function public.register_mobile_push(uuid,text,text,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.register_mobile_push(uuid,text,text,bigint,uuid) to authenticated;

create function public.revoke_mobile_push(p_installation_id uuid,p_generation bigint,p_expected_user_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); device private.mobile_push_devices%rowtype; sid uuid; claims jsonb:=coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb;
begin
 if uid is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED' using errcode='42501'; end if;
 if uid is distinct from p_expected_user_id then return false; end if;
 if coalesce(claims->>'session_id','') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then return false; end if;
 sid:=(claims->>'session_id')::uuid;
 if not exists(select 1 from auth.sessions where id=sid and user_id=uid) then return false; end if;
 if p_installation_id is null or p_generation is null or p_generation not between 1 and 9007199254740991 then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,1));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_installation_id::text,0));
 select * into device from private.mobile_push_devices where installation_id=p_installation_id for update;
 -- A revoke before the first in-flight registration still fences it.
 if not found then
   if (select count(*) from private.mobile_push_devices where user_id=uid)>=50 then return false; end if;
   insert into private.mobile_push_devices(installation_id,user_id,session_id,platform,token,generation,expires_at,revoked_at)
   values(p_installation_id,uid,sid,null,null,p_generation,clock_timestamp(),clock_timestamp());
   return true;
 end if;
 if device.user_id<>uid or p_generation<device.generation then return false; end if;
 if p_generation=device.generation then return device.revoked_at is not null; end if;
 update private.mobile_push_devices set token=null,revoked_at=clock_timestamp(),generation=p_generation
 where installation_id=p_installation_id;
 update private.mobile_push_deliveries set state='cancelled',lease_id=null,lease_until=null
 where installation_id=p_installation_id and state in ('pending','leased');
 return true;
end $$;
revoke all on function public.revoke_mobile_push(uuid,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.revoke_mobile_push(uuid,bigint,uuid) to authenticated;

-- Restrict first release to chat notices because they have an authoritative
-- live visibility predicate, including membership, deletion, clear cutoff and
-- blocking. Other notification kinds need individually reviewed visibility
-- predicates before they can be eligible. Mute is re-checked after insertion.
create function private.mobile_push_notice_eligible(n public.notifications,d private.mobile_push_devices)
returns boolean language sql stable security definer set search_path='' as $$
 select d.token is not null and d.revoked_at is null and d.expires_at>statement_timestamp()
  and exists(select 1 from auth.sessions s where s.id=d.session_id and s.user_id=d.user_id)
  and n.user_id=d.user_id and n.read_at is null
  and n.created_at>=d.registered_at and n.created_at>statement_timestamp()-interval '15 minutes'
  and n.kind in ('chat_message','chat_mention')
  and private.chat_notice_visible(n.payload,n.user_id)
  and not exists(select 1 from public.chat_participant_states ps where ps.user_id=n.user_id and
      ps.conversation_id::text=n.payload->>'conversation_id' and (ps.muted or ps.deleted_at is not null));
$$;
revoke all on function private.mobile_push_notice_eligible(public.notifications,private.mobile_push_devices) from public,anon,authenticated,service_role;

-- No recipient input. Only existing authorized unread events can be claimed;
-- a bounded batch and lease prevent concurrent workers from double-claiming.
create function public.claim_mobile_push(p_limit integer default 50,p_platform text default null,p_installation_ids uuid[] default null)
returns jsonb language sql security definer set search_path='' as $$
 with candidates as (
   select n.id as notification_id,d.installation_id,d.generation
   from public.notifications n join private.mobile_push_devices d on d.user_id=n.user_id
   left join private.mobile_push_deliveries q on q.notification_id=n.id and q.installation_id=d.installation_id
   where n.created_at>statement_timestamp()-interval '15 minutes'
     and n.kind in ('chat_message','chat_mention') and private.mobile_push_notice_eligible(n,d)
     and (p_platform is null or (p_platform in ('android','ios') and d.platform=p_platform))
     and (p_installation_ids is null or (cardinality(p_installation_ids) between 1 and 100 and d.installation_id=any(p_installation_ids)))
     and (q.id is null or (q.generation=d.generation and q.attempts<3 and
       ((q.state='pending' and q.next_attempt<=statement_timestamp()) or
        (q.state='leased' and q.lease_until<=statement_timestamp()))))
   order by n.created_at,n.id,d.installation_id limit least(greatest(coalesce(p_limit,50),1),100)
 ), leased as (
   insert into private.mobile_push_deliveries(notification_id,installation_id,generation,state,lease_id,lease_until,attempts)
   select notification_id,installation_id,generation,'leased',gen_random_uuid(),statement_timestamp()+interval '60 seconds',1 from candidates
   on conflict(notification_id,installation_id) do update set state='leased',lease_id=excluded.lease_id,
      lease_until=excluded.lease_until,attempts=mobile_push_deliveries.attempts+1
   where mobile_push_deliveries.generation=excluded.generation and mobile_push_deliveries.attempts<3
     and ((mobile_push_deliveries.state='pending' and mobile_push_deliveries.next_attempt<=statement_timestamp()) or
          (mobile_push_deliveries.state='leased' and mobile_push_deliveries.lease_until<=statement_timestamp()))
   returning id,notification_id,installation_id,generation,lease_id
 )
 select coalesce(jsonb_agg(jsonb_build_object('delivery_id',l.id,'lease_id',l.lease_id,'installation_id',l.installation_id,
    'platform',d.platform,'token',d.token,'payload',jsonb_build_object('notification_id',l.notification_id))), '[]'::jsonb)
 from leased l join private.mobile_push_devices d on d.installation_id=l.installation_id and d.generation=l.generation
 join public.notifications n on n.id=l.notification_id where private.mobile_push_notice_eligible(n,d);
$$;
revoke all on function public.claim_mobile_push(integer,text,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.claim_mobile_push(integer,text,uuid[]) to service_role;

-- A future service worker must call immediately before provider transport.
-- Revocation/read/mute/block between claim and dispatch invalidates the lease.
create function public.authorize_mobile_push(p_delivery_id uuid,p_lease_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.mobile_push_deliveries q
 join private.mobile_push_devices d on d.installation_id=q.installation_id and d.generation=q.generation
 join public.notifications n on n.id=q.notification_id
 where q.id=p_delivery_id and q.lease_id=p_lease_id and q.state='leased' and q.lease_until>statement_timestamp()
 and private.mobile_push_notice_eligible(n,d));
$$;
revoke all on function public.authorize_mobile_push(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.authorize_mobile_push(uuid,uuid) to service_role;

create function public.finish_mobile_push(p_delivery_id uuid,p_lease_id uuid,p_result text)
returns boolean language plpgsql security definer set search_path='' as $$
declare q private.mobile_push_deliveries%rowtype;
begin
 if p_result is null or p_result not in ('sent','retry','invalid','cancelled') then return false; end if;
 select * into q from private.mobile_push_deliveries where id=p_delivery_id and lease_id=p_lease_id and state='leased';
 if not found then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(q.installation_id::text,0));
 select * into q from private.mobile_push_deliveries where id=p_delivery_id and lease_id=p_lease_id and state='leased'
  and lease_until>statement_timestamp() for update;
 if not found then return false; end if;
 update private.mobile_push_deliveries set state=case when p_result='retry' then
   case when q.attempts<3 then 'pending' else 'cancelled' end else p_result end,
   lease_id=null,lease_until=null,next_attempt=statement_timestamp()+interval '30 seconds' where id=q.id;
 if p_result='invalid' then
   update private.mobile_push_devices set token=null,revoked_at=clock_timestamp()
    where installation_id=q.installation_id and generation=q.generation;
   update private.mobile_push_deliveries set state='cancelled',lease_id=null,lease_until=null
    where installation_id=q.installation_id and generation=q.generation and state in ('leased','pending');
 end if;
 return true;
end $$;
revoke all on function public.finish_mobile_push(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.finish_mobile_push(uuid,uuid,text) to service_role;

-- Retain installation generation tombstones but purge expired delivery rows;
-- tokens are removed on expiry and no longer appear in the worker claims.
create function public.cleanup_mobile_push()
returns void language plpgsql security definer set search_path='' as $$
begin
 update private.mobile_push_devices set token=null,revoked_at=clock_timestamp()
   where token is not null and (expires_at<=statement_timestamp() or not exists(select 1 from auth.sessions s where s.id=mobile_push_devices.session_id and s.user_id=mobile_push_devices.user_id));
 delete from private.mobile_push_deliveries where created_at<statement_timestamp()-interval '1 day';
end $$;
revoke all on function public.cleanup_mobile_push() from public,anon,authenticated,service_role;
grant execute on function public.cleanup_mobile_push() to service_role;
commit;

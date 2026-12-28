begin;
-- Provision a dedicated server-only base64 32-byte AI_CREDENTIAL_ENCRYPTION_KEY
-- before deploying the new Edge handler. This additive migration does not erase
-- or convert any legacy key by itself. Verified, revision-checked migration
-- happens on the next authenticated Edge access, using a secret outside the DB.
alter table private.user_ai_credentials
  add column if not exists encrypted_keys jsonb not null default '{}'::jsonb check(jsonb_typeof(encrypted_keys)='object'),
  add column if not exists encrypted_key_hints jsonb not null default '{}'::jsonb check(jsonb_typeof(encrypted_key_hints)='object'),
  add column if not exists credential_revision bigint not null default 0;

create or replace function public.ai_masked_settings_internal(uid uuid) returns jsonb
language plpgsql stable security definer set search_path=private,public,pg_temp as $$
declare
  rec private.user_ai_credentials;
  p text;
  configured jsonb:='{}'::jsonb;
  hints jsonb:='{}'::jsonb;
begin
  select * into rec from private.user_ai_credentials r where r.user_id=uid;
  foreach p in array array['gemini','openai','anthropic'] loop
    configured:=configured||jsonb_build_object(p,coalesce(length(rec.encrypted_keys->>p),0)>0 or coalesce(length(rec.api_keys->>p),0)>0);
    hints:=hints||jsonb_build_object(p,coalesce(rec.encrypted_key_hints->>p,
      case when length(rec.api_keys->>p)>=4 then '••••'||right(rec.api_keys->>p,4) end));
  end loop;
  return jsonb_build_object('provider',coalesce(rec.provider,'gemini'),'model',coalesce(rec.model,'gemini-2.5-flash'),
    'write_mode',coalesce(rec.write_mode,'ask_before_write'),'configured_providers',configured,'key_hints',hints,'updated_at',rec.updated_at);
end $$;
revoke all on function public.ai_masked_settings_internal(uuid) from public,anon,authenticated,service_role;

create or replace function public.ai_settings_get() returns jsonb
language plpgsql stable security definer set search_path=private,public,pg_temp as $$
declare uid uuid:=auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AI_ACCESS_DENIED' using errcode='42501'; end if;
  return public.ai_masked_settings_internal(uid);
end $$;
revoke all on function public.ai_settings_get() from public,anon;
grant execute on function public.ai_settings_get() to authenticated,service_role;

-- The old browser RPC can still save non-secret preferences and clear an
-- explicitly selected provider. Raw credential writes are permanently closed.
create or replace function public.ai_settings_save(provider text,model text,write_mode text default 'ask_before_write',
  api_key text default null,clear_provider text default null) returns jsonb
language plpgsql security definer set search_path=private,public,pg_temp as $$
declare uid uuid:=auth.uid();
begin
  if uid is null or not public.session_mfa_satisfied() then raise exception 'AI_ACCESS_DENIED' using errcode='42501'; end if;
  if provider is null or provider not in ('gemini','openai','anthropic') or write_mode is null or write_mode not in ('ask_before_write','auto_apply')
     or coalesce(length(btrim(model)),0) not between 1 and 120
     or (clear_provider is not null and clear_provider not in ('gemini','openai','anthropic')) then
    raise exception 'INVALID_AI_SETTINGS';
  end if;
  if nullif(btrim(api_key),'') is not null then raise exception 'AI_CREDENTIAL_ENCRYPTION_REQUIRED'; end if;
  insert into private.user_ai_credentials(user_id) values(uid) on conflict do nothing;
  update private.user_ai_credentials r set
    provider=ai_settings_save.provider,model=btrim(ai_settings_save.model),write_mode=ai_settings_save.write_mode,
    api_keys=case when clear_provider is null then r.api_keys else r.api_keys-clear_provider end,
    encrypted_keys=case when clear_provider is null then r.encrypted_keys else r.encrypted_keys-clear_provider end,
    encrypted_key_hints=case when clear_provider is null then r.encrypted_key_hints else r.encrypted_key_hints-clear_provider end,
    credential_revision=r.credential_revision+1,updated_at=clock_timestamp()
    where r.user_id=uid;
  return public.ai_masked_settings_internal(uid);
end $$;
revoke all on function public.ai_settings_save(text,text,text,text,text) from public,anon;
grant execute on function public.ai_settings_save(text,text,text,text,text) to authenticated,service_role;

create or replace function public.ai_valid_encrypted_key(ciphertext text,hint text) returns boolean
language sql immutable set search_path=pg_catalog,pg_temp as $$
  select coalesce(length(ciphertext) between 48 and 750 and ciphertext~'^v1\.[A-Za-z0-9+/]{16}\.[A-Za-z0-9+/=]+$'
      and length(hint)=8 and left(hint,4)='••••',false)
$$;
revoke all on function public.ai_valid_encrypted_key(text,text) from public,anon,authenticated,service_role;

create or replace function public.ai_credentials_store_encrypted(uid uuid,provider text,model text,write_mode text,ciphertext text,hint text) returns jsonb
language plpgsql security definer set search_path=private,public,pg_temp as $$
begin
  if uid is null or provider is null or provider not in ('gemini','openai','anthropic')
    or write_mode is null or write_mode not in ('ask_before_write','auto_apply') or coalesce(length(btrim(model)),0) not between 1 and 120
    or not public.ai_valid_encrypted_key(ciphertext,hint) then raise exception 'INVALID_AI_SETTINGS'; end if;
  insert into private.user_ai_credentials(user_id) values(uid) on conflict do nothing;
  update private.user_ai_credentials r set
    provider=ai_credentials_store_encrypted.provider,model=btrim(ai_credentials_store_encrypted.model),write_mode=ai_credentials_store_encrypted.write_mode,
    api_keys=r.api_keys-ai_credentials_store_encrypted.provider,
    encrypted_keys=r.encrypted_keys||jsonb_build_object(ai_credentials_store_encrypted.provider,ciphertext),
    encrypted_key_hints=r.encrypted_key_hints||jsonb_build_object(ai_credentials_store_encrypted.provider,hint),
    credential_revision=r.credential_revision+1,updated_at=clock_timestamp()
    where r.user_id=uid;
  return public.ai_masked_settings_internal(uid);
end $$;
revoke all on function public.ai_credentials_store_encrypted(uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.ai_credentials_store_encrypted(uuid,text,text,text,text,text) to service_role;

create or replace function public.ai_credentials_migrate_encrypted(uid uuid,expected_revision bigint,ciphertexts jsonb,hints jsonb) returns boolean
language plpgsql security definer set search_path=private,public,pg_temp as $$
declare
  rec private.user_ai_credentials;
  p text;
  pending text[];
begin
  if uid is null or expected_revision is null or jsonb_typeof(ciphertexts) is distinct from 'object'
     or jsonb_typeof(hints) is distinct from 'object' then raise exception 'INVALID_AI_SETTINGS'; end if;
  select array_agg(key order by key) into pending from jsonb_each(ciphertexts);
  if pending is null or cardinality(pending) not between 1 and 3
    or (select array_agg(key order by key) from jsonb_each(hints)) is distinct from pending then
    raise exception 'INVALID_AI_SETTINGS';
  end if;
  select * into rec from private.user_ai_credentials r where r.user_id=uid for update;
  if rec.user_id is null or rec.credential_revision is distinct from expected_revision then return false; end if;
  foreach p in array pending loop
    if p not in ('gemini','openai','anthropic') or coalesce(length(rec.api_keys->>p),0)=0
       or not public.ai_valid_encrypted_key(ciphertexts->>p,hints->>p)
       or (rec.encrypted_keys ? p and rec.encrypted_keys->>p is distinct from ciphertexts->>p) then
      raise exception 'INVALID_AI_SETTINGS';
    end if;
  end loop;
  update private.user_ai_credentials r set api_keys=r.api_keys-pending,
    encrypted_keys=r.encrypted_keys||ciphertexts,encrypted_key_hints=r.encrypted_key_hints||hints,
    credential_revision=r.credential_revision+1,updated_at=clock_timestamp() where r.user_id=uid;
  return true;
end $$;
revoke all on function public.ai_credentials_migrate_encrypted(uuid,bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.ai_credentials_migrate_encrypted(uuid,bigint,jsonb,jsonb) to service_role;

create or replace function public.ai_resolve_runtime_credentials(uid uuid) returns jsonb
language plpgsql stable security definer set search_path=private,public,pg_temp as $$
declare rec private.user_ai_credentials;
begin
  if uid is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into rec from private.user_ai_credentials r where r.user_id=uid;
  return jsonb_build_object('provider',coalesce(rec.provider,'gemini'),'model',coalesce(rec.model,'gemini-2.5-flash'),
    'write_mode',coalesce(rec.write_mode,'ask_before_write'),
    'api_keys',coalesce(rec.api_keys,'{}'::jsonb),'encrypted_keys',coalesce(rec.encrypted_keys,'{}'::jsonb),
    'credential_revision',rec.credential_revision);
end $$;
revoke all on function public.ai_resolve_runtime_credentials(uuid) from public,anon,authenticated;
grant execute on function public.ai_resolve_runtime_credentials(uuid) to service_role;

notify pgrst,'reload schema';
commit;

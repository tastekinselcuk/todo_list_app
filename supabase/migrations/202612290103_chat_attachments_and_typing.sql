begin;
-- Attachment metadata is private and all browser access is mediated by MFA and conversation visibility.
create table if not exists public.chat_attachments (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.chat_conversations(id) on delete set null,
  uploader_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid references public.chat_messages(id) on delete set null,
  file_name text not null check (length(file_name) between 1 and 120),
  mime_type text not null check (mime_type in ('image/jpeg','image/png','image/webp','image/gif','application/pdf','text/plain')),
  byte_size integer not null check (byte_size between 1 and 10485760),
  created_at timestamptz not null default clock_timestamp(),
  finalized_at timestamptz
);
create index if not exists chat_attachment_conversation_idx on public.chat_attachments(conversation_id,created_at desc,id desc);
create index if not exists chat_attachment_uploader_idx on public.chat_attachments(uploader_id);
alter table public.chat_attachments enable row level security;
create policy require_verified_mfa on public.chat_attachments as restrictive for all to authenticated
  using(public.session_mfa_satisfied()) with check(public.session_mfa_satisfied());
revoke all on public.chat_attachments from public,anon,authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('chat-attachments','chat-attachments',false,10485760,array['image/jpeg','image/png','image/webp','image/gif','application/pdf','text/plain'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

create or replace function public.chat_attachment_storage_access(p_name text,p_operation text)
returns boolean language sql stable security definer set search_path='' as $$
select auth.uid() is not null and public.session_mfa_satisfied() and exists (
 select 1 from public.chat_attachments a
 left join public.chat_messages m on m.id=a.message_id
 where a.id::text=p_name and (
  (p_operation='read' and (
    (a.message_id is not null and private.chat_message_visible(a.message_id,auth.uid()) and not private.chat_dm_blocked(a.conversation_id))
    or (a.uploader_id=auth.uid() and (a.finalized_at is null or a.message_id is null or m.deleted_at is not null))))
  or (p_operation='create' and a.uploader_id=auth.uid() and a.finalized_at is null and a.created_at>clock_timestamp()-interval '15 minutes'
      and private.can_access_chat_conversation(a.conversation_id,auth.uid()) and not private.chat_dm_blocked(a.conversation_id))
  or (p_operation='delete' and a.uploader_id=auth.uid() and (a.finalized_at is null or a.message_id is null or m.deleted_at is not null))
 ));
$$;
revoke all on function public.chat_attachment_storage_access(text,text) from public,anon;
grant execute on function public.chat_attachment_storage_access(text,text) to authenticated;
-- Storage-provided metadata must match reservation, not merely the client claim.
create or replace function public.chat_attachment_upload_matches(p_name text,p_metadata jsonb)
returns boolean language sql stable security definer set search_path='' as $$
select public.chat_attachment_storage_access(p_name,'create') and exists (
 select 1 from public.chat_attachments a where a.id::text=p_name
 and p_metadata->>'size'=a.byte_size::text and p_metadata->>'mimetype'=a.mime_type
);
$$;
revoke all on function public.chat_attachment_upload_matches(text,jsonb) from public,anon;
grant execute on function public.chat_attachment_upload_matches(text,jsonb) to authenticated;
create policy chat_attachment_read on storage.objects for select to authenticated using(bucket_id='chat-attachments' and public.chat_attachment_storage_access(name,'read'));
create policy chat_attachment_insert on storage.objects for insert to authenticated with check(bucket_id='chat-attachments' and public.chat_attachment_upload_matches(name,to_jsonb(objects)->'metadata'));
create policy chat_attachment_delete on storage.objects for delete to authenticated using(bucket_id='chat-attachments' and public.chat_attachment_storage_access(name,'delete'));
create policy chat_attachment_read_guard on storage.objects as restrictive for select to authenticated using(bucket_id<>'chat-attachments' or public.chat_attachment_storage_access(name,'read'));
create policy chat_attachment_insert_guard on storage.objects as restrictive for insert to authenticated with check(bucket_id<>'chat-attachments' or public.chat_attachment_upload_matches(name,to_jsonb(objects)->'metadata'));
create policy chat_attachment_delete_guard on storage.objects as restrictive for delete to authenticated using(bucket_id<>'chat-attachments' or public.chat_attachment_storage_access(name,'delete'));
create policy chat_attachment_update_guard on storage.objects as restrictive for update to public using(bucket_id<>'chat-attachments') with check(bucket_id<>'chat-attachments');
create policy chat_attachment_anon_guard on storage.objects as restrictive for all to anon using(bucket_id<>'chat-attachments') with check(bucket_id<>'chat-attachments');

create or replace function public.reserve_chat_attachment(p_conversation_id uuid,p_file_name text,p_mime_type text,p_byte_size integer)
returns uuid language plpgsql volatile security definer set search_path='' as $$
declare u uuid:=auth.uid(); rid uuid;
begin
 if u is null or not public.session_mfa_satisfied() or not private.can_access_chat_conversation(p_conversation_id,u) or private.chat_dm_blocked(p_conversation_id) then raise exception 'NOT_AUTHORIZED'; end if;
 if not private.take_api_budget(u,'chat_attachment_reserve',60,8) then raise exception 'RATE_LIMITED'; end if;
 if p_file_name is null or length(btrim(p_file_name)) not between 1 and 120 or p_file_name ~ '[[:cntrl:]/\\]' or p_mime_type is null or p_mime_type not in ('image/jpeg','image/png','image/webp','image/gif','application/pdf','text/plain') or p_byte_size is null or p_byte_size not between 1 and 10485760 then raise exception 'INVALID_ATTACHMENT'; end if;
 -- Per-account total including staging reservations; serialized for concurrent uploads.
 perform pg_advisory_xact_lock(hashtextextended(u::text,103));
 if (select coalesce(sum(byte_size),0) from public.chat_attachments where uploader_id=u)+p_byte_size>104857600 then raise exception 'ATTACHMENT_QUOTA'; end if;
 insert into public.chat_attachments(conversation_id,uploader_id,file_name,mime_type,byte_size)
 values(p_conversation_id,u,btrim(p_file_name),p_mime_type,p_byte_size) returning id into rid;
 return rid;
end $$;
create or replace function public.finalize_chat_attachment(p_attachment_id uuid,p_caption text default '')
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare u uuid:=auth.uid(); a public.chat_attachments%rowtype; obj jsonb; result jsonb;
begin
 select * into a from public.chat_attachments where id=p_attachment_id for update;
 if u is null or not public.session_mfa_satisfied() or a.id is null or a.uploader_id<>u or not private.can_access_chat_conversation(a.conversation_id,u) or private.chat_dm_blocked(a.conversation_id) then raise exception 'NOT_AUTHORIZED'; end if;
 if a.message_id is not null then
   if not private.chat_message_visible(a.message_id,u) then raise exception 'NOT_AUTHORIZED'; end if;
   return private.chat_message_json(a.message_id,u);
 end if;
 if a.finalized_at is not null or a.created_at<clock_timestamp()-interval '15 minutes' then raise exception 'ATTACHMENT_EXPIRED'; end if;
 select to_jsonb(o) into obj from storage.objects o where bucket_id='chat-attachments' and name=a.id::text;
 if obj is null then raise exception 'ATTACHMENT_MISSING'; end if;
 -- Real Storage supplies authoritative metadata. Fail closed if missing/incorrect.
 if coalesce(obj->'metadata'->>'size','')<>a.byte_size::text or coalesce(obj->'metadata'->>'mimetype','')<>a.mime_type then raise exception 'INVALID_ATTACHMENT'; end if;
 result:=public.send_chat_message(a.conversation_id,coalesce(nullif(btrim(p_caption),''),a.file_name));
 update public.chat_attachments set message_id=(result->>'id')::uuid,finalized_at=clock_timestamp() where id=a.id;
 return result;
end $$;
create or replace function public.list_chat_attachments(p_conversation_id uuid,p_message_ids uuid[] default null,p_before timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.session_mfa_satisfied() or not private.can_access_chat_conversation(p_conversation_id,auth.uid()) or private.chat_dm_blocked(p_conversation_id) then raise exception 'NOT_AUTHORIZED'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc) from
   (select a.id,a.message_id,a.file_name,a.mime_type,a.byte_size,a.created_at
    from public.chat_attachments a where conversation_id=p_conversation_id and message_id is not null
     and private.chat_message_visible(a.message_id,auth.uid())
     and (p_message_ids is null or a.message_id=any(p_message_ids))
     and (p_before is null or (a.created_at,a.id)<(p_before,p_before_id))
    order by a.created_at desc,a.id desc limit 100) q),'[]'::jsonb);
end $$;
create or replace function public.release_chat_attachment(p_attachment_id uuid)
returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED'; end if;
 delete from public.chat_attachments a where a.id=p_attachment_id and a.uploader_id=auth.uid()
 and (a.finalized_at is null or a.message_id is null or exists(select 1 from public.chat_messages m where m.id=a.message_id and m.deleted_at is not null))
 and not exists(select 1 from storage.objects o where bucket_id='chat-attachments' and name=a.id::text);
 return found;
end $$;
create or replace function public.list_chat_attachment_cleanup()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED'; end if;
 return coalesce((select jsonb_agg(id) from (select a.id from public.chat_attachments a where a.uploader_id=auth.uid()
  and ((a.finalized_at is null and a.created_at<now()-interval '15 minutes') or (a.finalized_at is not null and (a.message_id is null or exists(select 1 from public.chat_messages m where m.id=a.message_id and m.deleted_at is not null)))) limit 50) q),'[]'::jsonb);
end $$;

create table if not exists public.chat_typing (
 user_id uuid primary key references auth.users(id) on delete cascade,
 conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
 expires_at timestamptz not null
);
alter table public.chat_typing enable row level security;
create policy require_verified_mfa on public.chat_typing as restrictive for all to authenticated
  using(public.session_mfa_satisfied()) with check(public.session_mfa_satisfied());
revoke all on public.chat_typing from public,anon,authenticated;
create or replace function public.set_chat_typing(p_conversation_id uuid,p_active boolean)
returns void language plpgsql volatile security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not public.session_mfa_satisfied() then raise exception 'AUTH_REQUIRED'; end if;
 if not p_active then delete from public.chat_typing where user_id=u and conversation_id=p_conversation_id; return; end if;
 if not private.can_access_chat_conversation(p_conversation_id,u) or private.chat_dm_blocked(p_conversation_id) then raise exception 'NOT_AUTHORIZED'; end if;
 if not private.take_api_budget(u,'chat_typing',60,30) then return; end if;
 insert into public.chat_typing values(u,p_conversation_id,clock_timestamp()+interval '5 seconds')
 on conflict(user_id) do update set conversation_id=excluded.conversation_id,expires_at=excluded.expires_at;
end $$;
create or replace function public.count_chat_typing(p_conversation_id uuid)
returns integer language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.session_mfa_satisfied() or not private.can_access_chat_conversation(p_conversation_id,auth.uid()) or private.chat_dm_blocked(p_conversation_id) then return 0; end if;
 return (select count(*)::integer from public.chat_typing t where t.conversation_id=p_conversation_id and t.user_id<>auth.uid() and t.expires_at>clock_timestamp()
 and private.can_access_chat_conversation(p_conversation_id,t.user_id)
 and not exists(select 1 from public.user_blocks b where (b.blocker_id=t.user_id and b.blocked_id=auth.uid()) or (b.blocker_id=auth.uid() and b.blocked_id=t.user_id)));
end $$;
revoke all on function public.reserve_chat_attachment(uuid,text,text,integer),public.finalize_chat_attachment(uuid,text),public.list_chat_attachments(uuid,uuid[],timestamptz,uuid),public.release_chat_attachment(uuid),public.list_chat_attachment_cleanup(),public.set_chat_typing(uuid,boolean),public.count_chat_typing(uuid) from public,anon,authenticated;
grant execute on function public.reserve_chat_attachment(uuid,text,text,integer),public.finalize_chat_attachment(uuid,text),public.list_chat_attachments(uuid,uuid[],timestamptz,uuid),public.release_chat_attachment(uuid),public.list_chat_attachment_cleanup(),public.set_chat_typing(uuid,boolean),public.count_chat_typing(uuid) to authenticated;
commit;

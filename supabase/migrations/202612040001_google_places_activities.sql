-- Apply after 202611150001_ai_workspace_integration.sql.
begin;

do $$
declare idx_name text;
begin
  for idx_name in
    select c.relname
    from pg_index i
    join pg_class c on c.oid = i.indexrelid
    join pg_class t on t.oid = i.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'activity_items'
      and i.indisunique
      and not i.indisprimary
      and c.relname <> 'activity_items_collection_external_active_uidx'
      and pg_get_indexdef(i.indexrelid) ~* '\yexternal_id\y'
  loop
    execute format('drop index if exists public.%I', idx_name);
  end loop;
end $$;

create unique index if not exists activity_items_collection_external_active_uidx
  on public.activity_items(collection_id, type, external_source, external_id)
  where external_id is not null and external_source is not null and deleted_at is null;

create or replace function public.activity_restore_external_identity() returns trigger
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if old.deleted_at is not null and new.deleted_at is null
    and new.external_id is not null and new.external_source is not null then
    perform 1 from public.module_collections c where c.id = new.collection_id for update;
    if exists(
      select 1 from public.activity_items i
      where i.collection_id = new.collection_id
        and i.type = new.type
        and i.external_source = new.external_source
        and i.external_id = new.external_id
        and i.deleted_at is null
        and i.id <> new.id
    ) then
      new.external_id := null;
    end if;
  end if;
  return new;
end $$;

revoke all on function public.activity_restore_external_identity() from public,anon,authenticated;
drop trigger if exists activity_restore_external_identity on public.activity_items;
create trigger activity_restore_external_identity
  before update of deleted_at on public.activity_items
  for each row execute function public.activity_restore_external_identity();

create or replace function public.activity_library_mutate(wid uuid, operation text, rid uuid, payload jsonb default '{}'::jsonb, expected_version integer default null) returns jsonb
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $_$
#variable_conflict error
declare cid uuid:=public.activity_library_context(wid); group_row activity_collections; item_row activity_items;
  target_group uuid; chosen uuid[]; item_title text; item_type text; source_name text; external_key text; was_present boolean:=false; response jsonb;
  next_notes text;
begin
  if not public.collection_write(cid) then raise exception 'ACTIVITY_ACCESS_DENIED' using errcode='42501'; end if;
  if rid is null or jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text)>25000 then raise exception 'INVALID_ACTIVITY_INPUT'; end if;
  perform 1 from module_collections c where c.id=cid for update;
  if operation like 'collection.%' then
    select * into group_row from activity_collections g where g.id=rid for update;
    if group_row.id is not null and group_row.collection_id<>cid then raise exception 'ACTIVITY_ACCESS_DENIED' using errcode='42501'; end if;
    if operation='collection.create' and group_row.id is not null then return jsonb_build_object('collection',to_jsonb(group_row)); end if;
    if operation<>'collection.create' and (group_row.id is null or expected_version is distinct from group_row.version) then raise exception 'SHARING_CONFLICT'; end if;
    if operation in ('collection.create','collection.update') then
      if coalesce(length(btrim(payload->>'name')),0) not between 1 and 80 or coalesce(payload->>'color','#64748B')!~'^#[0-9A-Fa-f]{6}$' then raise exception 'INVALID_ACTIVITY_INPUT'; end if;
      if operation='collection.create' then
        insert into activity_collections(id,collection_id,name,color) values(rid,cid,btrim(payload->>'name'),coalesce(payload->>'color','#64748B')) returning * into group_row;
      else
        if group_row.archived_at is not null then raise exception 'ACTIVITY_COLLECTION_ARCHIVED'; end if;
        update activity_collections g set name=btrim(payload->>'name'),color=coalesce(payload->>'color',g.color),version=g.version+1 where g.id=rid returning * into group_row;
      end if;
    elsif operation in ('collection.archive','collection.restore') then
      update activity_collections g set archived_at=case when operation='collection.archive' then clock_timestamp() else null end,version=g.version+1 where g.id=rid returning * into group_row;
    else raise exception 'INVALID_ACTIVITY_INPUT'; end if;
    perform public.sharing_notify('collection:'||cid::text||':'||(select c.epoch from module_collections c where c.id=cid)::text,jsonb_build_object('table','activity_items','id',rid,'operation','UPDATE'));
    return jsonb_build_object('collection',to_jsonb(group_row));
  end if;
  if operation='item.add' then
    target_group:=nullif(payload->>'group_id','')::uuid;
    if target_group is not null and not exists(select 1 from activity_collections g where g.id=target_group and g.collection_id=cid and g.archived_at is null) then raise exception 'ACTIVITY_COLLECTION_ARCHIVED'; end if;
    item_title:=btrim(payload->>'title'); item_type:=payload->>'type'; source_name:=coalesce(payload->>'external_source','manual'); external_key:=nullif(payload->>'external_id','');
    if coalesce(length(item_title),0) not between 1 and 240 or coalesce(item_type,'') not in ('movie','series','book','place')
      or source_name not in ('manual','tmdb','openlibrary','photon','google_places','tomtom') or length(coalesce(external_key,''))>300
      or length(coalesce(payload->>'subtitle',''))>500 or length(coalesce(payload->>'notes',''))>10000
      or (payload ? 'meta' and jsonb_typeof(payload->'meta') is distinct from 'object')
      or (nullif(payload->>'image_url','') is not null and (length(payload->>'image_url')>2000 or payload->>'image_url'!~'^https://[^[:space:]]+$')) then raise exception 'INVALID_ACTIVITY_INPUT'; end if;
    select * into item_row from activity_items i where i.id=rid and i.deleted_at is null for update;
    if item_row.id is not null and item_row.collection_id<>cid then raise exception 'ACTIVITY_ACCESS_DENIED' using errcode='42501'; end if;
    if item_row.id is null and external_key is not null then
      select * into item_row from activity_items i where i.collection_id=cid and i.type=item_type and i.external_source=source_name and i.external_id=external_key and i.deleted_at is null for update;
    end if;
    if item_row.id is null and source_name='manual' then
      select * into item_row from activity_items i where i.collection_id=cid and i.type=item_type and i.external_source='manual' and lower(btrim(i.title))=lower(item_title) and i.deleted_at is null order by i.created_at limit 1 for update;
    end if;
    if item_row.id is null then
      insert into activity_items(id,user_id,workspace_id,collection_id,type,title,subtitle,image_url,external_id,external_source,meta,status,notes)
      values(rid,auth.uid(),wid,cid,item_type,item_title,nullif(payload->>'subtitle',''),nullif(payload->>'image_url',''),external_key,source_name,coalesce(payload->'meta','{}'),'want',nullif(payload->>'notes','')) returning * into item_row;
    else was_present:=target_group is null or exists(select 1 from activity_collection_items m where m.group_id=target_group and m.item_id=item_row.id); end if;
    if target_group is not null then
      insert into activity_collection_items(group_id,item_id,collection_id) values(target_group,item_row.id,cid) on conflict do nothing;
      if not was_present then update activity_items i set updated_at=clock_timestamp() where i.id=item_row.id returning * into item_row; end if;
    end if;
  elsif operation in ('item.status','item.collections','item.notes') then
    select * into item_row from activity_items i where i.id=rid and i.collection_id=cid and i.deleted_at is null for update;
    if item_row.id is null then raise exception 'ACTIVITY_ACCESS_DENIED' using errcode='42501'; end if;
    if expected_version is distinct from item_row.version then raise exception 'SHARING_CONFLICT'; end if;
    if operation='item.status' then
      if coalesce(payload->>'status','') not in ('want','done') then raise exception 'INVALID_ACTIVITY_INPUT'; end if;
      update activity_items i set status=payload->>'status',updated_at=clock_timestamp() where i.id=rid returning * into item_row;
    elsif operation='item.notes' then
      if length(coalesce(payload->>'notes',''))>10000 then raise exception 'INVALID_ACTIVITY_INPUT'; end if;
      next_notes := public.ai_apply_note_write_mode(item_row.notes, coalesce(payload->>'notes',''), coalesce(payload->>'write_mode','replace'), payload->>'section_heading', 'plain');
      update activity_items i set notes=nullif(next_notes,''),updated_at=clock_timestamp() where i.id=rid returning * into item_row;
    else
      if jsonb_typeof(payload->'group_ids') is distinct from 'array' or jsonb_array_length(payload->'group_ids')>50 then raise exception 'INVALID_ACTIVITY_INPUT'; end if;
      if payload ? 'notes' and length(coalesce(payload->>'notes',''))>10000 then raise exception 'INVALID_ACTIVITY_INPUT'; end if;
      if payload ? 'image_url' and nullif(payload->>'image_url','') is not null and (length(payload->>'image_url')>2000 or payload->>'image_url'!~'^https://[^[:space:]]+$') then raise exception 'INVALID_ACTIVITY_INPUT'; end if;
      select coalesce(array_agg(distinct value::uuid),'{}') into chosen from jsonb_array_elements_text(payload->'group_ids');
      if exists(select 1 from unnest(chosen) requested where requested is null or not exists(select 1 from activity_collections g where g.id=requested and g.collection_id=cid and (g.archived_at is null or exists(select 1 from activity_collection_items m where m.group_id=g.id and m.item_id=rid)))) then raise exception 'ACTIVITY_COLLECTION_ARCHIVED'; end if;
      delete from activity_collection_items m where m.item_id=rid and not(m.group_id=any(chosen));
      insert into activity_collection_items(group_id,item_id,collection_id) select g,rid,cid from unnest(chosen) g on conflict do nothing;
      update activity_items i set
        notes=case when payload ? 'notes' then nullif(payload->>'notes','') else i.notes end,
        image_url=case when payload ? 'image_url' then nullif(btrim(payload->>'image_url'),'') else i.image_url end,
        updated_at=clock_timestamp()
      where i.id=rid returning * into item_row;
    end if;
  else raise exception 'INVALID_ACTIVITY_INPUT'; end if;
  select jsonb_build_object('item',to_jsonb(item_row),'already_exists',was_present,'group_ids',coalesce((select jsonb_agg(m.group_id) from activity_collection_items m where m.item_id=item_row.id),'[]')) into response;
  return response;
end $_$;

revoke all on function public.activity_library_mutate(uuid,text,uuid,jsonb,integer) from public,anon;
grant execute on function public.activity_library_mutate(uuid,text,uuid,jsonb,integer) to authenticated;

create or replace function public.consume_edge_budget(uid uuid, operation text) returns boolean
language plpgsql security definer
set search_path to 'pg_catalog', 'public'
as $$
declare quota integer;
begin
  quota:=case operation
    when 'finance-prices' then 20
    when 'send-periodic-reminder' then 30
    when 'ai-assistant' then 60
    when 'place-search' then 30
    when 'place-photo' then 60
    else null
  end;
  if uid is null or quota is null then raise exception 'INVALID_BUDGET' using errcode='22023'; end if;
  return private.take_api_budget(uid,operation,60,quota);
end $$;

revoke all on function public.consume_edge_budget(uuid,text) from public,anon,authenticated;
grant execute on function public.consume_edge_budget(uuid,text) to service_role;

notify pgrst, 'reload schema';
commit;

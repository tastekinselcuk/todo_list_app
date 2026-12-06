-- Apply after 202612040003_google_places_activities.sql.
begin;

do $$
declare con_name text;
begin
  for con_name in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'activity_items'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ~* '\ytype\y'
  loop
    execute format('alter table public.activity_items drop constraint if exists %I', con_name);
  end loop;
end $$;

alter table public.activity_items
  add constraint activity_items_type_check
  check (type in ('movie', 'series', 'place', 'book', 'custom'));

create table if not exists public.activity_custom_categories (
  id uuid primary key,
  collection_id uuid not null references public.module_collections(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 40),
  color text not null default '#64748B' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  want_label text not null default 'Bekliyor' check (length(btrim(want_label)) between 1 and 30),
  done_label text not null default 'Tamamlandı' check (length(btrim(done_label)) between 1 and 30),
  created_at timestamptz not null default clock_timestamp(),
  unique (id, collection_id)
);

create unique index if not exists activity_custom_category_name_idx
  on public.activity_custom_categories (collection_id, lower(btrim(name)));

alter table public.activity_custom_categories enable row level security;
revoke all on public.activity_custom_categories from public, anon, authenticated;
grant select on public.activity_custom_categories to authenticated;

drop policy if exists activity_custom_category_read on public.activity_custom_categories;
create policy activity_custom_category_read on public.activity_custom_categories
  for select to authenticated using (public.collection_access(collection_id));

drop policy if exists require_verified_mfa on public.activity_custom_categories;
create policy require_verified_mfa on public.activity_custom_categories
  as restrictive for all to authenticated
  using ((select public.session_mfa_satisfied()))
  with check ((select public.session_mfa_satisfied()));

create or replace function public.activity_library_load(wid uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare cid uuid := public.activity_library_context(wid);
begin
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at desc, i.id) from activity_items i where i.collection_id = cid and i.deleted_at is null), '[]'),
    'collections', coalesce((select jsonb_agg(to_jsonb(g) order by g.created_at, g.id) from activity_collections g where g.collection_id = cid), '[]'),
    'memberships', coalesce((select jsonb_agg(jsonb_build_object('group_id', m.group_id, 'item_id', m.item_id)) from activity_collection_items m join activity_items i on i.id = m.item_id where m.collection_id = cid and i.deleted_at is null), '[]'),
    'categories', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at, c.id) from activity_custom_categories c where c.collection_id = cid), '[]')
  );
end $$;

revoke all on function public.activity_library_load(uuid) from public, anon;
grant execute on function public.activity_library_load(uuid) to authenticated;

create or replace function public.activity_library_mutate(
  wid uuid,
  operation text,
  rid uuid,
  payload jsonb default '{}'::jsonb,
  expected_version integer default null
) returns jsonb
language plpgsql security definer
set search_path to 'public', 'pg_temp'
as $_$
#variable_conflict error
declare
  cid uuid := public.activity_library_context(wid);
  group_row activity_collections;
  new_group_row activity_collections;
  cat_row activity_custom_categories;
  item_row activity_items;
  target_group uuid;
  new_group_id uuid;
  chosen uuid[];
  item_title text;
  item_type text;
  source_name text;
  external_key text;
  custom_cat_id text;
  was_present boolean := false;
  response jsonb;
  next_notes text;
  next_meta jsonb;
  raw_link text;
  base_name text;
  candidate_name text;
  copy_suffix integer;
begin
  if not public.collection_write(cid) then raise exception 'ACTIVITY_ACCESS_DENIED' using errcode='42501'; end if;
  if rid is null or jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text) > 25000 then
    raise exception 'INVALID_ACTIVITY_INPUT';
  end if;
  perform 1 from module_collections c where c.id = cid for update;

  if operation like 'collection.%' then
    select * into group_row from activity_collections g where g.id = rid for update;
    if group_row.id is not null and group_row.collection_id <> cid then
      raise exception 'ACTIVITY_ACCESS_DENIED' using errcode='42501';
    end if;
    if operation = 'collection.create' and group_row.id is not null then
      return jsonb_build_object('collection', to_jsonb(group_row));
    end if;
    if operation <> 'collection.create' and (group_row.id is null or expected_version is distinct from group_row.version) then
      raise exception 'SHARING_CONFLICT';
    end if;

    if operation in ('collection.create', 'collection.update') then
      if coalesce(length(btrim(payload->>'name')), 0) not between 1 and 80
        or coalesce(payload->>'color', '#64748B') !~ '^#[0-9A-Fa-f]{6}$' then
        raise exception 'INVALID_ACTIVITY_INPUT';
      end if;
      if operation = 'collection.create' then
        insert into activity_collections(id, collection_id, name, color)
        values(rid, cid, btrim(payload->>'name'), coalesce(payload->>'color', '#64748B'))
        returning * into group_row;
      else
        if group_row.archived_at is not null then raise exception 'ACTIVITY_COLLECTION_ARCHIVED'; end if;
        update activity_collections g
        set name = btrim(payload->>'name'), color = coalesce(payload->>'color', g.color), version = g.version + 1
        where g.id = rid
        returning * into group_row;
      end if;
    elsif operation in ('collection.archive', 'collection.restore') then
      update activity_collections g
      set archived_at = case when operation = 'collection.archive' then clock_timestamp() else null end,
          version = g.version + 1
      where g.id = rid
      returning * into group_row;
    elsif operation = 'collection.duplicate' then
      new_group_id := coalesce(nullif(payload->>'new_id', '')::uuid, gen_random_uuid());
      select * into new_group_row from activity_collections g where g.id = new_group_id for update;
      if new_group_row.id is not null then
        if new_group_row.collection_id <> cid then raise exception 'ACTIVITY_ACCESS_DENIED' using errcode='42501'; end if;
        return jsonb_build_object(
          'collection', to_jsonb(new_group_row),
          'memberships', coalesce((select jsonb_agg(jsonb_build_object('group_id', m.group_id, 'item_id', m.item_id)) from activity_collection_items m where m.group_id = new_group_id and m.collection_id = cid), '[]')
        );
      end if;
      base_name := nullif(btrim(payload->>'name'), '');
      if base_name is null then
        base_name := left(group_row.name, 72) || ' (Kopya)';
      end if;
      candidate_name := left(base_name, 80);
      copy_suffix := 2;
      while exists(
        select 1 from activity_collections g
        where g.collection_id = cid and g.archived_at is null and lower(btrim(g.name)) = lower(btrim(candidate_name))
      ) loop
        candidate_name := left(base_name, 79 - length(copy_suffix::text)) || ' ' || copy_suffix::text;
        copy_suffix := copy_suffix + 1;
      end loop;
      insert into activity_collections(id, collection_id, name, color)
      values(new_group_id, cid, candidate_name, group_row.color)
      returning * into new_group_row;
      insert into activity_collection_items(group_id, item_id, collection_id)
      select new_group_id, m.item_id, cid
      from activity_collection_items m
      join activity_items i on i.id = m.item_id
      where m.group_id = rid and m.collection_id = cid and i.deleted_at is null
      on conflict do nothing;
      perform public.sharing_notify(
        'collection:' || cid::text || ':' || (select c.epoch from module_collections c where c.id = cid)::text,
        jsonb_build_object('table', 'activity_items', 'id', new_group_id, 'operation', 'INSERT')
      );
      return jsonb_build_object(
        'collection', to_jsonb(new_group_row),
        'memberships', coalesce((select jsonb_agg(jsonb_build_object('group_id', m.group_id, 'item_id', m.item_id)) from activity_collection_items m where m.group_id = new_group_id and m.collection_id = cid), '[]')
      );
    elsif operation = 'collection.delete' then
      delete from activity_collections g where g.id = rid and g.collection_id = cid;
      perform public.sharing_notify(
        'collection:' || cid::text || ':' || (select c.epoch from module_collections c where c.id = cid)::text,
        jsonb_build_object('table', 'activity_items', 'id', rid, 'operation', 'DELETE')
      );
      return jsonb_build_object('deleted_collection_id', rid);
    else
      raise exception 'INVALID_ACTIVITY_INPUT';
    end if;

    perform public.sharing_notify(
      'collection:' || cid::text || ':' || (select c.epoch from module_collections c where c.id = cid)::text,
      jsonb_build_object('table', 'activity_items', 'id', rid, 'operation', 'UPDATE')
    );
    return jsonb_build_object('collection', to_jsonb(group_row));
  end if;

  if operation like 'category.%' then
    select * into cat_row from activity_custom_categories c where c.id = rid for update;
    if cat_row.id is not null and cat_row.collection_id <> cid then
      raise exception 'ACTIVITY_ACCESS_DENIED' using errcode='42501';
    end if;
    if operation = 'category.create' then
      if cat_row.id is not null then return jsonb_build_object('category', to_jsonb(cat_row)); end if;
      if coalesce(length(btrim(payload->>'name')), 0) not between 1 and 40
        or coalesce(payload->>'color', '#64748B') !~ '^#[0-9A-Fa-f]{6}$'
        or length(btrim(coalesce(nullif(payload->>'want_label', ''), 'Bekliyor'))) not between 1 and 30
        or length(btrim(coalesce(nullif(payload->>'done_label', ''), 'Tamamlandı'))) not between 1 and 30 then
        raise exception 'INVALID_ACTIVITY_INPUT';
      end if;
      insert into activity_custom_categories(id, collection_id, name, color, want_label, done_label)
      values(
        rid,
        cid,
        btrim(payload->>'name'),
        coalesce(payload->>'color', '#64748B'),
        btrim(coalesce(nullif(payload->>'want_label', ''), 'Bekliyor')),
        btrim(coalesce(nullif(payload->>'done_label', ''), 'Tamamlandı'))
      )
      returning * into cat_row;
      perform public.sharing_notify(
        'collection:' || cid::text || ':' || (select c.epoch from module_collections c where c.id = cid)::text,
        jsonb_build_object('table', 'activity_items', 'id', rid, 'operation', 'UPDATE')
      );
      return jsonb_build_object('category', to_jsonb(cat_row));
    elsif operation = 'category.delete' then
      if cat_row.id is null then raise exception 'SHARING_CONFLICT'; end if;
      delete from activity_custom_categories c where c.id = rid and c.collection_id = cid;
      perform public.sharing_notify(
        'collection:' || cid::text || ':' || (select c.epoch from module_collections c where c.id = cid)::text,
        jsonb_build_object('table', 'activity_items', 'id', rid, 'operation', 'DELETE')
      );
      return jsonb_build_object('deleted_category_id', rid);
    else
      raise exception 'INVALID_ACTIVITY_INPUT';
    end if;
  end if;

  if operation = 'item.add' then
    target_group := nullif(payload->>'group_id', '')::uuid;
    if target_group is not null and not exists(select 1 from activity_collections g where g.id = target_group and g.collection_id = cid and g.archived_at is null) then
      raise exception 'ACTIVITY_COLLECTION_ARCHIVED';
    end if;
    item_title := btrim(payload->>'title');
    item_type := payload->>'type';
    source_name := coalesce(payload->>'external_source', 'manual');
    external_key := nullif(payload->>'external_id', '');
    if coalesce(length(item_title), 0) not between 1 and 240
      or coalesce(item_type, '') not in ('movie', 'series', 'book', 'place', 'custom')
      or source_name not in ('manual', 'tmdb', 'openlibrary', 'photon', 'google_places', 'tomtom')
      or length(coalesce(external_key, '')) > 300
      or length(coalesce(payload->>'subtitle', '')) > 500
      or length(coalesce(payload->>'notes', '')) > 10000
      or (payload ? 'meta' and jsonb_typeof(payload->'meta') is distinct from 'object')
      or (nullif(payload->>'image_url', '') is not null and (length(payload->>'image_url') > 2000 or payload->>'image_url' !~ '^https://[^[:space:]]+$'))
      or (nullif(payload->'meta'->>'linkUrl', '') is not null and (length(payload->'meta'->>'linkUrl') > 2000 or payload->'meta'->>'linkUrl' !~ '^https://[^[:space:]]+$')) then
      raise exception 'INVALID_ACTIVITY_INPUT';
    end if;
    select * into item_row from activity_items i where i.id = rid and i.deleted_at is null for update;
    if item_row.id is not null and item_row.collection_id <> cid then raise exception 'ACTIVITY_ACCESS_DENIED' using errcode='42501'; end if;
    if item_row.id is null and external_key is not null then
      select * into item_row from activity_items i
      where i.collection_id = cid and i.type = item_type and i.external_source = source_name and i.external_id = external_key and i.deleted_at is null
      for update;
    end if;
    if item_row.id is null and source_name = 'manual' then
      custom_cat_id := coalesce(payload->'meta'->>'customCategoryId', '');
      select * into item_row from activity_items i
      where i.collection_id = cid
        and i.type = item_type
        and i.external_source = 'manual'
        and lower(btrim(i.title)) = lower(item_title)
        and (item_type <> 'custom' or coalesce(i.meta->>'customCategoryId', '') = custom_cat_id)
        and i.deleted_at is null
      order by i.created_at limit 1 for update;
    end if;
    if item_row.id is null then
      insert into activity_items(id, user_id, workspace_id, collection_id, type, title, subtitle, image_url, external_id, external_source, meta, status, notes)
      values(rid, auth.uid(), wid, cid, item_type, item_title, nullif(payload->>'subtitle', ''), nullif(payload->>'image_url', ''), external_key, source_name, coalesce(payload->'meta', '{}'), 'want', nullif(payload->>'notes', ''))
      returning * into item_row;
    else
      was_present := target_group is null or exists(select 1 from activity_collection_items m where m.group_id = target_group and m.item_id = item_row.id);
    end if;
    if target_group is not null then
      insert into activity_collection_items(group_id, item_id, collection_id) values(target_group, item_row.id, cid) on conflict do nothing;
      if not was_present then
        update activity_items i set updated_at = clock_timestamp() where i.id = item_row.id returning * into item_row;
      end if;
    end if;
  elsif operation in ('item.status', 'item.collections', 'item.notes') then
    select * into item_row from activity_items i where i.id = rid and i.collection_id = cid and i.deleted_at is null for update;
    if item_row.id is null then raise exception 'ACTIVITY_ACCESS_DENIED' using errcode='42501'; end if;
    if expected_version is distinct from item_row.version then raise exception 'SHARING_CONFLICT'; end if;
    if operation = 'item.status' then
      if coalesce(payload->>'status', '') not in ('want', 'done') then raise exception 'INVALID_ACTIVITY_INPUT'; end if;
      update activity_items i set status = payload->>'status', updated_at = clock_timestamp() where i.id = rid returning * into item_row;
    elsif operation = 'item.notes' then
      if length(coalesce(payload->>'notes', '')) > 10000 then raise exception 'INVALID_ACTIVITY_INPUT'; end if;
      next_notes := public.ai_apply_note_write_mode(item_row.notes, coalesce(payload->>'notes', ''), coalesce(payload->>'write_mode', 'replace'), payload->>'section_heading', 'plain');
      update activity_items i set notes = nullif(next_notes, ''), updated_at = clock_timestamp() where i.id = rid returning * into item_row;
    else
      if jsonb_typeof(payload->'group_ids') is distinct from 'array' or jsonb_array_length(payload->'group_ids') > 50 then
        raise exception 'INVALID_ACTIVITY_INPUT';
      end if;
      if payload ? 'subtitle' and length(coalesce(payload->>'subtitle', '')) > 500 then raise exception 'INVALID_ACTIVITY_INPUT'; end if;
      if payload ? 'notes' and length(coalesce(payload->>'notes', '')) > 10000 then raise exception 'INVALID_ACTIVITY_INPUT'; end if;
      if payload ? 'image_url' and nullif(btrim(payload->>'image_url'), '') is not null
        and (length(btrim(payload->>'image_url')) > 2000 or btrim(payload->>'image_url') !~ '^https://[^[:space:]]+$') then
        raise exception 'INVALID_ACTIVITY_INPUT';
      end if;
      if payload ? 'link_url' and nullif(btrim(payload->>'link_url'), '') is not null
        and (length(btrim(payload->>'link_url')) > 2000 or btrim(payload->>'link_url') !~ '^https://[^[:space:]]+$') then
        raise exception 'INVALID_ACTIVITY_INPUT';
      end if;
      select coalesce(array_agg(distinct value::uuid), '{}') into chosen from jsonb_array_elements_text(payload->'group_ids');
      if exists(select 1 from unnest(chosen) requested where requested is null or not exists(select 1 from activity_collections g where g.id = requested and g.collection_id = cid and (g.archived_at is null or exists(select 1 from activity_collection_items m where m.group_id = g.id and m.item_id = rid)))) then
        raise exception 'ACTIVITY_COLLECTION_ARCHIVED';
      end if;
      delete from activity_collection_items m where m.item_id = rid and not (m.group_id = any(chosen));
      insert into activity_collection_items(group_id, item_id, collection_id) select g, rid, cid from unnest(chosen) g on conflict do nothing;
      next_meta := coalesce(item_row.meta, '{}'::jsonb);
      if payload ? 'link_url' then
        raw_link := nullif(btrim(payload->>'link_url'), '');
        if raw_link is null then
          next_meta := next_meta - 'linkUrl';
        else
          next_meta := jsonb_set(next_meta, '{linkUrl}', to_jsonb(raw_link), true);
        end if;
      end if;
      update activity_items i set
        subtitle = case when payload ? 'subtitle' then nullif(btrim(payload->>'subtitle'), '') else i.subtitle end,
        notes = case when payload ? 'notes' then nullif(payload->>'notes', '') else i.notes end,
        image_url = case when payload ? 'image_url' then nullif(btrim(payload->>'image_url'), '') else i.image_url end,
        meta = next_meta,
        updated_at = clock_timestamp()
      where i.id = rid returning * into item_row;
    end if;
  else
    raise exception 'INVALID_ACTIVITY_INPUT';
  end if;

  select jsonb_build_object(
    'item', to_jsonb(item_row),
    'already_exists', was_present,
    'group_ids', coalesce((select jsonb_agg(m.group_id) from activity_collection_items m where m.item_id = item_row.id), '[]')
  ) into response;
  return response;
end $_$;

revoke all on function public.activity_library_mutate(uuid, text, uuid, jsonb, integer) from public, anon;
grant execute on function public.activity_library_mutate(uuid, text, uuid, jsonb, integer) to authenticated;

notify pgrst, 'reload schema';
commit;

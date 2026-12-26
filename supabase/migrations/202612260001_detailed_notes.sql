begin;

alter table public.todos
  add column note_tags text[] not null default '{}' check (cardinality(note_tags)<=40 and octet_length(note_tags::text)<=4096),
  add column note_pinned boolean not null default false,
  add column note_archived boolean not null default false,
  add column note_import_key text check (note_import_key ~ '^[0-9a-f]{64}$');

create table public.todo_revisions (
  note_id uuid not null references public.todos(id) on delete cascade,
  collection_id uuid not null,
  version integer not null,
  saved_at timestamptz not null default now(),
  title text not null,
  description text,
  category_id uuid,
  note_tags text[] not null,
  primary key(note_id,version)
);
alter table public.todo_revisions enable row level security;
revoke all on public.todo_revisions from public,anon,authenticated;
grant select on public.todo_revisions to authenticated;
create policy note_revision_editors on public.todo_revisions for select to authenticated
using (public.collection_write(collection_id) and exists (
  select 1 from public.todos n where n.id=note_id and n.collection_id=todo_revisions.collection_id
));

-- Each successful row and its receipt commit together. Retries cannot append the same payload twice.
create table public.todo_import_receipts (
  collection_id uuid not null references public.module_collections(id) on delete cascade,
  import_key text not null,
  primary key(collection_id,import_key)
);
alter table public.todo_import_receipts enable row level security;
revoke all on public.todo_import_receipts from public,anon,authenticated;

create policy require_verified_mfa on public.todo_revisions as restrictive for all to authenticated
using ((select public.session_mfa_satisfied())) with check ((select public.session_mfa_satisfied()));
create policy require_verified_mfa on public.todo_import_receipts as restrictive for all to authenticated
using ((select public.session_mfa_satisfied())) with check ((select public.session_mfa_satisfied()));

create function public.capture_todo_revision() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.note_import_key is not null and (tg_op='INSERT' or new.note_import_key is distinct from old.note_import_key) then
    insert into public.todo_import_receipts values(new.collection_id,new.note_import_key)
    on conflict do nothing;
    if not found then raise exception 'NOTE_ALREADY_IMPORTED'; end if;
  end if;
  if tg_op='UPDATE' and (old.title,old.description,old.category_id,old.note_tags)
      is distinct from (new.title,new.description,new.category_id,new.note_tags) then
    insert into public.todo_revisions(note_id,collection_id,version,title,description,category_id,note_tags)
    values(old.id,old.collection_id,old.version,old.title,old.description,old.category_id,old.note_tags);
    delete from public.todo_revisions where note_id=old.id and version in (
      select version from public.todo_revisions where note_id=old.id order by version desc offset 30
    );
  end if;
  new.note_import_key:=null;
  return new;
end;
$$;
revoke all on function public.capture_todo_revision() from public,anon,authenticated;
create trigger zz_capture_todo_revision before insert or update on public.todos
for each row execute function public.capture_todo_revision();
notify pgrst,'reload schema';
commit;

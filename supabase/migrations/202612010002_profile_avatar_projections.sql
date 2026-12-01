-- Forward-only profile projection update. The original identity migration is
-- immutable; avatar storage and validation were introduced by later migrations.
begin;

create or replace function private.ensure_profile_rows(uid uuid)
returns void
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  meta jsonb;
  dname text;
  tone text;
  av_url text;
begin
  if not exists (select 1 from public.profiles where id = uid) then
    select u.raw_user_meta_data into meta from auth.users u where u.id = uid;
    dname := left(coalesce(
      nullif(btrim(meta->>'full_name'), ''),
      nullif(btrim(meta->>'name'), ''),
      ''
    ), 80);
    tone := case
      when (meta->>'avatar_tone') in ('slate', 'indigo', 'emerald', 'amber', 'rose')
        then meta->>'avatar_tone'
      else 'slate'
    end;
    av_url := coalesce(nullif(btrim(meta->>'avatar_url'), ''), nullif(btrim(meta->>'picture'), ''), '');
    if not private.is_valid_profile_avatar_url(av_url) then
      av_url := '';
    end if;
    insert into public.profiles (id, display_name, avatar_tone, avatar_url)
    values (uid, dname, tone, av_url)
    on conflict (id) do nothing;
  end if;

  insert into public.user_social_settings (user_id)
  values (uid)
  on conflict (user_id) do nothing;
end;
$$;

create or replace function private.build_my_profile_json(uid uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select jsonb_build_object(
    'id', p.id,
    'username', p.username,
    'display_name', p.display_name,
    'avatar_tone', p.avatar_tone,
    'avatar_url', p.avatar_url,
    'bio', p.bio,
    'username_changed_at', p.username_changed_at,
    'can_change_username_at',
      case
        when p.username_changed_at is null then null
        else p.username_changed_at + interval '30 days'
      end,
    'discoverability', s.discoverability,
    'allow_invites_from', s.allow_invites_from,
    'show_focus_status', s.show_focus_status,
    'updated_at', p.updated_at
  )
  from public.profiles p
  join public.user_social_settings s on s.user_id = p.id
  where p.id = uid;
$$;

create or replace function public.search_profiles(
  p_query text,
  p_limit integer default 8
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  norm text := private.normalize_username(p_query);
  escaped_prefix text;
  safe_limit integer := least(greatest(coalesce(p_limit, 8), 1), 10);
  results jsonb;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;

  if not private.take_api_budget(uid, 'profile_search', 60, 30) then
    raise exception 'RATE_LIMITED' using errcode = 'P0001';
  end if;

  if length(norm) < 2 or length(norm) > 24 then
    return '[]'::jsonb;
  end if;

  -- Escape LIKE wildcards so % or _ in input cannot widen the search
  escaped_prefix := replace(replace(replace(norm, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  select coalesce(jsonb_agg(row_json), '[]'::jsonb)
  into results
  from (
    select jsonb_build_object(
      'id', p.id,
      'username', p.username,
      'display_name', p.display_name,
      'avatar_tone', p.avatar_tone,
      'avatar_url', p.avatar_url
    ) as row_json
    from public.profiles p
    join public.user_social_settings s on s.user_id = p.id
    where p.id <> uid
      and p.username is not null
      and (
        (s.discoverability = 'everyone' and p.username like escaped_prefix escape '\')
        or (s.discoverability = 'exact_only' and p.username = norm)
      )
      and not exists (
        select 1 from public.user_blocks b
        where (b.blocker_id = uid and b.blocked_id = p.id)
           or (b.blocker_id = p.id and b.blocked_id = uid)
      )
    order by
      (p.username = norm) desc,
      length(p.username) asc,
      p.username asc
    limit safe_limit
  ) sub;

  return results;
end;
$$;

create or replace function public.list_blocked_users()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, private, pg_temp
as $$
declare
  uid uuid := auth.uid();
  results jsonb;
begin
  if uid is null or not public.session_mfa_satisfied() then
    raise exception 'PROFILE_ACCESS_DENIED' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.blocked_id,
    'username', p.username,
    'display_name', coalesce(p.display_name, ''),
    'avatar_tone', coalesce(p.avatar_tone, 'slate'),
    'avatar_url', coalesce(p.avatar_url, ''),
    'blocked_at', b.created_at
  ) order by b.created_at desc), '[]'::jsonb)
  into results
  from public.user_blocks b
  left join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = uid;

  return results;
end;
$$;

revoke all on function private.ensure_profile_rows(uuid) from public, anon, authenticated;
revoke all on function private.build_my_profile_json(uuid) from public, anon, authenticated;
revoke all on function public.search_profiles(text, integer) from public, anon, authenticated;
revoke all on function public.list_blocked_users() from public, anon, authenticated;
grant execute on function public.search_profiles(text, integer) to authenticated;
grant execute on function public.list_blocked_users() to authenticated;

commit;

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')

const workspacesSql = fs.readFileSync('supabase/migrations/workspaces.sql', 'utf8')
const tabSharingSql = fs.readFileSync('supabase/migrations/tab_sharing.sql', 'utf8')
const tabSharingModulesSql = fs.readFileSync('supabase/migrations/tab_sharing_modules.sql', 'utf8')
const tabSharingPermissionsSql = fs.readFileSync('supabase/migrations/tab_sharing_permissions.sql', 'utf8')
const apiBudgetsSql = fs.readFileSync('supabase/migrations/202610230001_api_budgets.sql', 'utf8')
const identitySql = fs.readFileSync('supabase/migrations/202611210001_user_profiles_identity.sql', 'utf8')
const socialSql = fs.readFileSync('supabase/migrations/202611210002_social_invitations_and_notifications.sql', 'utf8')
const focusRoomsSql = fs.readFileSync('supabase/migrations/202611210003_focus_rooms.sql', 'utf8')

const ALICE = '11111111-1111-4111-8111-111111111111'
const BOB = '22222222-2222-4222-8222-222222222222'

async function createDb() {
  const db = new PGlite()
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema if not exists auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
    create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid; $$;
    create or replace function public.session_mfa_satisfied() returns boolean language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.mfa', true), ''), 'true') = 'true'; $$;
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${ALICE}', 'alice@example.test', '{"full_name":"Alice Dev","avatar_tone":"indigo"}'),
      ('${BOB}', 'bob@example.test', '{"full_name":"Bob Builder","avatar_tone":"emerald"}');
    create table public.quick_notes (id uuid primary key default gen_random_uuid(), created_by uuid not null, content text, completed boolean default false, created_at timestamptz default now());
    create table public.code_snippets (id uuid primary key default gen_random_uuid(), created_by uuid not null, title text, code text, created_at timestamptz default now());
    create table public.categories (id uuid primary key default gen_random_uuid(), created_by uuid not null, name text, created_at timestamptz default now());
    create table public.todos (id uuid primary key default gen_random_uuid(), created_by uuid not null, category_id uuid references public.categories(id), title text, created_at timestamptz default now());
    create table public.activity_items (id uuid primary key default gen_random_uuid(), user_id uuid not null, title text, created_at timestamptz default now());
    create table public.plans (id uuid primary key default gen_random_uuid(), user_id uuid not null, title text, created_at timestamptz default now());
  `)
  await db.exec(workspacesSql)
  await db.exec(tabSharingSql)
  await db.exec(tabSharingModulesSql)
  await db.exec(tabSharingPermissionsSql)
  await db.exec(apiBudgetsSql)
  await db.exec(identitySql)
  await db.exec(socialSql)
  await db.exec(focusRoomsSql)
  return db
}

async function asUser(db, uid, fn) {
  await db.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true);`)
  return fn()
}

test('focus rooms sync server-authoritative phases, invite via @username, credit per-user participation, and transfer host on leave', async () => {
  const db = await createDb()
  try {
    await db.exec('begin')
    await asUser(db, ALICE, () => db.query("select public.claim_or_update_username('alice.focus')"))
    await db.exec('commit')
    await db.exec('begin')
    await asUser(db, BOB, () => db.query("select public.claim_or_update_username('bob.focus')"))
    await db.exec('commit')

    // 1. Alice creates room & invites Bob
    await db.exec('begin')
    const room = await asUser(db, ALICE, async () =>
      (await db.query("select public.create_focus_room('Sprint Odası', 25, 5, 'link_only') as res")).rows[0].res,
    )
    const inv = await asUser(db, ALICE, async () =>
      (await db.query(`select public.invite_user_to_focus_room('${room.id}', '${BOB}') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(room.status, 'idle')
    assert.equal(room.members.length, 1)

    // 2. Bob accepts invite -> joins room
    await db.exec('begin')
    const accepted = await asUser(db, BOB, async () =>
      (await db.query(`select public.respond_social_invitation('${inv.id}', 'accept', null) as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(accepted.kind, 'focus_room')
    assert.equal(accepted.target_id, room.id)

    // 3. Non-host (Bob) cannot control timer
    await db.exec('begin')
    await assert.rejects(
      asUser(db, BOB, () => db.query(`select public.control_focus_room('${room.id}', 'start_focus')`)),
      /HOST_REQUIRED/,
    )
    await db.exec('rollback')

    // 4. Host starts focus -> server sets phase_ends_at & creates individual participation rows
    await db.exec('begin')
    const started = await asUser(db, ALICE, async () =>
      (await db.query(`select public.control_focus_room('${room.id}', 'start_focus') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(started.status, 'focus')
    assert.equal(started.session_seq, 1)
    assert.ok(started.phase_ends_at)
    assert.equal(started.members.length, 2)

    const partCount = (await db.query(`select count(*)::int as c from public.focus_room_participations where room_id = '${room.id}' and session_seq = 1`)).rows[0].c
    assert.equal(partCount, 2)

    // 5. Pause & resume work cleanly
    await db.exec('begin')
    const paused = await asUser(db, ALICE, async () =>
      (await db.query(`select public.control_focus_room('${room.id}', 'pause') as res`)).rows[0].res,
    )
    assert.equal(paused.status, 'paused')
    assert.equal(paused.paused_phase, 'focus')
    const resumed = await asUser(db, ALICE, async () =>
      (await db.query(`select public.control_focus_room('${room.id}', 'resume') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(resumed.status, 'focus')

    // 6. Alice leaves -> host automatically transfers to Bob!
    await db.exec('begin')
    const left = await asUser(db, ALICE, async () =>
      (await db.query(`select public.leave_focus_room('${room.id}') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(left.new_host_id, BOB)

    // Bob can now end the room as the new host
    await db.exec('begin')
    const ended = await asUser(db, BOB, async () =>
      (await db.query(`select public.control_focus_room('${room.id}', 'end') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(ended.status, 'ended')
  } finally {
    await db.close()
  }
})

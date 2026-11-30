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
const teamsSql = fs.readFileSync('supabase/migrations/202611210004_teams_and_task_assignments.sql', 'utf8')

const ALICE = '11111111-1111-4111-8111-111111111111'
const BOB = '22222222-2222-4222-8222-222222222222'
const CAROL = '33333333-3333-4333-8333-333333333333'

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
      ('${ALICE}', 'alice@example.test', '{"full_name":"Alice Lead","avatar_tone":"indigo"}'),
      ('${BOB}', 'bob@example.test', '{"full_name":"Bob Eng","avatar_tone":"emerald"}'),
      ('${CAROL}', 'carol@example.test', '{"full_name":"Carol Outsider","avatar_tone":"rose"}');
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
  await db.exec(teamsSql)
  return db
}

async function asUser(db, uid, fn) {
  await db.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true);`)
  return fn()
}

test('teams support @username invitations, member-only task assignment, notifications, and RLS isolation', async () => {
  const db = await createDb()
  try {
    await db.exec('begin')
    await asUser(db, ALICE, () => db.query("select public.claim_or_update_username('alice.lead')"))
    await db.exec('commit')
    await db.exec('begin')
    await asUser(db, BOB, () => db.query("select public.claim_or_update_username('bob.eng')"))
    await db.exec('commit')

    // 1. Alice creates team & invites Bob
    await db.exec('begin')
    const team = await asUser(db, ALICE, async () =>
      (await db.query("select public.create_team('Yazılım Ekibi', 'Core platform', 'indigo') as res")).rows[0].res,
    )
    const inv = await asUser(db, ALICE, async () =>
      (await db.query(`select public.invite_user_to_team('${team.id}', '${BOB}', 'member') as res`)).rows[0].res,
    )
    await db.exec('commit')

    // 2. Bob accepts team invite
    await db.exec('begin')
    const accepted = await asUser(db, BOB, async () =>
      (await db.query(`select public.respond_social_invitation('${inv.id}', 'accept', null) as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(accepted.kind, 'team')

    // 3. Alice cannot assign a task to Carol (not a team member)
    await db.exec('begin')
    await assert.rejects(
      asUser(db, ALICE, () => db.query(`select public.create_team_task('${team.id}', 'API entegrasyonu', '${CAROL}', 'high', null, '')`)),
      /ASSIGNEE_NOT_IN_TEAM/,
    )
    await db.exec('rollback')

    // 4. Alice assigns task to Bob -> Bob sees it in "Assigned to me" + receives notification
    await db.exec('begin')
    const task = await asUser(db, ALICE, async () =>
      (await db.query(`select public.create_team_task('${team.id}', 'Ödeme API entegrasyonu', '${BOB}', 'high', null, '') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(task.assignee_id, BOB)

    await db.exec('begin')
    const bobAssigned = await asUser(db, BOB, async () =>
      (await db.query('select public.list_team_tasks(null, true) as res')).rows[0].res,
    )
    const bobNotifs = await asUser(db, BOB, async () =>
      (await db.query('select public.list_notifications(10) as res')).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(bobAssigned.length, 1)
    assert.equal(bobAssigned[0].assignee_username, 'bob.eng')
    assert.ok(bobNotifs.some((n) => n.kind === 'task_assigned'))

    // 5. Bob updates status to 'doing'
    await db.exec('begin')
    const updated = await asUser(db, BOB, async () =>
      (await db.query(`select public.update_team_task('${task.id}', 'doing', null, false, null, null) as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(updated.status, 'doing')

    // 6. Carol (non-member) cannot list team tasks
    await db.exec('begin')
    await assert.rejects(
      asUser(db, CAROL, () => db.query(`select public.list_team_tasks('${team.id}', false)`)),
      /TEAM_ACCESS_DENIED/,
    )
    await db.exec('rollback')
  } finally {
    await db.close()
  }
})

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
    create table auth.users (
      id uuid primary key,
      email text,
      raw_user_meta_data jsonb default '{}'::jsonb
    );
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    create or replace function public.session_mfa_satisfied() returns boolean language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.mfa', true), ''), 'true') = 'true';
    $$;
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${ALICE}', 'alice@example.test', '{"full_name":"Alice Dev","avatar_tone":"indigo"}'),
      ('${BOB}', 'bob@example.test', '{"full_name":"Bob Builder","avatar_tone":"emerald"}'),
      ('${CAROL}', 'carol@example.test', '{"full_name":"Carol Private","avatar_tone":"rose"}');

    -- Minimal tables required by workspaces.sql / tab_sharing.sql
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
  return db
}

async function asUser(db, uid, fn, mfa = true) {
  await db.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true); select set_config('request.jwt.claim.mfa', '${mfa}', true);`)
  return fn()
}

test('direct @username tab sharing binds collection_members atomically, enriches collection_details, and respects privacy/blocks', async () => {
  const db = await createDb()
  try {
    // Claim handles
    await db.exec('begin')
    await asUser(db, ALICE, () => db.query("select public.claim_or_update_username('alice.dev')"))
    await db.exec('commit')
    await db.exec('begin')
    await asUser(db, BOB, () => db.query("select public.claim_or_update_username('bob.dev')"))
    await db.exec('commit')
    await db.exec('begin')
    await asUser(db, CAROL, () => db.query("select public.claim_or_update_username('carol.dev')"))
    await asUser(db, CAROL, () => db.query("select public.update_social_settings('everyone', 'connections_only', true)"))
    await db.exec('commit')

    // Fetch Alice's & Bob's default workspaces
    const aliceWid = (await db.query(`select id from public.workspaces where user_id = '${ALICE}' and is_default`)).rows[0].id
    const bobWid = (await db.query(`select id from public.workspaces where user_id = '${BOB}' and is_default`)).rows[0].id

    // 1. Alice cannot invite Carol to a tab before they are connected (connections_only)
    await db.exec('begin')
    await assert.rejects(
      asUser(db, ALICE, () => db.query(`select public.invite_user_to_collection('${aliceWid}', 'detailed', '${CAROL}', 'viewer')`)),
      /CONNECTIONS_ONLY/,
    )
    await db.exec('rollback')

    // 2. Alice sends connection request to Carol; Carol accepts -> canonical connection created
    await db.exec('begin')
    const connReq = await asUser(db, ALICE, async () =>
      (await db.query(`select public.send_connection_request('${CAROL}') as res`)).rows[0].res,
    )
    await db.exec('commit')

    await db.exec('begin')
    await asUser(db, CAROL, () => db.query(`select public.respond_social_invitation('${connReq.id}', 'accept', null)`))
    const carolConns = await asUser(db, CAROL, async () =>
      (await db.query('select public.list_my_connections() as res')).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(carolConns.length, 1)
    assert.equal(carolConns[0].username, 'alice.dev')

    // 3. Alice invites Bob to 'detailed' tab as editor
    await db.exec('begin')
    const tabInv = await asUser(db, ALICE, async () =>
      (await db.query(`select public.invite_user_to_collection('${aliceWid}', 'detailed', '${BOB}', 'editor') as res`)).rows[0].res,
    )
    const detailsBefore = await asUser(db, ALICE, async () =>
      (await db.query(`select public.collection_details('${tabInv.collection_id}') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(detailsBefore.direct_invites.length, 1)
    assert.equal(detailsBefore.direct_invites[0].username, 'bob.dev')
    assert.equal(detailsBefore.members[0].username, 'alice.dev')

    // 4. Bob sees incoming invitation & notification, then accepts into his default workspace
    await db.exec('begin')
    const bobInvites = await asUser(db, BOB, async () =>
      (await db.query('select public.list_my_invitations() as res')).rows[0].res,
    )
    assert.equal(bobInvites.incoming.length, 1)
    assert.equal(bobInvites.incoming[0].module, 'detailed')

    const accepted = await asUser(db, BOB, async () =>
      (await db.query(`select public.respond_social_invitation('${tabInv.id}', 'accept', '${bobWid}') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(accepted.status, 'accepted')
    assert.equal(accepted.workspace_id, bobWid)

    // 5. Verify Bob is now an editor in collection_members & collection_details shows @bob.dev
    await db.exec('begin')
    const detailsAfter = await asUser(db, ALICE, async () =>
      (await db.query(`select public.collection_details('${tabInv.collection_id}') as res`)).rows[0].res,
    )
    const aliceNotifs = await asUser(db, ALICE, async () =>
      (await db.query('select public.list_notifications(10) as res')).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(detailsAfter.members.length, 2)
    assert.ok(detailsAfter.members.some((m) => m.username === 'bob.dev' && m.role === 'editor'))
    assert.equal(detailsAfter.direct_invites.length, 0)
    assert.ok(aliceNotifs.some((n) => n.kind === 'invitation_accepted'))

    // 6. Mark notifications read
    await db.exec('begin')
    const markRes = await asUser(db, ALICE, async () =>
      (await db.query('select public.mark_notifications_read(null) as res')).rows[0].res,
    )
    await db.exec('commit')
    assert.ok(markRes.updated >= 1)
  } finally {
    await db.close()
  }
})

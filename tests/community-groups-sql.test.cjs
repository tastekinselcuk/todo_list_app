const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const vue = require('vue')
const pinia = require('pinia')
const { parse, compileScript } = require('@vue/compiler-sfc')
const { projectDB } = require('./helpers/project-db.cjs')

const ALICE = '22222222-2222-4222-8222-222222222222'
const BOB = '33333333-3333-4333-8333-333333333333'
const CAROL = '44444444-4444-4444-8444-444444444444'

async function createCommunityFixture() {
  const f = await projectDB([
    '202610110002_pomonotes',
    '202610110003_focus_repair',
    '202610110001_reminder_delivery',
  ])
  await f.db.exec(`
    alter table auth.users add column if not exists raw_user_meta_data jsonb default '{}'::jsonb;
    alter table todos add column if not exists description text;
    alter table code_snippets add column if not exists title text;
    alter table activity_items add column if not exists title text, add column if not exists subtitle text, add column if not exists notes text;
    create or replace function public.session_mfa_satisfied() returns boolean language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.mfa', true), ''), 'true') = 'true';
    $$;
  `)
  for (const name of [
    '202610120003_workspace_search',
    '202610170001_workspace_trash',
    '202610180001_tasks_calendar',
    '202610230001_api_budgets',
    '202611090001_unified_work_details',
    '202611210001_user_profiles_identity',
    '202611210002_social_invitations_and_notifications',
    '202611210003_focus_rooms',
    '202611210004_teams_and_task_assignments',
    '202611220001_collaborative_work_tasks',
    '202611230001_community_study_groups',
    '202611230002_chat_messaging_system',
    '202611300001_chat_filters_and_lists',
    '202611300002_chat_clear_and_group_delete',
    '202612010001_chat_forward_compatibility',
  ]) {
    await f.db.exec(fs.readFileSync(`supabase/migrations/${name}.sql`, 'utf8'))
  }
  await f.db.exec(`
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${ALICE}', 'alice@example.test', '{"full_name":"Alice Lead","avatar_tone":"indigo"}'),
      ('${BOB}', 'bob@example.test', '{"full_name":"Bob Eng","avatar_tone":"emerald"}'),
      ('${CAROL}', 'carol@example.test', '{"full_name":"Carol Study","avatar_tone":"rose"}')
    on conflict (id) do nothing;
  `)
  return f
}

async function asUser(db, uid, fn) {
  await db.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true);`)
  return fn()
}

test('community study/work groups migration handles discovery, open & approval joins, focus leaderboard, focus rooms, shared workspace, and activity stream', async () => {
  const f = await createCommunityFixture()
  const { db } = f
  try {
    // 1. Setup @usernames and Alice's personal workspace
    for (const [uid, handle] of [
      [ALICE, 'alice.lead'],
      [BOB, 'bob.eng'],
      [CAROL, 'carol.study'],
    ]) {
      await db.exec('begin')
      await asUser(db, uid, () => db.query(`select public.claim_or_update_username('${handle}')`))
      await db.exec('commit')
    }

    const aliceWid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    await db.exec(`
      insert into public.workspaces (id, user_id, name, is_default)
      values ('${aliceWid}', '${ALICE}', 'Alice Workspace', true);
    `)

    // 2. Create public open group (Alice) with cover image, reject invalid URL, public approval group (Bob), unlisted open group (Carol)
    await db.exec('begin')
    await assert.rejects(
      asUser(db, ALICE, () =>
        db.query(
          `select public.create_community_group('Bad Cover', '', 'indigo', 'public', 'open', 'exam', '{}'::text[], 50, 600, '', 'javascript:alert(1)')`,
        ),
      ),
      /INVALID_AVATAR_URL/,
    )
    await db.exec('rollback')

    await db.exec('begin')
    const aliceGroup = await asUser(db, ALICE, async () =>
      (
        await db.query(
          `select public.create_community_group('27 YKS Sayısal', 'Her gün odak', 'indigo', 'public', 'open', 'exam', array['#YKS','ayt'], 100, 1200, 'Günde en az 4 pomodoro!', 'https://example.test/yks-cover.webp') as res`,
        )
      ).rows[0].res,
    )
    await db.exec('commit')
    assert.match(aliceGroup.group_code, /^[A-Z0-9]{5,8}$/)
    assert.equal(aliceGroup.visibility, 'public')
    assert.equal(aliceGroup.join_policy, 'open')
    assert.equal(aliceGroup.avatar_url, 'https://example.test/yks-cover.webp')
    assert.deepEqual(aliceGroup.tags, ['yks', 'ayt'])
    assert.equal(aliceGroup.member_count, 1)

    await db.exec('begin')
    const bobGroup = await asUser(db, BOB, async () =>
      (
        await db.query(
          `select public.create_community_group('Rust & Vue Lab', 'Sistem programlama', 'emerald', 'public', 'approval', 'coding', array['rust','vue'], 40, 600, '') as res`,
        )
      ).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(bobGroup.join_policy, 'approval')

    await db.exec('begin')
    const carolUnlisted = await asUser(db, CAROL, async () =>
      (
        await db.query(
          `select public.create_community_group('Gizli Çalışma', '', 'rose', 'unlisted', 'open', 'general', '{}'::text[], 20, 300, '') as res`,
        )
      ).rows[0].res,
    )
    await db.exec('commit')

    // 3. Discovery hides unlisted groups unless searched by exact #group_code
    await db.exec('begin')
    const publicList = await asUser(db, CAROL, async () =>
      (await db.query(`select public.discover_public_groups('', 'all', 'popular', 30) as res`)).rows[0].res,
    )
    const codeSearch = await asUser(db, ALICE, async () =>
      (
        await db.query(
          `select public.discover_public_groups('#${carolUnlisted.group_code}', 'all', 'popular', 30) as res`,
        )
      ).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(publicList.length, 2)
    assert.ok(!publicList.some((g) => g.id === carolUnlisted.id))
    assert.equal(codeSearch.length, 1)
    assert.equal(codeSearch[0].id, carolUnlisted.id)

    // 4. Open join immediately adds Carol to Alice's group
    await db.exec('begin')
    const carolJoined = await asUser(db, CAROL, async () =>
      (await db.query(`select public.join_or_request_group('${aliceGroup.id}', null, '') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(carolJoined.status, 'joined')

    // 5. Approval-gated join notifies Bob, blocks duplicate requests, and approves cleanly
    await db.exec('begin')
    const reqRes = await asUser(db, ALICE, async () =>
      (
        await db.query(
          `select public.join_or_request_group('${bobGroup.id}', null, 'Rust öğreniyorum') as res`,
        )
      ).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(reqRes.status, 'pending')

    await db.exec('begin')
    await assert.rejects(
      asUser(db, ALICE, () =>
        db.query(`select public.join_or_request_group('${bobGroup.id}', null, 'Tekrar')`),
      ),
      /REQUEST_ALREADY_PENDING/,
    )
    await db.exec('rollback')

    await db.exec('begin')
    await assert.rejects(
      asUser(db, CAROL, () => db.query(`select public.list_group_join_requests('${bobGroup.id}')`)),
      /TEAM_ADMIN_REQUIRED/,
    )
    await db.exec('rollback')

    await db.exec('begin')
    const bobNotifs = await asUser(db, BOB, async () =>
      (await db.query('select public.list_notifications(10) as res')).rows[0].res,
    )
    const pendingReqs = await asUser(db, BOB, async () =>
      (await db.query(`select public.list_group_join_requests('${bobGroup.id}') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.ok(bobNotifs.some((n) => n.kind === 'team_join_request'))
    assert.equal(pendingReqs.length, 1)
    assert.equal(pendingReqs[0].note, 'Rust öğreniyorum')

    await db.exec('begin')
    const approved = await asUser(db, BOB, async () =>
      (
        await db.query(
          `select public.respond_group_join_request('${pendingReqs[0].id}', 'approved') as res`,
        )
      ).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(approved.status, 'approved')

    await db.exec('begin')
    const aliceNotifs = await asUser(db, ALICE, async () =>
      (await db.query('select public.list_notifications(10) as res')).rows[0].res,
    )
    await db.exec('commit')
    assert.ok(aliceNotifs.some((n) => n.kind === 'team_join_approved'))

    // 6. Live focus status, focus logging, and group leaderboard
    await db.exec('begin')
    await asUser(db, CAROL, () =>
      db.query(`select public.set_live_focus_status(true, 'Matematik Türev', 25)`),
    )
    await db.exec('commit')

    await db.exec('begin')
    const liveSnap = await asUser(db, ALICE, async () =>
      (
        await db.query(
          `select public.get_community_group_detail('${aliceGroup.id}', 'week') as res`,
        )
      ).rows[0].res,
    )
    await db.exec('commit')
    const carolLive = liveSnap.members.find((m) => m.user_id === CAROL)
    assert.equal(carolLive.is_focusing, true)
    assert.equal(carolLive.focus_label, 'Matematik Türev')

    await db.exec('begin')
    await asUser(db, CAROL, () =>
      db.query(`select public.record_community_focus_session(3600, 'Matematik Türev', 'pomodoro')`),
    )
    await asUser(db, ALICE, () =>
      db.query(`select public.record_community_focus_session(1800, 'Fizik', 'pomodoro')`),
    )
    await db.exec('commit')

    // 7. One-click shared group focus room & shared workspace (projects + resources) + announcement update
    await db.exec('begin')
    const aliceRoom = await asUser(db, ALICE, async () =>
      (await db.query(`select public.open_or_create_group_focus_room('${aliceGroup.id}') as res`)).rows[0]
        .res,
    )
    const carolRoom = await asUser(db, CAROL, async () =>
      (await db.query(`select public.open_or_create_group_focus_room('${aliceGroup.id}') as res`)).rows[0]
        .res,
    )
    await db.exec('commit')
    assert.equal(aliceRoom.id, carolRoom.id)
    assert.equal(carolRoom.members.length, 2)

    // Canonical community action opens a real shared timer, not a global focus flag.
    await db.exec('begin')
    const started = await asUser(db, ALICE, async () =>
      (await db.query(`select public.control_focus_room('${aliceRoom.id}', 'start_focus') as res`)).rows[0].res,
    )
    const observed = await asUser(db, CAROL, async () =>
      (await db.query(`select public.get_focus_room('${aliceRoom.id}') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(started.status, 'focus')
    assert.equal(observed.status, 'focus')
    assert.equal(observed.phase_ends_at, started.phase_ends_at)
    assert.equal(observed.session_seq, started.session_seq)
    await db.exec('begin')
    const paused = await asUser(db, ALICE, async () =>
      (await db.query(`select public.control_focus_room('${aliceRoom.id}', 'pause') as res`)).rows[0].res,
    )
    const resumed = await asUser(db, ALICE, async () =>
      (await db.query(`select public.control_focus_room('${aliceRoom.id}', 'resume') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(paused.status, 'paused')
    assert.equal(resumed.status, 'focus')
    assert.equal((await db.query(`select count(*)::integer as count from public.focus_room_participations where room_id = '${aliceRoom.id}' and session_seq = ${started.session_seq}`)).rows[0].count, 2)

    const projId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    await db.exec('begin')
    await asUser(db, ALICE, () =>
      db.query(
        `select public.work_mutate('${aliceWid}', 'project', 'create', '${projId}', '{"name":"AYT Deneme Takibi","team_id":"${aliceGroup.id}"}'::jsonb, null)`,
      ),
    )
    await asUser(db, ALICE, () =>
      db.query(
        `select public.share_resource_to_group('${aliceGroup.id}', 'flashcards', 'TYT Formül Destesi', 'Fizik ve Kimya özet kartları', null, null, 'viewer')`,
      ),
    )
    await asUser(db, ALICE, () =>
      db.query(
        `select public.update_community_group_settings('${aliceGroup.id}', null, null, null, null, null, null, null, null, 900, 'Yeni hedef: haftalık 15 saat!')`,
      ),
    )
    await db.exec('commit')

    await db.exec('begin')
    const fullDetail = await asUser(db, CAROL, async () =>
      (
        await db.query(
          `select public.get_community_group_detail('${aliceGroup.id}', 'week') as res`,
        )
      ).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(fullDetail.member_count, 2)
    assert.equal(fullDetail.total_focus_seconds, 5400)
    assert.equal(fullDetail.weekly_team_focus_seconds, 5400)
    assert.equal(fullDetail.leaderboard[0].user_id, CAROL)
    assert.equal(fullDetail.leaderboard[0].focus_seconds, 3600)
    assert.equal(fullDetail.projects.length, 1)
    assert.equal(fullDetail.projects[0].name, 'AYT Deneme Takibi')
    assert.equal(fullDetail.shared_resources.length, 1)
    assert.equal(fullDetail.shared_resources[0].title, 'TYT Formül Destesi')
    assert.equal(fullDetail.pinned_announcement, 'Yeni hedef: haftalık 15 saat!')
    assert.ok(fullDetail.activity_events.some((ev) => ev.event_type === 'resource_shared'))
    assert.ok(fullDetail.activity_events.some((ev) => ev.event_type === 'announcement_updated'))

    // Non-member Bob sees no private activity_events or internal projects on Alice's public group
    await db.exec('begin')
    const bobPreview = await asUser(db, BOB, async () =>
      (
        await db.query(
          `select public.get_community_group_detail('${aliceGroup.id}', 'week') as res`,
        )
      ).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(bobPreview.is_member, false)
    assert.deepEqual(bobPreview.activity_events, [])
    assert.deepEqual(bobPreview.projects, [])

    // 8. Owner cannot leave while members remain; member Carol leaves cleanly
    await db.exec('begin')
    await assert.rejects(
      asUser(db, ALICE, () => db.query(`select public.leave_community_group('${aliceGroup.id}')`)),
      /CANNOT_REMOVE_OWNER/,
    )
    await db.exec('rollback')

    await db.exec('begin')
    const leftRes = await asUser(db, CAROL, async () =>
      (await db.query(`select public.leave_community_group('${aliceGroup.id}') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(leftRes.left, true)
    assert.equal(leftRes.archived, false)

    // Only the founder can permanently delete the group and its dependent group data.
    await db.exec('begin')
    await assert.rejects(
      asUser(db, BOB, () => db.query(`select public.delete_community_group('${aliceGroup.id}')`)),
      /TEAM_OWNER_REQUIRED/,
    )
    await db.exec('rollback')

    await db.exec('begin')
    const deletedGroup = await asUser(db, ALICE, async () =>
      (await db.query(`select public.delete_community_group('${aliceGroup.id}') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(deletedGroup.deleted, true)
    assert.equal(deletedGroup.member_count, 1)
    assert.equal((await db.query(`select count(*)::integer as count from public.teams where id = '${aliceGroup.id}'`)).rows[0].count, 0)
  } finally {
    await db.close()
  }
})

test('useTeamsStore and CommunityGroupsView / WorkspaceRail compile cleanly and expose left-sidebar navigation + community actions', async () => {
  pinia.setActivePinia(pinia.createPinia())
  const rpcCalls = []
  const groupId = '77777777-7777-4777-8777-777777777777'
  const supabaseStub = {
    async rpc(name, args) {
      rpcCalls.push({ name, args })
      if (name === 'list_my_teams') return { data: [], error: null }
      if (name === 'discover_public_groups') {
        return {
          data: [
            {
              id: groupId,
              name: 'KPSS Tarih & Coğrafya',
              description: 'Günlük ortak odak',
              avatar_tone: 'indigo',
              visibility: 'public',
              join_policy: 'open',
              group_code: '5544Q9',
              category: 'exam',
              tags: ['kpss'],
              max_members: 100,
              member_count: 14,
              total_focus_seconds: 72000,
              weekly_focus_goal_minutes: 600,
              pinned_announcement: '',
              is_member: false,
              has_pending_request: false,
              live_focus_count: 3,
              owner: { username: 'ali', display_name: 'Ali', avatar_tone: 'indigo' },
              created_at: new Date().toISOString(),
            },
          ],
          error: null,
        }
      }
      if (name === 'join_or_request_group') return { data: { status: 'joined', team_id: groupId }, error: null }
      if (name === 'get_community_group_detail') {
        return {
          data: {
            id: groupId,
            name: 'KPSS Tarih & Coğrafya',
            description: 'Günlük ortak odak',
            avatar_tone: 'indigo',
            owner_id: ALICE,
            visibility: 'public',
            join_policy: 'open',
            group_code: '5544Q9',
            category: 'exam',
            tags: ['kpss'],
            max_members: 100,
            member_count: 15,
            total_focus_seconds: 72000,
            weekly_focus_goal_minutes: 600,
            weekly_team_focus_seconds: 3600,
            pinned_announcement: 'Hoş geldiniz',
            default_focus_room_id: null,
            my_role: 'member',
            is_member: true,
            has_pending_request: false,
            pending_requests_count: 0,
            created_at: new Date().toISOString(),
            members: [],
            leaderboard: [],
            projects: [],
            shared_resources: [],
            activity_events: [],
          },
          error: null,
        }
      }
      return { data: {}, error: null }
    },
  }

  function loadTs(filePath, deps = {}) {
    const code = ts.transpileModule(fs.readFileSync(filePath, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText
    const exports = {}
    vm.runInNewContext(code, {
      exports,
      console,
      require: (id) => (id in deps ? deps[id] : require(id)),
    })
    return exports
  }

  const accountProfile = loadTs('src/lib/accountProfile.ts')
  const teamsModule = loadTs('src/stores/teams.ts', {
    vue,
    pinia,
    '@/lib/supabase': { supabase: supabaseStub },
    './auth': { useAuthStore: () => ({ user: { id: ALICE } }) },
    '@/lib/accountProfile': accountProfile,
  })
  const store = teamsModule.useTeamsStore()
  await store.loadDiscoverGroups('kpss', 'exam', 'popular')
  assert.equal(store.discoverGroups.length, 1)
  assert.equal(store.discoverGroups[0].group_code, '5544Q9')

  const joinRes = await store.joinOrRequestGroup({ teamId: groupId })
  assert.equal(joinRes.success, true)
  assert.equal(joinRes.status, 'joined')
  assert.equal(store.selectedGroupDetail.id, groupId)
  assert.ok(rpcCalls.some((c) => c.name === 'get_community_group_detail'))

  const deleteRes = await store.deleteGroup(groupId)
  assert.equal(deleteRes.success, true)
  assert.ok(rpcCalls.some((c) => c.name === 'delete_community_group' && c.args.p_team_id === groupId))

  // Verify CommunityGroupsView.vue, GroupAvatar.vue, GroupImagePicker.vue compile cleanly with vue/compiler-sfc
  const communityDesc = parse(fs.readFileSync('src/views/CommunityGroupsView.vue', 'utf8')).descriptor
  const communityCompiled = compileScript(communityDesc, { id: 'community-test', inlineTemplate: true })
  assert.ok(communityCompiled.content.includes('joinOrRequestGroup'))
  assert.ok(communityCompiled.content.includes('openGroupFocusRoom'))
  assert.ok(communityCompiled.content.includes('data-back-to-groups'))
  assert.equal(communityCompiled.content.includes('toggleDeskPresence'), false)
  assert.ok(communityCompiled.content.includes('focusRooms.openRoom'))
  assert.ok(communityCompiled.content.includes('confirmDeleteGroup'))

  const avatarDesc = parse(fs.readFileSync('src/components/ui/GroupAvatar.vue', 'utf8')).descriptor
  assert.ok(compileScript(avatarDesc, { id: 'group-avatar-test', inlineTemplate: true }).content.includes('showImage'))

  const pickerDesc = parse(fs.readFileSync('src/components/ui/GroupImagePicker.vue', 'utf8')).descriptor
  assert.ok(compileScript(pickerDesc, { id: 'group-image-picker-test', inlineTemplate: true }).content.includes('compressGroupAvatarImage'))

  // Verify WorkspaceRail.vue exposes community action
  const railDesc = parse(fs.readFileSync('src/components/ui/WorkspaceRail.vue', 'utf8')).descriptor
  const railCompiled = compileScript(railDesc, { id: 'rail-community-test', inlineTemplate: true })
  assert.ok(railCompiled.content.includes('data-rail-community'))
  assert.ok(railCompiled.content.includes('data-drawer-community'))
})

test('seed_community_groups.sql populates 12 rich groups with SVG cover images idempotently', async () => {
  const f = await createCommunityFixture()
  const { db } = f
  try {
    const seedSql = fs.readFileSync('supabase/seed_community_groups.sql', 'utf8')
    await db.exec(seedSql)
    // Run a second time to verify idempotency
    await db.exec(seedSql)

    await db.exec('begin')
    const discovered = await asUser(db, ALICE, async () =>
      (await db.query(`select public.discover_public_groups('', 'all', 'popular', 50) as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(discovered.length, 12)
    assert.ok(discovered.every((g) => typeof g.avatar_url === 'string' && g.avatar_url.startsWith('data:image/svg+xml;base64,')))
    const categories = new Set(discovered.map((g) => g.category))
    for (const cat of ['exam', 'coding', 'language', 'academic', 'business', 'design', 'general']) {
      assert.ok(categories.has(cat), `seed covers category ${cat}`)
    }

    // Bob can discover KPSS26 and join it directly
    const kpss = discovered.find((g) => g.group_code === 'KPSS26')
    assert.ok(kpss)
    await db.exec('begin')
    const joined = await asUser(db, BOB, async () =>
      (await db.query(`select public.join_or_request_group('${kpss.id}', null, '') as res`)).rows[0].res,
    )
    await db.exec('commit')
    assert.equal(joined.status, 'joined')
  } finally {
    await db.close()
  }
})

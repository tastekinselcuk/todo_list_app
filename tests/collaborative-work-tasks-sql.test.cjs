const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const { projectDB } = require('./helpers/project-db.cjs')

const ALICE_EXTRA = '22222222-2222-4222-8222-222222222222'
const OUTSIDER = '44444444-4444-4444-8444-444444444444'
const uuid = (n) => `92000000-0000-4000-8000-${String(n).padStart(12, '0')}`

function loadTasksLib() {
  const exports = {}
  const code = ts.transpileModule(fs.readFileSync('src/features/tasks/lib/tasks.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  vm.runInNewContext(code, { exports, require, Date, Intl })
  return exports
}

async function createCollaborativeFixture() {
  const f = await projectDB([
    '202610110002_pomonotes',
    '202610110003_focus_repair',
    '202610110001_reminder_delivery',
  ])
  await f.db.exec(`
    alter table auth.users add column if not exists raw_user_meta_data jsonb default '{}'::jsonb;
    alter table todos add column description text;
    alter table code_snippets add column title text;
    alter table activity_items add column title text, add column subtitle text, add column notes text;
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
  ]) {
    await f.db.exec(fs.readFileSync(`supabase/migrations/${name}.sql`, 'utf8'))
  }

  // Add a third connected user (CAROL) and a fourth unconnected user (OUTSIDER)
  await f.as(f.owner, 'postgres')
  await f.db.query(
    `insert into auth.users (id, email, raw_user_meta_data) values
      ($1, 'carol@example.test', '{"full_name":"Carol Design","avatar_tone":"amber"}'),
      ($2, 'outsider@example.test', '{"full_name":"Dave Outsider","avatar_tone":"rose"}')
     on conflict (id) do nothing`,
    [ALICE_EXTRA, OUTSIDER],
  )
  const carolWs = (
    await f.db.query(
      "insert into public.workspaces (user_id, name, is_default) values ($1, 'Carol Personal', true) returning id",
      [ALICE_EXTRA],
    )
  ).rows[0].id
  f.carol = ALICE_EXTRA
  f.cwid = carolWs
  f.outsider = OUTSIDER
  await f.as(f.owner)
  return f
}

test('collaborative work tasks support team projects (Scenario A), connection handshake (Scenario B), calendar time blocks, and notifications', async () => {
  const f = await createCollaborativeFixture()
  const { db, owner, guest, carol, outsider, wid, gwid, cwid, as, rpc } = f
  try {
    // Claim unique @usernames
    await as(owner)
    await rpc("select public.claim_or_update_username('alice.lead') as result")
    await as(guest)
    await rpc("select public.claim_or_update_username('bob.eng') as result")
    await as(carol)
    await rpc("select public.claim_or_update_username('carol.design') as result")
    await as(outsider)
    await rpc("select public.claim_or_update_username('dave.out') as result")

    // 1. Alice creates a team and invites Bob; Bob accepts
    await as(owner)
    const team = await rpc("select public.create_team('Yazılım Ekibi', 'Backend & Infra', 'indigo') as result")
    const teamInv = await rpc('select public.invite_user_to_team($1, $2, $3) as result', [team.id, guest, 'member'])
    await as(guest)
    await rpc('select public.respond_social_invitation($1, $2, null) as result', [teamInv.id, 'accept'])

    // 2. Alice creates a Team Project linked to 'Yazılım Ekibi'
    await as(owner)
    const teamProject = await rpc(
      "select public.work_mutate($1, 'project', 'create', $2, $3::jsonb, null) as result",
      [wid, uuid(1), JSON.stringify({ name: 'Backend Sprint', team_id: team.id })],
    )
    assert.equal(teamProject.team_id, team.id)
    assert.equal(teamProject.team_name, 'Yazılım Ekibi')
    assert.equal(teamProject.is_shared, true)

    // Bob immediately sees the shared Team Project and collaborators in his own workspace (gwid)
    await as(guest)
    const bobInitialLoad = await rpc('select public.work_load($1) as result', [gwid])
    assert.ok(bobInitialLoad.projects.some((p) => p.id === teamProject.id && p.team_name === 'Yazılım Ekibi'))
    assert.ok(bobInitialLoad.collaborators.some((c) => c.username === 'alice.lead'))
    assert.ok(bobInitialLoad.collaborators.some((c) => c.username === 'bob.eng'))

    // 3. Scenario A: Alice creates a task in 'Backend Sprint' and assigns @bob.eng -> Instant acceptance!
    await as(owner)
    const teamTaskSaved = await rpc(
      'select public.work_save_details($1, $2, $3::jsonb, null, $4::jsonb, $5::jsonb) as result',
      [
        wid,
        uuid(2),
        JSON.stringify({
          title: 'Ödeme servisi entegrasyonu',
          description: 'Stripe webhook testleri',
          project_id: teamProject.id,
          status: 'todo',
          priority: 'high',
          due_on: '2026-11-25',
          checklist: [{ id: 'step-1', title: 'Webhook imza doğrulaması', done: false }],
          assignee_id: guest,
        }),
        '[]',
        '[]',
      ],
    )
    assert.equal(teamTaskSaved.task.assignee_id, guest)
    assert.equal(teamTaskSaved.task.assignee_username, 'bob.eng')
    assert.equal(teamTaskSaved.task.assignment_status, 'accepted', 'team project members receive tasks without pending handshake')

    // Bob sees the task in his workspace, sees it in his calendar deadlines, schedules a personal work block, and gets a notification
    await as(guest)
    const bobNotifs = await rpc('select public.list_notifications(10) as result')
    assert.ok(bobNotifs.some((n) => n.kind === 'task_assigned' && n.payload.task_id === uuid(2) && n.payload.requires_approval === false))

    const bobLoad = await rpc('select public.work_load($1) as result', [gwid])
    assert.equal(bobLoad.tasks.total, 1)
    assert.equal(bobLoad.tasks.counts.assigned_to_me, 1)
    assert.equal(bobLoad.tasks.items[0].title, 'Ödeme servisi entegrasyonu')

    // Bob schedules his own calendar block for the shared team task in his workspace (gwid)
    const bobScheduled = await rpc(
      'select public.work_save_details($1, $2, $3::jsonb, $4, $5::jsonb, $6::jsonb) as result',
      [
        gwid,
        uuid(2),
        JSON.stringify({
          title: 'Ödeme servisi entegrasyonu',
          description: 'Stripe webhook testleri',
          project_id: teamProject.id,
          status: 'doing',
          priority: 'high',
          due_on: '2026-11-25',
          checklist: [{ id: 'step-1', title: 'Webhook imza doğrulaması', done: true }],
          assignee_id: guest,
        }),
        teamTaskSaved.task.version,
        JSON.stringify([
          {
            id: uuid(3),
            title: '',
            starts_at: '2026-11-24T10:00:00Z',
            ends_at: '2026-11-24T11:30:00Z',
            timezone: 'UTC',
            subtask_ids: ['step-1'],
          },
        ]),
        '[]',
      ],
    )
    assert.equal(bobScheduled.task.status, 'doing')
    assert.equal(bobScheduled.blocks.length, 1)

    const bobCal = await rpc("select public.work_calendar($1, '2026-11-01T00:00:00Z', '2026-11-30T23:59:59Z', null) as result", [gwid])
    assert.equal(bobCal.blocks.length, 1)
    assert.equal(bobCal.deadlines.length, 1)

    // 4. Scenario B: Alice connects with Carol (@carol.design) and assigns a personal task -> Handshake required!
    await as(owner)
    const connInv = await rpc('select public.send_connection_request($1) as result', [carol])
    await as(carol)
    await rpc('select public.respond_social_invitation($1, $2, null) as result', [connInv.id, 'accept'])

    // Alice cannot assign a task to Dave Outsider (neither connected nor in a shared team)
    await as(owner)
    await assert.rejects(
      rpc("select public.work_mutate($1, 'task', 'create', $2, $3::jsonb, null) as result", [
        wid,
        uuid(10),
        JSON.stringify({ title: 'Yetkisiz atama', assignee_id: outsider }),
      ]),
      /ASSIGNEE_NOT_CONNECTED/,
    )

    // Alice assigns a personal task to Carol (@carol.design)
    const personalTask = await rpc(
      "select public.work_mutate($1, 'task', 'create', $2, $3::jsonb, null) as result",
      [
        wid,
        uuid(11),
        JSON.stringify({
          title: 'Yeni ikon seti tasarımı',
          priority: 'medium',
          assignee_id: carol,
        }),
      ],
    )
    assert.equal(personalTask.assignee_id, carol)
    assert.equal(personalTask.assignee_username, 'carol.design')
    assert.equal(personalTask.assignment_status, 'pending', 'personal cross-workspace task starts as pending approval')

    // Before Carol accepts, the task does NOT clutter Carol's workspace list
    await as(carol)
    const carolBeforeAccept = await rpc('select public.work_load($1) as result', [cwid])
    assert.equal(carolBeforeAccept.tasks.total, 0)

    const carolInvites = await rpc('select public.list_my_invitations() as result')
    const taskInvite = carolInvites.incoming.find((i) => i.kind === 'task_assignment' && i.target_id === uuid(11))
    assert.ok(taskInvite, 'Carol sees the pending task_assignment invitation in her inbox')

    // Carol accepts the task assignment into her workspace (cwid)
    const acceptRes = await rpc('select public.respond_social_invitation($1, $2, $3) as result', [
      taskInvite.id,
      'accept',
      cwid,
    ])
    assert.equal(acceptRes.kind, 'task_assignment')
    assert.equal(acceptRes.workspace_id, cwid)

    // Now Carol sees the shared task in her workspace and marks it 'done'
    const carolAfterAccept = await rpc('select public.work_load($1) as result', [cwid])
    assert.equal(carolAfterAccept.tasks.total, 1)
    assert.equal(carolAfterAccept.tasks.items[0].assignment_status, 'accepted')

    const completedByCarol = await rpc(
      "select public.work_mutate($1, 'task', 'update', $2, $3::jsonb, $4) as result",
      [cwid, uuid(11), JSON.stringify({ status: 'done' }), carolAfterAccept.tasks.items[0].version],
    )
    assert.equal(completedByCarol.status, 'done')

    // Alice sees the task as 'done' in her workspace and receives both acceptance and completion notifications
    await as(owner)
    const aliceLoad = await rpc('select public.work_load($1) as result', [wid])
    const syncedTask = aliceLoad.tasks.items.find((t) => t.id === uuid(11))
    assert.equal(syncedTask.status, 'done')
    assert.equal(syncedTask.assignment_status, 'accepted')

    const aliceNotifs = await rpc('select public.list_notifications(15) as result')
    assert.ok(aliceNotifs.some((n) => n.kind === 'invitation_accepted' && n.payload.invitation_kind === 'task_assignment'))
    assert.ok(aliceNotifs.some((n) => n.kind === 'task_status_changed' && n.payload.task_id === uuid(11)))
  } finally {
    await db.close()
  }
})

test('extractInlineMention parses @username tokens from quick task input and strips the handle cleanly', () => {
  const { extractInlineMention, collaboratorInitials } = loadTasksLib()
  const collaborators = [
    { id: 'u1', username: 'alice.lead', display_name: 'Alice Lead' },
    { id: 'u2', username: 'bob.eng', display_name: 'Bob Eng' },
  ]
  const parsed = extractInlineMention('Ödeme ekranı testi @bob.eng', collaborators)
  assert.equal(parsed.title, 'Ödeme ekranı testi')
  assert.equal(parsed.assigneeId, 'u2')
  assert.equal(collaboratorInitials('bob.eng'), 'BE')

  // Verify that no locale string in tr.ts or en.ts contains an unescaped @ that breaks vue-i18n message compiler
  for (const file of ['src/locales/tr.ts', 'src/locales/en.ts']) {
    const src = fs.readFileSync(file, 'utf8')
    assert.equal(/@[a-zA-ZğüşöçıİĞÜŞÖÇ]/.test(src), false, `${file} must not contain unescaped @linked tokens`)
  }
})

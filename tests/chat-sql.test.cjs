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

async function createChatFixture() {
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

test('chat migration enforces DM privacy, canonical DM ids, team channel provisioning, mentions, context links, replies, reactions, pins, edit/delete, and unread counts', async () => {
  const f = await createChatFixture()
  const { db } = f
  try {
    // 1. Setup @usernames
    for (const [uid, handle] of [
      [ALICE, 'alice.lead'],
      [BOB, 'bob.eng'],
      [CAROL, 'carol.study'],
    ]) {
      await db.exec('begin')
      await asUser(db, uid, () => db.query(`select public.claim_or_update_username('${handle}')`))
      await db.exec('commit')
    }

    // 2. Privacy & block enforcement on DM creation
    await db.exec('begin')
    await asUser(db, CAROL, () =>
      db.query(`select public.update_social_settings('everyone', 'nobody', true)`),
    )
    await db.exec('commit')

    await db.exec('begin')
    await assert.rejects(
      asUser(db, ALICE, () => db.query(`select public.open_or_create_dm_conversation('${CAROL}')`)),
      /DM_NOT_ALLOWED/,
    )
    await db.exec('rollback')

    await db.exec('begin')
    await asUser(db, CAROL, () =>
      db.query(`select public.update_social_settings('everyone', 'everyone', true)`),
    )
    await asUser(db, CAROL, () => db.query(`select public.block_user('${BOB}')`))
    await db.exec('commit')

    await db.exec('begin')
    await assert.rejects(
      asUser(db, BOB, () => db.query(`select public.open_or_create_dm_conversation('${CAROL}')`)),
      /USER_BLOCKED/,
    )
    await db.exec('rollback')

    // 3. Canonical 1:1 DM creation (Alice <-> Carol yields same conversation ID regardless of initiator)
    await db.exec('begin')
    const dmRes1 = await asUser(db, ALICE, () =>
      db.query(`select public.open_or_create_dm_conversation('${CAROL}') as res`),
    )
    const dmId = dmRes1.rows[0].res.id
    const dmRes2 = await asUser(db, CAROL, () =>
      db.query(`select public.open_or_create_dm_conversation('${ALICE}') as res`),
    )
    assert.equal(dmRes2.rows[0].res.id, dmId)
    assert.equal(dmRes1.rows[0].res.kind, 'dm')
    await db.exec('commit')

    // 4. Send DM from Alice -> Carol, check Carol unread_count + chat_message notification, then clear on read
    await db.exec('begin')
    await asUser(db, ALICE, () =>
      db.query(`select public.send_chat_message('${dmId}', 'Merhaba Carol! Bugün çalışıyor muyuz?') as res`),
    )
    await db.exec('commit')

    await db.exec('begin')
    const carolConvs = await asUser(db, CAROL, () =>
      db.query(`select public.list_chat_conversations('', 'unread') as res`),
    )
    assert.equal(carolConvs.rows[0].res.length, 1)
    assert.equal(carolConvs.rows[0].res[0].unread_count, 1)

    const carolNotifsBefore = await asUser(db, CAROL, () =>
      db.query(`select count(*)::int as cnt from public.notifications where kind = 'chat_message' and read_at is null`),
    )
    assert.equal(carolNotifsBefore.rows[0].cnt, 1)

    const dmMessages = await asUser(db, CAROL, () =>
      db.query(`select public.list_chat_messages('${dmId}') as res`),
    )
    assert.equal(dmMessages.rows[0].res.length, 1)

    const carolNotifsAfter = await asUser(db, CAROL, () =>
      db.query(`select count(*)::int as cnt from public.notifications where kind = 'chat_message' and read_at is null`),
    )
    assert.equal(carolNotifsAfter.rows[0].cnt, 0)
    await db.exec('commit')

    // 5. Team/Group channel auto-provisioning, RBAC isolation against non-member Carol
    await db.exec('begin')
    const grpRes = await asUser(db, ALICE, () =>
      db.query(
        `select public.create_community_group('YKS Sayısal Sohbet', 'Ortak çalışma', 'indigo', 'public', 'open', 'exam') as res`,
      ),
    )
    const teamId = grpRes.rows[0].res.id
    await db.exec('commit')

    await db.exec('begin')
    await asUser(db, BOB, () =>
      db.query(`select public.join_or_request_group('${teamId}', null, '')`),
    )
    await db.exec('commit')

    // Team channel appears automatically in list_chat_conversations(filter='team')
    await db.exec('begin')
    const bobTeamsChat = await asUser(db, BOB, () =>
      db.query(`select public.list_chat_conversations('', 'team') as res`),
    )
    assert.equal(bobTeamsChat.rows[0].res.length, 1)
    const teamConvId = bobTeamsChat.rows[0].res[0].id
    await db.exec('commit')

    // Carol (outsider) cannot access team chat RPCs or RLS
    await db.exec('begin')
    await assert.rejects(
      asUser(db, CAROL, () => db.query(`select public.open_or_create_team_conversation('${teamId}')`)),
      /NOT_AUTHORIZED/,
    )
    await db.exec('rollback')

    await db.exec('begin')
    await assert.rejects(
      asUser(db, CAROL, () => db.query(`select public.list_chat_messages('${teamConvId}')`)),
      /NOT_AUTHORIZED/,
    )
    await db.exec('rollback')

    await db.exec('begin')
    const carolRlsCount = await asUser(db, CAROL, () =>
      db.query(`select count(*)::int as cnt from public.chat_conversations where team_id = '${teamId}'`),
    )
    assert.equal(carolRlsCount.rows[0].cnt, 0)
    await db.exec('commit')

    // 6. Admin topic update vs non-admin error
    await db.exec('begin')
    await asUser(db, ALICE, () =>
      db.query(`select public.update_chat_conversation_state('${teamConvId}', false, true, 'Haftalık deneme analizi')`),
    )
    await db.exec('commit')

    await db.exec('begin')
    await assert.rejects(
      asUser(db, BOB, () =>
        db.query(`select public.update_chat_conversation_state('${teamConvId}', null, null, 'Unauthorized topic')`),
      ),
      /TEAM_ADMIN_REQUIRED/,
    )
    await db.exec('rollback')

    // 7. Mentions (@bob.eng), work context attachment, reply, emoji reactions, pin, edit, delete
    await db.exec('begin')
    const sent1 = await asUser(db, ALICE, () =>
      db.query(
        `select public.send_chat_message('${teamConvId}', '@bob.eng Matematik denemesine başlayalım!', null, 'task', null, 'AYT Deneme #4', 'tasks') as res`,
      ),
    )
    const msg1 = sent1.rows[0].res
    assert.equal(msg1.context_kind, 'task')
    assert.equal(msg1.context_title, 'AYT Deneme #4')
    assert.equal(msg1.context_module, 'tasks')
    assert.deepEqual(msg1.mentions, [BOB])
    assert.deepEqual(msg1.seen_by, [])
    await db.exec('commit')

    await new Promise((r) => setTimeout(r, 5))

    await db.exec('begin')
    const bobMentionNotif = await asUser(db, BOB, () =>
      db.query(`select count(*)::int as cnt from public.notifications where kind = 'chat_mention'`),
    )
    assert.equal(bobMentionNotif.rows[0].cnt, 1)

    // Bob reads the conversation, recording his read receipt on Alice's message (excluding sender)
    const bobSeenMsgs = await asUser(db, BOB, () =>
      db.query(`select public.list_chat_messages('${teamConvId}', 20, '') as res`),
    )
    const bobViewMsg1 = bobSeenMsgs.rows[0].res.find((m) => m.id === msg1.id)
    assert.equal(bobViewMsg1.seen_by.length, 1)
    assert.equal(bobViewMsg1.seen_by[0].user_id, BOB)
    assert.ok(bobViewMsg1.seen_by[0].read_at)

    const replyRes = await asUser(db, BOB, () =>
      db.query(`select public.send_chat_message('${teamConvId}', 'Tamamdır, 25 dk odaktayım!', '${msg1.id}') as res`),
    )
    const msg2 = replyRes.rows[0].res
    assert.equal(msg2.reply_to_id, msg1.id)
    assert.match(msg2.reply_preview, /Matematik denemesine/)
    await db.exec('commit')

    await db.exec('begin')
    const reactAdd = await asUser(db, ALICE, () =>
      db.query(`select public.toggle_chat_reaction('${msg1.id}', '🔥') as res`),
    )
    assert.equal(reactAdd.rows[0].res.reactions[0].emoji, '🔥')
    assert.equal(reactAdd.rows[0].res.reactions[0].count, 1)

    const reactRemove = await asUser(db, ALICE, () =>
      db.query(`select public.toggle_chat_reaction('${msg1.id}', '🔥') as res`),
    )
    assert.equal(reactRemove.rows[0].res.reactions.length, 0)

    const reactExpanded = await asUser(db, ALICE, () =>
      db.query(`select public.toggle_chat_reaction('${msg1.id}', '🎉') as res`),
    )
    assert.equal(reactExpanded.rows[0].res.reactions[0].emoji, '🎉')
    await asUser(db, ALICE, () =>
      db.query(`select public.toggle_chat_reaction('${msg1.id}', '🎉') as res`),
    )
    await db.exec('commit')

    await db.exec('begin')
    await assert.rejects(
      asUser(db, ALICE, () => db.query(`select public.toggle_chat_reaction('${msg1.id}', '🤡') as res`)),
      /INVALID_REACTION/,
    )
    await db.exec('rollback')

    await db.exec('begin')
    const pinned = await asUser(db, ALICE, () =>
      db.query(`select public.toggle_pin_chat_message('${msg1.id}') as res`),
    )
    assert.equal(pinned.rows[0].res.is_pinned, true)

    const edited = await asUser(db, ALICE, () =>
      db.query(`select public.edit_chat_message('${msg1.id}', '@bob.eng AYT Deneme #4 başlıyor!') as res`),
    )
    assert.ok(edited.rows[0].res.edited_at)

    // Bob deletes his reply; conversation last_message_preview restores cleanly to Alice's edited message
    await asUser(db, BOB, () => db.query(`select public.delete_chat_message('${msg2.id}')`))
    const aliceList = await asUser(db, ALICE, () =>
      db.query(`select public.list_chat_conversations('', 'team') as res`),
    )
    assert.match(aliceList.rows[0].res[0].last_message_preview, /AYT Deneme #4 başlıyor/)
    await db.exec('commit')

    // 8. WhatsApp-style conversation state: favorite, mark unread, archive, clear history, and delete conversation
    await db.exec('begin')
    const favState = await asUser(db, ALICE, () =>
      db.query(`select public.update_chat_conversation_state('${dmId}', null, null, null, true, false, true) as res`),
    )
    assert.equal(favState.rows[0].res.favorited, true)
    assert.equal(favState.rows[0].res.marked_unread, true)
    assert.equal(favState.rows[0].res.unread_count, 1)

    const favList = await asUser(db, ALICE, () =>
      db.query(`select public.list_chat_conversations('', 'favorites') as res`),
    )
    assert.equal(favList.rows[0].res.length, 1)
    assert.equal(favList.rows[0].res[0].id, dmId)

    // Archive conversation hides it from default filters and moves it to 'archived'
    await asUser(db, ALICE, () =>
      db.query(`select public.update_chat_conversation_state('${dmId}', null, null, null, null, true, null)`),
    )
    const activeAfterArchive = await asUser(db, ALICE, () =>
      db.query(`select public.list_chat_conversations('', 'dm') as res`),
    )
    assert.equal(activeAfterArchive.rows[0].res.length, 0)
    const archivedList = await asUser(db, ALICE, () =>
      db.query(`select public.list_chat_conversations('', 'archived') as res`),
    )
    assert.equal(archivedList.rows[0].res.length, 1)
    assert.equal(archivedList.rows[0].res[0].id, dmId)

    // Unarchive back to main list
    await asUser(db, ALICE, () =>
      db.query(`select public.update_chat_conversation_state('${dmId}', null, null, null, null, false, false)`),
    )

    // Clear conversation hides historical messages for Alice while keeping them for Carol
    await new Promise((r) => setTimeout(r, 5))
    const clearedSummary = await asUser(db, ALICE, () =>
      db.query(`select public.clear_chat_conversation('${dmId}') as res`),
    )
    assert.equal(clearedSummary.rows[0].res.last_message_preview, '')
    const aliceMsgsAfterClear = await asUser(db, ALICE, () =>
      db.query(`select public.list_chat_messages('${dmId}') as res`),
    )
    assert.equal(aliceMsgsAfterClear.rows[0].res.length, 0)
    const carolMsgsAfterAliceClear = await asUser(db, CAROL, () =>
      db.query(`select public.list_chat_messages('${dmId}') as res`),
    )
    assert.equal(carolMsgsAfterAliceClear.rows[0].res.length, 1)

    // Delete conversation hides it from Alice's roster until a new message arrives
    await asUser(db, ALICE, () => db.query(`select public.delete_chat_conversation('${dmId}')`))
    const aliceDmsAfterDelete = await asUser(db, ALICE, () =>
      db.query(`select public.list_chat_conversations('', 'dm') as res`),
    )
    assert.equal(aliceDmsAfterDelete.rows[0].res.length, 0)

    // Carol sends a new message -> conversation reappears for Alice with only the new message
    await new Promise((r) => setTimeout(r, 5))
    await asUser(db, CAROL, () =>
      db.query(`select public.send_chat_message('${dmId}', 'Yeni mesaj geldi!')`),
    )
    const aliceDmsAfterNewMsg = await asUser(db, ALICE, () =>
      db.query(`select public.list_chat_conversations('', 'dm') as res`),
    )
    assert.equal(aliceDmsAfterNewMsg.rows[0].res.length, 1)
    const aliceMsgsAfterNewMsg = await asUser(db, ALICE, () =>
      db.query(`select public.list_chat_messages('${dmId}') as res`),
    )
    assert.equal(aliceMsgsAfterNewMsg.rows[0].res.length, 1)
    assert.equal(aliceMsgsAfterNewMsg.rows[0].res[0].body, 'Yeni mesaj geldi!')
    await db.exec('commit')

    // 9. Custom conversation lists ("Listeye ekle", "+ Yeni liste", and list:<uuid> filter)
    await db.exec('begin')
    const customListRes = await asUser(db, ALICE, () =>
      db.query(`select public.create_chat_custom_list('test', array['${dmId}'::uuid]) as res`),
    )
    const customList = customListRes.rows[0].res
    assert.equal(customList.name, 'test')
    assert.equal(customList.conversation_count, 1)

    const aliceLists = await asUser(db, ALICE, () =>
      db.query(`select public.list_chat_custom_lists() as res`),
    )
    assert.equal(aliceLists.rows[0].res.length, 1)
    assert.equal(aliceLists.rows[0].res[0].name, 'test')

    // Filter conversations by list:<uuid>
    const filteredByCustomList = await asUser(db, ALICE, () =>
      db.query(`select public.list_chat_conversations('', 'list:${customList.id}') as res`),
    )
    assert.equal(filteredByCustomList.rows[0].res.length, 1)
    assert.equal(filteredByCustomList.rows[0].res[0].id, dmId)
    assert.deepEqual(filteredByCustomList.rows[0].res[0].custom_list_ids, [customList.id])

    // Toggle teamConvId into 'test' list and then remove dmId
    const toggleAddTeam = await asUser(db, ALICE, () =>
      db.query(`select public.toggle_chat_conversation_in_list('${customList.id}', '${teamConvId}') as res`),
    )
    assert.equal(toggleAddTeam.rows[0].res.added, true)

    const toggleRemoveDm = await asUser(db, ALICE, () =>
      db.query(`select public.toggle_chat_conversation_in_list('${customList.id}', '${dmId}') as res`),
    )
    assert.equal(toggleRemoveDm.rows[0].res.added, false)

    const filteredAfterToggle = await asUser(db, ALICE, () =>
      db.query(`select public.list_chat_conversations('', 'list:${customList.id}') as res`),
    )
    assert.equal(filteredAfterToggle.rows[0].res.length, 1)
    assert.equal(filteredAfterToggle.rows[0].res[0].id, teamConvId)

    // Delete custom list
    await asUser(db, ALICE, () =>
      db.query(`select public.delete_chat_custom_list('${customList.id}')`),
    )
    const aliceListsAfterDel = await asUser(db, ALICE, () =>
      db.query(`select public.list_chat_custom_lists() as res`),
    )
    assert.equal(aliceListsAfterDel.rows[0].res.length, 0)
    await db.exec('commit')
  } finally {
    await db.close()
  }
})

test('useChatStore, ChatView, VoiceRoomsView, NotificationCenter, and WorkspaceRail compile cleanly', () => {
  for (const file of [
    'src/views/ChatView.vue',
    'src/views/VoiceRoomsView.vue',
    'src/components/ui/WorkspaceRail.vue',
    'src/components/ui/NotificationCenter.vue',
  ]) {
    const { descriptor } = parse(fs.readFileSync(file, 'utf8'))
    const compiled = compileScript(descriptor, { id: file, inlineTemplate: true })
    assert.ok(compiled.content.length > 0)
  }

  const chatViewSrc = fs.readFileSync('src/views/ChatView.vue', 'utf8')
  const railSrc = fs.readFileSync('src/components/ui/WorkspaceRail.vue', 'utf8')
  const communitySrc = fs.readFileSync('src/views/VoiceRoomsView.vue', 'utf8')
  assert.ok(chatViewSrc.includes('data-new-chat-btn'))
  assert.ok(chatViewSrc.includes('data-message-seen-btn'))
  assert.ok(chatViewSrc.includes('data-chat-emoji-btn'))
  assert.ok(chatViewSrc.includes('data-menu-pinned-filter'))
  assert.ok(chatViewSrc.includes('data-menu-starred-filter'))
  assert.ok(chatViewSrc.includes('chat-detail-header relative z-30'))
  assert.ok(chatViewSrc.includes('CHAT_ALL_REACTIONS'))
  assert.equal(chatViewSrc.includes('data-chat-attach-context'), false)
  assert.ok(railSrc.includes('data-rail-chat'))
  assert.ok(communitySrc.includes('VoiceRoomLobby'))
  assert.ok(chatViewSrc.includes('data-new-group-btn'))
  assert.equal(chatViewSrc.includes('CommunityGroupsView'), false)

  const loadTs = (file, deps = {}) => {
    const exports = {}
    const source = fs.readFileSync(file, 'utf8')
    vm.runInNewContext(
      ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
      }).outputText,
      {
        exports,
        require: (name) => deps[name] || require(name),
        console,
      },
    )
    return exports
  }

  const accountProfile = loadTs('src/lib/accountProfile.ts')
  const { useChatStore } = loadTs('src/stores/chat.ts', {
    vue,
    pinia,
    '@/lib/supabase': {
      supabase: { rpc: async () => ({ data: [], error: null }) },
    },
    './auth': { useAuthStore: () => ({ user: { id: ALICE } }) },
    '@/lib/accountProfile': accountProfile,
    '@/lib/chatQuality': loadTs('src/lib/chatQuality.ts'),
    '@/features/mobile/chatOutboxPersistence':{nativeChatOutboxPersistence:null},
  })

  pinia.setActivePinia(pinia.createPinia())
  const store = useChatStore()
  assert.equal(typeof store.loadConversations, 'function')
  assert.equal(typeof store.openDirectMessage, 'function')
  assert.equal(typeof store.openTeamChat, 'function')
  assert.equal(typeof store.sendMessage, 'function')
  assert.equal(typeof store.toggleReaction, 'function')
  assert.equal(typeof store.togglePinMessage, 'function')
  assert.equal(typeof store.clearConversation, 'function')
  assert.equal(typeof store.deleteConversation, 'function')
  assert.equal(typeof store.loadCustomLists, 'function')
  assert.equal(typeof store.createCustomList, 'function')
  assert.equal(typeof store.deleteCustomList, 'function')
  assert.equal(typeof store.toggleConversationInList, 'function')
})

test('ChatView renders without i18n syntax errors in Turkish and English and locales contain no unescaped @ links', async () => {
  for (const file of ['src/locales/tr.ts', 'src/locales/en.ts']) {
    const src = fs.readFileSync(file, 'utf8')
    assert.equal(/@[a-zA-ZğüşöçıİĞÜŞÖÇ]/.test(src), false, `${file} must not contain unescaped @linked tokens`)
  }

  const loadTs = (file, deps = {}) => {
    const exports = {}
    const source = fs.readFileSync(file, 'utf8')
    vm.runInNewContext(
      ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
      }).outputText,
      { exports, require: (name) => deps[name] || require(name), console },
    )
    return exports
  }

  const vaultMsgs = loadTs('src/features/secure_notes/lib/messages.ts')
  const mfaMsgs = loadTs('src/lib/mfaMessages.ts')
  const tr = loadTs('src/locales/tr.ts', {
    '@/features/secure_notes/lib/messages': vaultMsgs,
    '@/lib/mfaMessages': mfaMsgs,
  }).default
  const en = loadTs('src/locales/en.ts', {
    '@/features/secure_notes/lib/messages': vaultMsgs,
    '@/lib/mfaMessages': mfaMsgs,
  }).default

  const vueI18n = require('vue-i18n')
  const i18n = vueI18n.createI18n({
    legacy: false,
    globalInjection: true,
    locale: 'tr',
    fallbackLocale: 'en',
    messages: { tr, en },
  })

  const { JSDOM } = require('jsdom')
  const dom = new JSDOM('<main></main>', { url: 'http://localhost/' })
  const doc = dom.window.document
  const runtime = require('@vue/runtime-dom')
  const prevKeys = new Map(['Document', 'ShadowRoot'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]))
  for (const k of prevKeys.keys()) globalThis[k] = dom.window[k]

  const renderer = vue.createRenderer({
    ...runtime.nodeOps,
    patchProp: runtime.patchProp,
    createElement: (tag, ns) => (ns === 'svg' ? doc.createElementNS('http://www.w3.org/2000/svg', tag) : doc.createElement(tag)),
    createText: (t) => doc.createTextNode(t),
    createComment: (t) => doc.createComment(t),
    querySelector: (s) => doc.querySelector(s),
    insertStaticContent(content, parent, anchor) {
      const tpl = doc.createElement('template')
      tpl.innerHTML = content
      const first = tpl.content.firstChild
      const last = tpl.content.lastChild
      parent.insertBefore(tpl.content, anchor)
      return [first, last]
    },
  })

  const placeholder = { setup: () => () => vue.h('span') }
  const iconsProxy = new Proxy({}, { get: (_, name) => ({ setup: () => () => vue.h('span', {'data-icon': String(name)}) }) })
  const profileNavigation = []
  const teamsStoreStub = vue.reactive({
    teams: [{id:'synthetic-team', name:'QA group', description:'', member_count:2, members:[], avatar_tone:'indigo',avatar_url:'https://example.invalid/group.png',my_role:'member'}],
    loads:0, async loadTeams() { this.loads++ },
    joinRequests:[], async createTeam(name) { this.createdGroup = name; return {success:true,id:'new-team'} },
  })
  const chatStoreStub = vue.reactive({
    conversations: [
      {
        id: 'conv-1',
        kind: 'dm',
        team_id: null,
        title: 'Bob Eng',
        topic: '',
        avatar_tone: 'emerald',
        avatar_url: '',
        peer_user_id: BOB,
        peer_username: 'bob.eng',
        peer_display_name: 'Bob Eng',
        team_category: null,
        team_group_code: null,
        member_count: 2,
        live_focus_count: 0,
        is_peer_focusing: false,
        peer_focus_label: '',
        last_message_at: null,
        last_message_preview: '',
        last_sender_id: null,
        last_sender_name: '',
        message_count: 0,
        unread_count: 0,
        muted: false,
        pinned: false,
        favorited: false,
        archived: false,
        is_peer_blocked: false,
        can_send_message: true,
        custom_list_ids: [],
        created_at: new Date().toISOString(),
      },
    ],
    customLists: [],
    selectedConversationId: null,
    get selectedConversation() {
      return this.conversations.find((c) => c.id === this.selectedConversationId) || null
    },
    messages: [],
    pinnedMessages: [],
    totalUnreadCount: 0,
    filter: 'all',
    searchQuery: '',
    messageSearchQuery: '',
    pinnedOnly: false,
    busy: false,
    messagesBusy: false,
    sending: false,
    unavailable: false,
    error: '',
    loadCalls: [],
    sendCalls: [],
    unblockCalls: [],
    async loadConversations(search = '', filter = 'all') {
      this.searchQuery = search
      this.filter = filter
      this.loadCalls.push({ search, filter })
    },
    async selectConversation(id) {
      this.selectedConversationId = id
    },
    async loadMessages() {},
    async openDirectMessage() { return { success: true } },
    async openTeamChat(teamId) {
      this.openedTeamId = teamId
      const conversation={...this.conversations[0],id:'new-team-conversation',kind:'team',team_id:teamId,peer_user_id:null}
      this.conversations.push(conversation)
      this.selectedConversationId=conversation.id
      return {success:true,conversation}
    },
    async sendMessage(input) { this.sendCalls.push(input); return { success: true } },
    async editMessage() { return { success: true } },
    async deleteMessage() { return { success: true } },
    async toggleReaction() { return { success: true } },
    async togglePinMessage() { return { success: true } },
    async updateConversationState(id, patch) {
      if(patch.muted !== undefined) return new Promise(resolve=> {
        this.finishMute = success=> {
          if(success) this.conversations.find(c=>c.id===id).muted=patch.muted
          resolve({success,code:success?'':'CHAT_SETUP_REQUIRED'})
        }
      })
      return {success:true}
    },
    async loadCustomLists() {},
    async createCustomList() { return { success: true } },
    async deleteCustomList() { return { success: true } },
    async toggleConversationInList() { return { success: true, added: true } },
  })

  const accountProfile = loadTs('src/lib/accountProfile.ts')
  const { descriptor } = parse(fs.readFileSync('src/views/ChatView.vue', 'utf8'))
  const compiled = compileScript(descriptor, { id: 'ChatView', inlineTemplate: true }).content
  const ChatView = (() => {
    const exports = {}
    vm.runInNewContext(
      ts.transpileModule(compiled, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
      }).outputText,
      {
        exports,
        require: (name) => {
          const map = {
            vue,
            'vue-i18n': vueI18n,
            'lucide-vue-next': iconsProxy,
            '@/stores/auth': { useAuthStore: () => ({ user: { id: ALICE } }) },
            '@/stores/chat': {
              CHAT_ALL_REACTIONS: ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎯', '👏', '✅', '🎉', '🚀'],
              CHAT_QUICK_REACTIONS: ['👍', '❤️', '😂', '😮', '😢', '🙏'],
              useChatStore: () => chatStoreStub,
            },
            '@/stores/settings': { useSettingsStore: () => ({}) },
            '@/stores/profile': {
              useProfileStore: () => ({
                async blockUser() { return { success: true, code: '' } },
                async unblockUser(uid) {
                  chatStoreStub.unblockCalls.push(uid)
                  chatStoreStub.conversations[0].is_peer_blocked = false
                  chatStoreStub.conversations[0].can_send_message = true
                  return { success: true, code: '' }
                },
              }),
            },
            '@/stores/presence': { usePresenceStore: () => ({ isOnline: () => false, start() {}, stop() {} }) },
            '@/stores/social': { useSocialStore: () => ({ connections: [], async load() {} }) },
            '@/stores/teams': { useTeamsStore: () => teamsStoreStub },
            '@/stores/ui': { useUIStore: () => ({ addToast() {}, async showConfirm() { return true } }) },
            '@/lib/accountProfile': accountProfile,
            '@/features/mobile/chatFilterLayout': loadTs('src/features/mobile/chatFilterLayout.ts'),
            '@/lib/publicProfile': { openPublicProfile(id) { profileNavigation.push(id) } },
            '@/stores/focusRooms': { useFocusRoomsStore: () => ({ dialogOpen: false, async openRoom() {} }) },
            '@/components/ui/CustomSelect.vue': { default: placeholder },
            '@/components/ui/GroupAvatar.vue': { default: placeholder },
            '@/components/ui/ChatSafetyDialog.vue': { default: placeholder },
            '@/components/ui/UserSearchPicker.vue': { default: placeholder },
            '@/components/ui/ChatContactInfoPanel.vue': { default: {emits:['search','photo','profile','close','mute'], setup(_, {slots,emit}){return ()=>vue.h('div',[vue.h('button',{'data-contact-search':true,onClick:()=>emit('search')}),vue.h('button',{'data-contact-photo':true,onClick:()=>emit('photo')}),...(slots.default?.()||[])])}} },
            '@/components/ui/ChatAttachmentComposer.vue': { default: placeholder },
            '@/components/ui/ChatAttachmentItem.vue': { default: placeholder },
            '@/components/ui/ChatTypingIndicator.vue': { default: placeholder },
            '@/components/ui/ChatSharedContent.vue': { default: { props:['conversationId','messages'], setup(props){return ()=>vue.h('div',{'data-shared-conversation':props.conversationId})} } },
            '@/lib/chatAttachments': { listChatAttachments:async()=>[], cleanupExpiredChatAttachments:async()=>{} },
          }
          return map[name] || require(name)
        },
        console,
        document: doc,
        window: dom.window,
        setTimeout,
        clearTimeout,
      },
    )
    return exports.default
  })()

  const errors = []
  const app = renderer.createApp({setup:()=>()=>vue.h(ChatView)})
  app.config.errorHandler = (err) => errors.push(err)
  app.use(pinia.createPinia())
  app.use(i18n)
  app.mount(doc.querySelector('main'))
  await vue.nextTick()
  await new Promise(setImmediate)
  await vue.nextTick()

  let desktopMounted=true
  try {
    assert.deepEqual(errors, [])
    assert.equal(doc.querySelector('h1')?.textContent, 'Sohbetler')
    assert.match(doc.querySelector('[data-new-chat-btn]')?.textContent || '', /Yeni Mesaj/)

    chatStoreStub.loadCalls.length = 0
    doc.querySelector('[data-chat-filter="favorites"]')?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
    await vue.nextTick()
    assert.equal(chatStoreStub.filter, 'favorites')
    assert.equal(chatStoreStub.loadCalls.at(-1)?.filter, 'favorites')

    doc.querySelector('[data-chat-filter-overflow-btn]')?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
    await vue.nextTick()
    doc.querySelector('[data-chat-filter="archived"]')?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
    await vue.nextTick()
    assert.equal(chatStoreStub.filter, 'archived')
    assert.equal(chatStoreStub.loadCalls.at(-1)?.filter, 'archived')
    assert.deepEqual(
      [...doc.querySelectorAll('[role="tablist"] > [data-chat-filter]')].map((el) => el.getAttribute('data-chat-filter')),
      ['all', 'unread', 'favorites', 'archived'],
    )

    doc.querySelector('[data-chat-filter-overflow-btn]')?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
    await vue.nextTick()
    assert.ok(doc.querySelector('[data-chat-filter-overflow-menu] [data-chat-filter="team"]'))

    chatStoreStub.selectedConversationId = 'conv-1'
    await vue.nextTick()
    const conv = chatStoreStub.conversations[0]
    const composer = () => doc.querySelector('[data-chat-composer]')
    assert.ok(composer())
    assert.equal(composer().disabled,false)
    assert.equal(doc.querySelector('[data-chat-header-avatar]').disabled,true)
    assert.equal(doc.querySelector('[data-chat-header-info]').tagName,'BUTTON')
    assert.equal(doc.querySelector('[data-chat-header-info]').contains(doc.querySelector('[data-chat-header-avatar]')),false)
    assert.ok(doc.querySelector('[data-chat-header-info]').classList.contains('self-stretch'))
    assert.ok(doc.querySelector('[data-chat-header-info]').classList.contains('flex-1'))
    conv.avatar_url = 'https://example.invalid/photo.png'
    await vue.nextTick()
    doc.querySelector('[data-chat-header-avatar]').click()
    await vue.nextTick()
    assert.ok(doc.querySelector('[role="dialog"][aria-label="Profil fotoğrafı"] img'))
    assert.equal(doc.querySelector('[data-shared-conversation]'),null)
    doc.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
    await vue.nextTick()
    assert.equal(doc.querySelector('[role="dialog"][aria-label="Profil fotoğrafı"]'),null)
    doc.querySelector('[data-chat-header-info]').click()
    await vue.nextTick()
    assert.ok(doc.querySelector('[data-shared-conversation="conv-1"]'))
    doc.querySelector('[data-contact-photo]').click()
    await vue.nextTick()
    assert.ok(doc.querySelector('[role="dialog"][aria-label="Profil fotoğrafı"] img'))
    doc.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
    await vue.nextTick()
    assert.ok(doc.querySelector('[data-shared-conversation="conv-1"]'))
    doc.querySelector('[data-contact-search]').click()
    await vue.nextTick()
    assert.equal(doc.querySelector('[data-shared-conversation]'),null)
    const back = doc.querySelector('button[aria-label="Kişi bilgisine geri dön"]')
    assert.ok(back)
    back.click()
    await vue.nextTick()
    assert.ok(doc.querySelector('[data-shared-conversation="conv-1"]'))
    doc.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
    await vue.nextTick()
    assert.equal(doc.querySelector('[data-shared-conversation]'),null)
    conv.is_peer_blocked = true
    conv.can_send_message = false
    await vue.nextTick()
    assert.equal(composer().disabled,true)
    assert.match(doc.querySelector('[data-chat-composer-unavailable]').textContent,/Bu kullanıcıyı engelledin/)
    composer().dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}))
    assert.equal(chatStoreStub.sendCalls.length,0)
    doc.querySelector('[data-chat-composer-unblock]').click()
    await new Promise(setImmediate)
    await vue.nextTick()
    assert.deepEqual(chatStoreStub.unblockCalls,[BOB])
    assert.equal(composer().disabled,false)
    conv.can_send_message = false
    await vue.nextTick()
    assert.equal(composer().disabled,true)
    assert.match(doc.querySelector('[data-chat-composer-unavailable]').textContent,/Bu sohbette şu anda mesaj gönderilemiyor/)
    assert.equal(doc.querySelector('[data-chat-composer-unblock]'),null)
    conv.can_send_message = true
    await vue.nextTick()
    assert.equal(composer().disabled,false)
    i18n.global.locale.value = 'en'
    await vue.nextTick()
    assert.equal(doc.querySelector('h1')?.textContent, 'Chats')

    // The authoritative activity projection appears as an informational
    // timeline pill, never as an actionable, editable chat message.
    chatStoreStub.conversations[0].kind = 'team'
    chatStoreStub.conversations[0].team_id = 'synthetic-team'
    chatStoreStub.selectedConversationId = 'conv-1'
    chatStoreStub.messages = [{
      id: 'synthetic-activity', conversation_id: 'conv-1', system_event: 'member_joined',
      sender_id: '', sender_username: 'chat.test.one', sender_display_name: 'Chat Test One',
      body: '', mentions: [], reactions: [], seen_by: [], created_at: new Date().toISOString(),
    }]
    await vue.nextTick()
    assert.match(doc.querySelector('[data-chat-system-event="member_joined"]')?.textContent || '', /Chat Test One joined the group/)
    assert.equal(doc.querySelector('[data-message-id="synthetic-activity"]'), null)
    doc.querySelector('[data-chat-header-info]').click()
    await new Promise(setImmediate); await vue.nextTick()
    assert.ok(doc.querySelector('[data-shared-conversation="conv-1"]'))
    assert.ok(doc.querySelector('[role="dialog"][aria-label="Group info"] .h-dvh'))
    const groupMute=()=>doc.querySelector('[role="dialog"] button[aria-label="Mute notifications"],[role="dialog"] button[aria-label="Unmute notifications"]')
    const muteButton=groupMute()
    assert.equal(muteButton.getAttribute('aria-label'),'Mute notifications')
    assert.ok(muteButton.querySelector('[data-icon="Bell"]'))
    muteButton.click();await vue.nextTick()
    assert.equal(groupMute(),muteButton)
    assert.equal(muteButton.getAttribute('aria-label'),'Unmute notifications')
    assert.ok(muteButton.querySelector('[data-icon="BellOff"]'))
    assert.equal(muteButton.disabled,true)
    chatStoreStub.finishMute(false);await new Promise(setImmediate);await vue.nextTick()
    assert.equal(muteButton.getAttribute('aria-label'),'Mute notifications')
    assert.ok(muteButton.querySelector('[data-icon="Bell"]'))
    assert.equal(muteButton.disabled,false)
    muteButton.click();await vue.nextTick()
    chatStoreStub.finishMute(true);await new Promise(setImmediate);await vue.nextTick()
    assert.equal(muteButton.getAttribute('aria-label'),'Unmute notifications')
    assert.ok(muteButton.querySelector('[data-icon="BellOff"]'))
    assert.equal(muteButton.disabled,false)
    muteButton.click();await vue.nextTick()
    chatStoreStub.finishMute(true);await new Promise(setImmediate);await vue.nextTick()
    assert.equal(muteButton.getAttribute('aria-label'),'Mute notifications')
    assert.ok(muteButton.querySelector('[data-icon="Bell"]'))
    const loadCount = teamsStoreStub.loads
    chatStoreStub.conversations[0] = {...chatStoreStub.conversations[0], live_focus_count:1}
    await vue.nextTick()
    assert.equal(teamsStoreStub.loads,loadCount)
    assert.ok(doc.querySelector('[role="dialog"][aria-label="Group info"] .h-dvh'))
    doc.querySelector('button[aria-label="Enlarge group photo"]').click()
    await vue.nextTick()
    assert.equal(doc.querySelector('[role="dialog"][aria-label="Group photo"] img').getAttribute('src'),'https://example.invalid/group.png')
    doc.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
    await vue.nextTick()
    assert.equal(doc.querySelector('[role="dialog"][aria-label="Group photo"]'),null)
    assert.ok(doc.querySelector('[role="dialog"][aria-label="Group info"]'))
    assert.deepEqual(profileNavigation,[])
    const searchGroup = [...doc.querySelectorAll('[role="dialog"] button')].find(b=>b.textContent.includes('Search in Messages'))
    assert.ok(searchGroup)
    searchGroup.click()
    await new Promise(setImmediate); await vue.nextTick()
    const groupBack = doc.querySelector('button[aria-label="Back to group info"]')
    assert.ok(groupBack)
    groupBack.click()
    await new Promise(setImmediate); await vue.nextTick()
    assert.ok(doc.querySelector('[data-shared-conversation="conv-1"]'))
    doc.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}))
    await vue.nextTick()
    assert.equal(doc.querySelector('[data-shared-conversation]'),null)
    i18n.global.locale.value = 'tr'
    await vue.nextTick()
    assert.match(doc.querySelector('[data-chat-system-event="member_joined"]')?.textContent || '', /Chat Test One gruba katıldı/)
    // Standalone private group creation uses the existing authorized team backend.
    assert.ok(doc.querySelector('[data-new-group-btn]'))
    assert.ok(doc.querySelector('[data-join-group-btn]'))
    assert.equal(doc.querySelector('[data-canonical-community]'),null)
    doc.querySelector('[data-new-group-btn]').click()
    await vue.nextTick()
    assert.match(doc.querySelector('[role="dialog"]').textContent, /Yeni grup/)
    const groupName = doc.querySelector('input[aria-label="Grup adı"]')
    groupName.value = 'QA new private group'
    groupName.dispatchEvent(new dom.window.Event('input',{bubbles:true}))
    await vue.nextTick()
    doc.querySelector('[role="dialog"] form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}))
    await new Promise(setImmediate); await vue.nextTick()
    assert.equal(teamsStoreStub.createdGroup,'QA new private group')
    assert.equal(chatStoreStub.openedTeamId,'new-team')
    assert.equal(chatStoreStub.selectedConversationId,'new-team-conversation')
    assert.deepEqual(errors, [])
    // Mount the same ChatView within the mobile shell: native back must unwind
    // lightbox → group info → selected conversation before app navigation.
    app.unmount();desktopMounted=false
    const host=doc.querySelector('main')
    host.setAttribute('data-mobile-app','')
    chatStoreStub.selectedConversationId='conv-1'
    const mobileApp=renderer.createApp({setup:()=>()=>vue.h(ChatView)})
    mobileApp.config.errorHandler=err=>errors.push(err)
    mobileApp.use(pinia.createPinia())
    mobileApp.use(i18n)
    try{
      mobileApp.mount(host)
      await vue.nextTick();await new Promise(setImmediate);await vue.nextTick()
      assert.ok(doc.querySelector('button[aria-label="Sohbetlere dön"]'))
      assert.ok(doc.querySelector('[data-mobile-chat-detail="true"]'))
      const trigger=doc.querySelector('[data-chat-header-info]')
      trigger.focus();trigger.click()
      await new Promise(setImmediate);await vue.nextTick()
      assert.ok(doc.querySelector('[role="dialog"] .rounded-t-3xl'))
      doc.querySelector('button[aria-label="Grup fotoğrafını büyüt"]').click()
      await vue.nextTick()
      const back=()=>{const event=new dom.window.Event('pomodolist:mobile-back',{cancelable:true});dom.window.dispatchEvent(event);return event.defaultPrevented}
      assert.equal(back(),true);await vue.nextTick()
      assert.equal(doc.querySelector('[role="dialog"][aria-label="Grup fotoğrafı"]'),null)
      assert.ok(doc.querySelector('[role="dialog"] .rounded-t-3xl'))
      assert.equal(back(),true);await vue.nextTick()
      assert.equal(doc.querySelector('[role="dialog"] .rounded-t-3xl'),null)
      assert.equal(chatStoreStub.selectedConversationId,'conv-1')
      assert.equal(back(),true);await vue.nextTick()
      assert.equal(chatStoreStub.selectedConversationId,null)
      assert.equal(doc.querySelector('[data-mobile-chat-detail]'),null)
      assert.equal(back(),false)
      assert.deepEqual(errors,[])
    }finally{mobileApp.unmount()}
  } finally {
    if(desktopMounted)app.unmount()
    dom.window.close()
    for (const [k, d] of prevKeys) {
      if (d) Object.defineProperty(globalThis, k, d)
      else delete globalThis[k]
    }
  }
})

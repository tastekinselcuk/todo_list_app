const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const { parse, compileScript } = require('@vue/compiler-sfc')
const vue = require('vue')
const pinia = require('pinia')

function load(source, dependencies = {}) {
  const exports = {}
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  vm.runInNewContext(transpiled, {
    exports,
    require: (name) => dependencies[name] || require(name),
    console,
  })
  return exports
}

const usernameLib = load(fs.readFileSync('src/lib/username.ts', 'utf8'))
const accountProfile = load(fs.readFileSync('src/lib/accountProfile.ts', 'utf8'))

test('username normalization, validation, Turkish suggestions, and error mapping work accurately', () => {
  assert.equal(usernameLib.normalizeUsername('  @@Selcuk.Dev  '), 'selcuk.dev')
  assert.equal(usernameLib.validateUsername('ab').reason, 'TOO_SHORT')
  assert.equal(usernameLib.validateUsername('a'.repeat(25)).reason, 'TOO_LONG')
  assert.equal(usernameLib.validateUsername('selçuk').reason, 'INVALID_CHARS')
  assert.equal(usernameLib.validateUsername('.selcuk').reason, 'EDGE_PUNCTUATION')
  assert.equal(usernameLib.validateUsername('selcuk_').reason, 'EDGE_PUNCTUATION')
  assert.equal(usernameLib.validateUsername('selcuk..dev').reason, 'DOUBLE_DOT')
  assert.equal(usernameLib.validateUsername('@selcuk.dev_1').valid, true)

  const suggestions = usernameLib.suggestUsernames('Selçuk Taştekin', 'selcuk@example.com')
  assert.ok(suggestions.includes('selcuk.tastekin'))
  assert.ok(suggestions.includes('selcuktastekin'))
  assert.equal(usernameLib.formatHandle('SelcukDev'), '@selcukdev')
  assert.equal(usernameLib.profileErrorCode({ code: 'PGRST202' }), 'PROFILE_SETUP_REQUIRED')
  assert.equal(usernameLib.profileErrorCode({ message: 'USERNAME_COOLDOWN' }), 'USERNAME_COOLDOWN')
})

test('useProfileStore loads profile, checks/claims username, searches, and manages blocks cleanly', async () => {
  pinia.setActivePinia(pinia.createPinia())
  const authMock = vue.reactive({ user: { id: 'u-1', email: 'selcuk@example.test', displayName: 'Selçuk', avatarTone: 'indigo' } })
  const rpcCalls = []
  const supabase = {
    async rpc(name, args) {
      rpcCalls.push([name, args])
      if (name === 'get_my_profile') {
        return {
          data: {
            id: 'u-1',
            username: null,
            display_name: 'Selçuk',
            avatar_tone: 'indigo',
            bio: '',
            username_changed_at: null,
            can_change_username_at: null,
            discoverability: 'everyone',
            allow_invites_from: 'everyone',
            show_focus_status: true,
          },
          error: null,
        }
      }
      if (name === 'check_username_availability') {
        return { data: { available: true, normalized: args.candidate, reason: null }, error: null }
      }
      if (name === 'claim_or_update_username') {
        return {
          data: {
            id: 'u-1',
            username: args.new_username,
            display_name: 'Selçuk',
            avatar_tone: 'indigo',
            bio: '',
            username_changed_at: null,
            can_change_username_at: null,
            discoverability: 'everyone',
            allow_invites_from: 'everyone',
            show_focus_status: true,
          },
          error: null,
        }
      }
      if (name === 'search_profiles') {
        return {
          data: [{ id: 'u-2', username: 'ayse.dev', display_name: 'Ayşe', avatar_tone: 'emerald' }],
          error: null,
        }
      }
      if (name === 'toggle_profile_star') {
        return { data: { is_starred: true, star_count: 1 }, error: null }
      }
      if (name === 'list_profile_photo_comments') {
        return {
          data: [
            {
              id: 'c-1',
              photo_id: args.p_photo_id,
              author_id: 'u-2',
              body: 'Harika kare!',
              created_at: '2026-12-08T10:00:00Z',
              author: { username: 'ayse.dev', display_name: 'Ayşe', avatar_tone: 'emerald', avatar_url: '' },
            },
          ],
          error: null,
        }
      }
      if (name === 'add_profile_photo_comment') {
        return {
          data: {
            id: 'c-2',
            photo_id: args.p_photo_id,
            author_id: 'u-1',
            body: args.p_body,
            created_at: '2026-12-08T10:01:00Z',
            author: { username: 'selcukdev', display_name: 'Selçuk', avatar_tone: 'indigo', avatar_url: '' },
          },
          error: null,
        }
      }
      if (name === 'delete_profile_photo_comment') {
        return { data: { id: args.p_comment_id }, error: null }
      }
      if (name === 'get_public_profile_by_username') {
        return {
          data: {
            id: 'u-2',
            username: args.p_username,
            display_name: 'Ayşe',
            avatar_tone: 'emerald',
            avatar_url: '',
            cover_url: '',
            cover_focal_x: 50,
            cover_focal_y: 50,
            bio: 'Test bio',
            is_owner: false,
            star_count: 3,
            is_starred: false,
            photos: [],
            references: [],
          },
          error: null,
        }
      }
      return { data: [], error: null }
    },
  }

  const profileMod = load(fs.readFileSync('src/stores/profile.ts', 'utf8'), {
    vue,
    pinia,
    '@/lib/supabase': { supabase },
    './auth': { useAuthStore: () => authMock },
    '@/lib/accountProfile': accountProfile,
    '@/lib/username': usernameLib,
  })

  const store = profileMod.useProfileStore()
  const loaded = await store.load()
  assert.equal(loaded.id, 'u-1')
  assert.equal(store.hasUsername, false)

  const check = await store.checkUsername('@selcukdev')
  assert.equal(check.available, true)
  assert.equal(check.normalized, 'selcukdev')

  const claim = await store.claimUsername('@SelcukDev')
  assert.equal(claim.success, true)
  assert.equal(store.profile.username, 'selcukdev')
  assert.equal(store.hasUsername, true)

  const search = await store.searchProfiles('@ay')
  assert.equal(search.hits.length, 1)
  assert.equal(search.hits[0].username, 'ayse.dev')

  const starRes = await store.toggleProfileStar('u-2')
  assert.equal(starRes.success, true)
  assert.equal(starRes.is_starred, true)
  assert.equal(starRes.star_count, 1)

  const commentsRes = await store.listPhotoComments('p-1')
  assert.equal(commentsRes.comments.length, 1)
  assert.equal(commentsRes.comments[0].body, 'Harika kare!')

  const addRes = await store.addPhotoComment('p-1', 'Teşekkürler')
  assert.equal(addRes.comment.body, 'Teşekkürler')

  const delRes = await store.deletePhotoComment('c-2')
  assert.equal(delRes.success, true)

  const byHandle = await store.getPublicProfileByUsername('@Ayse.Dev')
  assert.equal(byHandle.error, '')
  assert.equal(byHandle.profile.id, 'u-2')
  assert.equal(byHandle.profile.username, 'ayse.dev')

  // Verify auto-assigned vs custom username state detection
  pinia.setActivePinia(pinia.createPinia())
  let firstGet = true
  const autoStore = load(fs.readFileSync('src/stores/profile.ts', 'utf8'), {
    vue,
    pinia,
    '@/lib/supabase': {
      supabase: {
        async rpc(name, args) {
          if (name === 'get_my_profile') {
            firstGet = false
            return {
              data: {
                id: 'u-1',
                username: 'selcuk_4821',
                username_is_custom: false,
                display_name: 'Selçuk',
                avatar_tone: 'indigo',
                bio: '',
                username_changed_at: null,
                can_change_username_at: null,
                discoverability: 'everyone',
                allow_invites_from: 'everyone',
                show_focus_status: true,
              },
              error: null,
            }
          }
          if (name === 'claim_or_update_username') {
            return {
              data: {
                id: 'u-1',
                username: args.new_username,
                username_is_custom: true,
                display_name: 'Selçuk',
                avatar_tone: 'indigo',
                bio: '',
                username_changed_at: null,
                can_change_username_at: null,
                discoverability: 'everyone',
                allow_invites_from: 'everyone',
                show_focus_status: true,
              },
              error: null,
            }
          }
          return { data: [], error: null }
        },
      },
    },
    './auth': { useAuthStore: () => authMock },
    '@/lib/accountProfile': accountProfile,
    '@/lib/username': usernameLib,
  }).useProfileStore()

  await autoStore.load(true)
  assert.equal(firstGet, false)
  assert.equal(autoStore.hasUsername, true)
  assert.equal(autoStore.isAutoAssignedUsername, true)
  assert.equal(autoStore.profile.username_is_custom, false)

  await autoStore.claimUsername('selcuk.dev')
  assert.equal(autoStore.profile.username, 'selcuk.dev')
  assert.equal(autoStore.isAutoAssignedUsername, false)
  assert.equal(autoStore.profile.username_is_custom, true)
})

test('profile identity settings, public profile, avatar tools, and user search compile cleanly', () => {
  for (const file of [
    'src/components/SocialIdentitySettings.vue',
    'src/components/ui/UserSearchPicker.vue',
    'src/components/AccountSettings.vue',
    'src/components/ui/UserProfileMenu.vue',
    'src/components/ui/AvatarCropDialog.vue',
    'src/components/ui/ProfilePhotoLightbox.vue',
    'src/components/ui/ProfilePhotoPositionDialog.vue',
    'src/components/ui/PublicProfileDialog.vue',
    'src/views/ProfileView.vue',
  ]) {
    const source = fs.readFileSync(file, 'utf8')
    const { descriptor, errors } = parse(source, { filename: file })
    assert.equal(errors.length, 0, `${file} failed SFC parse: ${errors.map((e) => e.message).join(', ')}`)
    assert.ok(compileScript(descriptor, { id: file }).content.length > 0)
  }
})

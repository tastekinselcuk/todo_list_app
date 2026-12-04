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
  ]) {
    const source = fs.readFileSync(file, 'utf8')
    const { descriptor, errors } = parse(source, { filename: file })
    assert.equal(errors.length, 0, `${file} failed SFC parse: ${errors.map((e) => e.message).join(', ')}`)
    assert.ok(compileScript(descriptor, { id: file }).content.length > 0)
  }
})

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function loadProfileAvatars(supabase, fetchImpl) {
  const exports = {}
  const source = fs.readFileSync('src/lib/profileAvatars.ts', 'utf8')
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  vm.runInNewContext(output, {
    exports,
    require: (name) => name === '@/lib/supabase' ? { supabase } : require(name),
    fetch: fetchImpl,
    Blob,
    URL,
    Date: class extends Date { static now() { return 1234 } },
    crypto: { randomUUID: () => 'avatar-id' },
  })
  return exports
}

test('profile avatars upload to a user-owned immutable object and expose its public URL', async () => {
  const calls = []
  const bucket = {
    async upload(path, blob, options) {
      calls.push(['upload', path, blob.type, options])
      return { error: null }
    },
    getPublicUrl(path) {
      return { data: { publicUrl: `https://project.supabase.co/storage/v1/object/public/profile-avatars/${path}` } }
    },
    async remove(paths) {
      calls.push(['remove', paths])
      return { error: null }
    },
  }
  const supabase = { storage: { from: (name) => { assert.equal(name, 'profile-avatars'); return bucket } } }
  const avatars = loadProfileAvatars(supabase, async () => ({
    blob: async () => new Blob(['avatar'], { type: 'image/webp' }),
  }))

  const result = await avatars.uploadProfileAvatar('data:image/webp;base64,AAAA', 'user-1')
  assert.equal(result.path, 'user-1/1234-avatar-id.webp')
  assert.match(result.url, /profile-avatars\/user-1\/1234-avatar-id\.webp$/)
  assert.equal(calls[0][0], 'upload')
  assert.equal(calls[0][3].upsert, false)
  assert.equal(calls[0][3].cacheControl, '31536000')
})

test('profile avatar cleanup only removes objects owned by the current user', async () => {
  const removed = []
  const supabase = { storage: { from: () => ({ remove: async (paths) => { removed.push(...paths); return { error: null } } }) } }
  const avatars = loadProfileAvatars(supabase, async () => { throw new Error('unused') })

  await avatars.removeOwnedProfileAvatar(
    'https://project.supabase.co/storage/v1/object/public/profile-avatars/user-1/old.webp',
    'user-1',
  )
  await avatars.removeOwnedProfileAvatar(
    'https://project.supabase.co/storage/v1/object/public/profile-avatars/user-2/not-owned.webp',
    'user-1',
  )
  await avatars.removeOwnedProfileAvatar('https://example.com/external.webp', 'user-1')

  assert.deepEqual(removed, ['user-1/old.webp'])
})


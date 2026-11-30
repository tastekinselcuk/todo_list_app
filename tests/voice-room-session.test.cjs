const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const { EventEmitter } = require('node:events')
const ts = require('typescript')
const vue = require('vue')
const pinia = require('pinia')

const source = ts.transpileModule(readFileSync('src/stores/voiceRooms.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText

function fixture() {
  const media = Promise.withResolvers()
  const started = Promise.withResolvers()
  const auth = vue.reactive({ user: { id: 'listener' } })
  let microphoneCalls = 0
  let lastRoom

  class TestRoom extends EventEmitter {
    localParticipant = {
      identity: 'listener', sid: 'session', name: 'Listener', attributes: {},
      permissions: { canPublish: false }, isMicrophoneEnabled: false,
      audioTrackPublications: new Map(),
      async setMicrophoneEnabled() { microphoneCalls++ },
    }
    remoteParticipants = new Map()
    canPlaybackAudio = true
    disconnected = false
    connect() { lastRoom = this; started.resolve(); return media.promise }
    async disconnect() { this.disconnected = true }
  }

  const exports = {}
  const dependencies = {
    vue, pinia,
    './auth': { useAuthStore: () => auth },
    './ui': { useUIStore: () => ({ addToast() {} }) },
    '@/lib/voiceRoomPresentation': { buildPortraitAvatarSvg: () => '', getCategoryConfig: () => ({ label: 'General' }) },
    '@/lib/supabase': { supabase: { functions: { async invoke(_name, { body }) {
      if (body.action === 'list') return { data: { rooms: [] } }
      return { data: { url: 'wss://test.livekit.cloud', token: 'test', code: 'test-room', title: 'Demo room' } }
    } } } },
    'livekit-client': {
      Room: TestRoom,
      RoomEvent: new Proxy({}, { get: (_target, event) => event }),
    },
  }
  runInNewContext(source, { exports, require: (name) => dependencies[name] })
  return {
    store: exports.useVoiceRoomsStore(pinia.createPinia()), auth, media, started: started.promise,
    get microphoneCalls() { return microphoneCalls },
    get room() { return lastRoom },
  }
}

test('a room appears only after media confirmation, and its listener cannot open the microphone', async () => {
  const demo = fixture()
  const pending = demo.store.connect({ action: 'join', code: 'test-room' })
  await demo.started
  assert.equal(demo.store.connection, 'connecting')
  assert.equal(demo.store.activeRoom, null)
  demo.media.resolve()
  assert.equal(await pending, true)
  assert.equal(demo.store.me.role, 'listener')
  assert.equal(demo.store.participants.length, 1)
  await demo.store.toggleMic()
  assert.equal(demo.microphoneCalls, 0)
  demo.store.isMinimized = true
  assert.equal(demo.room.disconnected, false)
  demo.store.leaveRoom()
  assert.equal(demo.room.disconnected, true)
  assert.equal(demo.store.activeRoom, null)
})

test('account changes and media failures cannot leave a connected-looking room', async () => {
  const changing = fixture()
  const join = changing.store.connect({ action: 'join', code: 'test-room' })
  await changing.started
  changing.auth.user = { id: 'another-account' }
  changing.media.resolve()
  assert.equal(await join, false)
  assert.equal(changing.room.disconnected, true)
  assert.equal(changing.store.activeRoom, null)

  const failed = fixture()
  const failure = failed.store.connect({ action: 'join', code: 'test-room' })
  await failed.started
  failed.media.reject(new Error('offline'))
  assert.equal(await failure, false)
  assert.equal(failed.store.connection, 'idle')
  assert.equal(failed.store.activeRoom, null)
  assert.match(failed.store.error, /Ses bağlantısı kurulamadı/)
})

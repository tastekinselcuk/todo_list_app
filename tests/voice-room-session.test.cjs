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

function fixture({ role = 'listener', remotes = [], profile = { profile: null } } = {}) {
  const media = Promise.withResolvers()
  const started = Promise.withResolvers()
  const identity = role === 'host' ? 'host' : role === 'moderator' ? 'moderator' : 'listener'
  const auth = vue.reactive({ user: { id: identity } })
  const profileStore = vue.reactive(profile)
  let microphoneCalls = 0
  let lastRoom
  const invocations = []

  class TestRoom extends EventEmitter {
    localParticipant = {
      identity, sid: 'session', name: role === 'host' ? 'Host' : role === 'moderator' ? 'Moderator' : 'Listener',
      attributes: role === 'host' ? { voiceHost: '1' } : role === 'moderator' ? { voiceModerator: '1' } : {},
      permissions: { canPublish: role !== 'listener' }, isMicrophoneEnabled: false,
      audioTrackPublications: new Map(),
      async setMicrophoneEnabled() { microphoneCalls++ },
    }
    remoteParticipants = new Map(remotes.map((participant) => [participant.identity, participant]))
    canPlaybackAudio = true
    disconnected = false
    connect() { lastRoom = this; started.resolve(); return media.promise }
    async disconnect() { this.disconnected = true }
  }

  const exports = {}
  const dependencies = {
    vue, pinia,
    './auth': { useAuthStore: () => auth },
    './profile': { useProfileStore: () => profileStore },
    './ui': { useUIStore: () => ({ addToast() {} }) },
    '@/lib/voiceRoomPresentation': { buildPortraitAvatarSvg: () => '', getCategoryConfig: () => ({ label: 'General' }) },
    '@/lib/supabase': { supabase: { functions: { async invoke(_name, { body }) {
      invocations.push(body)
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
    store: exports.useVoiceRoomsStore(pinia.createPinia()), auth, profileStore, media, started: started.promise,
    get microphoneCalls() { return microphoneCalls },
    get room() { return lastRoom },
    invocations,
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

test('hosts transfer an active room before leaving and only hosts can end it', async () => {
  const moderator = {
    identity: 'moderator', sid: 'moderator-session', name: 'Moderator',
    attributes: { voiceModerator: '1' }, permissions: { canPublish: true },
    isMicrophoneEnabled: false, isSpeaking: false,
  }
  const transferring = fixture({ role: 'host', remotes: [moderator] })
  const joined = transferring.store.connect({ action: 'create', title: 'Demo room' })
  await transferring.started
  transferring.media.resolve()
  assert.equal(await joined, true)
  assert.equal(transferring.store.activeModerators.length, 1)
  assert.equal(await transferring.store.leaveRoom('moderator', 'moderator-session'), true)
  assert.deepEqual(
    JSON.parse(JSON.stringify(transferring.invocations.find((body) => body.action === 'leave'))),
    { action: 'leave', code: 'test-room', target: 'moderator', sid: 'moderator-session' },
  )

  const ending = fixture({ role: 'host' })
  const created = ending.store.connect({ action: 'create', title: 'Demo room' })
  await ending.started
  ending.media.resolve()
  assert.equal(await created, true)
  assert.equal(await ending.store.endRoom(), true)
  assert.equal(ending.invocations.some((body) => body.action === 'end' && body.code === 'test-room'), true)

  const listener = fixture()
  const listenerJoin = listener.store.connect({ action: 'join', code: 'test-room' })
  await listener.started
  listener.media.resolve()
  assert.equal(await listenerJoin, true)
  assert.equal(await listener.store.endRoom(), false)
  assert.equal(listener.invocations.some((body) => body.action === 'end'), false)
})

test('voice room lifecycle is server-authoritative and LiveKit webhooks are signature checked', () => {
  const rooms = readFileSync('supabase/functions/voice-rooms/rooms.ts', 'utf8')
  const webhook = readFileSync('supabase/functions/voice-room-webhook/index.ts', 'utf8')
  const config = readFileSync('supabase/config.toml', 'utf8')
  assert.match(rooms, /action === 'end'[\s\S]*!isHost[\s\S]*deleteRoom/)
  assert.match(rooms, /SUCCESSOR_REQUIRED/)
  assert.match(rooms, /updateRoomMetadata[\s\S]*voiceHost: '1'/)
  assert.match(rooms, /previewParticipants/)
  assert.match(rooms, /voiceProfileId/)
  assert.match(rooms, /safeLivekitAvatar/)
  assert.match(webhook, /WebhookReceiver/)
  assert.match(webhook, /receiver\.receive\(rawBody, request\.headers\.get\('authorization'\)/)
  assert.match(config, /\[functions\.voice-room-webhook\][\s\S]*verify_jwt = false/)
})

test('voice room participants inherit profile store avatars and profile navigation metadata', async () => {
  const remoteSpeaker = {
    identity: 'speaker-hash',
    sid: 'speaker-session',
    name: 'Selçuk T',
    attributes: {
      voiceAvatar: 'https://cdn.example/remote.webp',
      voiceProfileId: '11111111-1111-4111-8111-111111111111',
      voiceUsername: 'selcukt',
    },
    permissions: { canPublish: true },
    isMicrophoneEnabled: false,
    isSpeaking: false,
  }
  const demo = fixture({
    role: 'host',
    remotes: [remoteSpeaker],
    profile: {
      profile: {
        avatar_url: 'https://cdn.example/me.webp',
        username: 'hostuser',
      },
    },
  })
  const pending = demo.store.connect({ action: 'create', title: 'Test Oda' })
  await demo.started
  demo.media.resolve()
  assert.equal(await pending, true)
  assert.equal(demo.store.me.avatarUrl, 'https://cdn.example/me.webp')
  assert.equal(demo.store.me.username, 'hostuser')
  assert.equal(demo.store.me.profileId, 'host')
  const remoteView = demo.store.participants.find((p) => p.id === 'speaker-hash')
  assert.equal(remoteView.profileId, '11111111-1111-4111-8111-111111111111')
  assert.equal(remoteView.username, 'selcukt')
  assert.equal(remoteView.avatarUrl, 'https://cdn.example/remote.webp')
})

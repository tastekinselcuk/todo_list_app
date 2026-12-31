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

function fixture({ role = 'listener', remotes = [], profile = { profile: null }, rpc, rosterParticipants = [], deferredTicket, browser = {} } = {}) {
  const media = Promise.withResolvers()
  const started = Promise.withResolvers()
  const identity = role === 'host' ? 'host' : role === 'moderator' ? 'moderator' : 'listener'
  const auth = vue.reactive({ user: { id: identity } })
  const profileStore = vue.reactive(profile)
  let microphoneCalls = 0
  let lastRoom
  const invocations = []
  const timers = new Map()
  const intervals = new Map()
  let timerId = 0
  const timerApi = {
    setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, delay }); return id },
    clearTimeout(id) { timers.delete(id) },
    setInterval(callback, delay) { const id = ++timerId; intervals.set(id, { callback, delay }); return id },
    clearInterval(id) { intervals.delete(id) },
  }
  const devices = new Map()
  class TestRemoteAudioTrack {
    element = { muted: false, remove() { this.removed = true } }
    volume = 1
    attach() { return this.element }
    detach() {}
    setVolume(value) { this.volume = value }
    async getRTCStatsReport() { return this.stats }
  }

  class TestRoom extends EventEmitter {
    localParticipant = {
      identity, sid: 'session', name: role === 'host' ? 'Host' : role === 'moderator' ? 'Moderator' : 'Listener',
      attributes: role === 'host' ? { voiceHost: '1' } : role === 'moderator' ? { voiceModerator: '1' } : {},
      permissions: { canPublish: role !== 'listener' }, isMicrophoneEnabled: false,
      audioTrackPublications: new Map(), connectionQuality: 'good',
      async setMicrophoneEnabled() { microphoneCalls++ },
    }
    remoteParticipants = new Map(remotes.map((participant) => [participant.identity, participant]))
    canPlaybackAudio = true
    disconnected = false
    connect() { lastRoom = this; started.resolve(); return media.promise }
    async disconnect() { this.disconnected = true }
    getActiveDevice(kind) { return devices.get(kind) }
    async switchActiveDevice(kind, id) { devices.set(kind, id); return true }
  }

  const exports = {}
  const dependencies = {
    vue, pinia,
    './auth': { useAuthStore: () => auth },
    './profile': { useProfileStore: () => profileStore },
    './ui': { useUIStore: () => ({ addToast() {} }) },
    '@/lib/voiceRoomPresentation': { buildPortraitAvatarSvg: () => '', getCategoryConfig: () => ({ label: 'General' }) },
    '@/lib/supabase': {
      supabase: {
        ...(rpc ? { rpc } : {}),
        functions: {
          async invoke(_name, { body, signal }) {
            invocations.push(body)
            if (body.action === 'list') return { data: { rooms: [] } }
            if (body.action === 'roster') return { data: { participants: rosterParticipants } }
            if (deferredTicket && (body.action === 'join' || body.action === 'create')) {
              deferredTicket.signal = signal
              return deferredTicket.promise
            }
            return { data: { url: 'wss://test.livekit.cloud', token: 'test', code: 'test-room', title: 'Demo room' } }
          },
        },
      },
    },
    'livekit-client': {
      Room: TestRoom, RemoteAudioTrack: TestRemoteAudioTrack, DisconnectReason: { ROOM_DELETED: 'deleted', PARTICIPANT_REMOVED: 'removed' },
      RoomEvent: new Proxy({}, { get: (_target, event) => event }),
    },
  }
  runInNewContext(source, { exports, require: (name) => dependencies[name], AbortController, ...timerApi, ...browser })
  return {
    store: exports.useVoiceRoomsStore(pinia.createPinia()), auth, profileStore, media, started: started.promise,
    get microphoneCalls() { return microphoneCalls },
    get room() { return lastRoom },
    invocations, exports, devices, TestRemoteAudioTrack, timers, intervals,
    triggerTimeout(delay) {
      for (const [id, timer] of timers) if (timer.delay === delay) { timers.delete(id); timer.callback(); return true }
      return false
    },
    triggerInterval(delay) {
      for (const timer of intervals.values()) if (timer.delay === delay) { timer.callback(); return true }
      return false
    },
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
  assert.match(rooms, /action === 'roster'[\s\S]*listParticipants/)
  assert.match(rooms, /voiceProfileId/)
  assert.match(rooms, /safeLivekitAvatar/)
  assert.match(rooms, /case 'kick':[\s\S]*removeParticipant\(roomName, participant\.identity\)/)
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

test('the room always lists every listener while raised hands stay a separate moderation queue', async () => {
  const listener = (identity, raised = false) => ({
    identity,
    sid: `${identity}-session`,
    name: identity,
    attributes: raised ? { voiceHand: '1' } : {},
    permissions: { canPublish: false },
    isMicrophoneEnabled: false,
    isSpeaking: false,
  })
  const demo = fixture({ role: 'host', remotes: [listener('waiting'), listener('raised', true)] })
  const pending = demo.store.connect({ action: 'create', title: 'Test Oda' })
  await demo.started
  demo.media.resolve()
  assert.equal(await pending, true)
  assert.deepEqual([...demo.store.listeners.map((person) => person.id)].sort(), ['raised', 'waiting'])
  assert.deepEqual(JSON.parse(JSON.stringify(demo.store.handRaiseRequests.map((person) => person.id))), ['raised'])
  assert.equal('listenerFilter' in demo.store, false)

  const panel = readFileSync('src/components/ui/VoiceRoomPanel.vue', 'utf8')
  const lobby = readFileSync('src/components/ui/VoiceRoomLobby.vue', 'utf8')
  assert.doesNotMatch(panel, /Tüm Dinleyiciler|El Kaldıranlar|listenerFilter/)
  assert.doesNotMatch(panel, /Sahnede/)
  assert.doesNotMatch(panel, /<header class="[^"]*border-b/)
  assert.equal((panel.match(/<div class="border-t border-border\/40" \/>/g) || []).length, 0)
  assert.match(panel, /<footer class="relative border-t border-border\/40/)
  assert.doesNotMatch(panel, /Canlı oda[\s\S]{0,120}dinleyici/)
  assert.match(panel, /data-hand-raised-badge/)
  assert.doesNotMatch(panel, /data-pending-requests-bar/)
  assert.doesNotMatch(panel, /Şu anda dinleyicisin|Konuşma isteğin gönderildi/)
  assert.match(panel, /data-voice-requests-popover/)
  assert.match(panel, /data-voice-room-menu-trigger/)
  assert.match(panel, /data-action-remove-participant/)
  assert.match(panel, /voiceRooms\.visitProfile/)
  assert.doesNotMatch(lobby, /Oda kategorileri|Kategori|categoryLabel|selectedCategory|groupCategories/)
  assert.doesNotMatch(lobby, />\s*(?:Katıl|Odayı Aç)\s*</)
  assert.match(lobby, /room\.visiblePreviewAvatars/)
  assert.match(lobby, /voiceRooms\.roomCounts[^\n]*room\.speakerCount[^\n]*room\.listenerCount/)
  assert.match(lobby, /sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4/)
  assert.match(lobby, /min-h-\[148px\][\s\S]*mt-auto[\s\S]*pt-5/)
})

test('remote participant avatars hydrate from public profile or roster even when omitted from LiveKit token', async () => {
  const remoteBase64User = {
    identity: 'chat-test-one-hash',
    sid: 'chat-test-one-session',
    name: 'Chat Test One',
    attributes: {
      voiceProfileId: '22222222-2222-4222-8222-222222222222',
    },
    permissions: { canPublish: false },
    isMicrophoneEnabled: false,
    isSpeaking: false,
  }
  const remotePrivateUser = {
    identity: 'private-user-hash',
    sid: 'private-user-session',
    name: 'Gizli Üye',
    attributes: {},
    permissions: { canPublish: false },
    isMicrophoneEnabled: false,
    isSpeaking: false,
  }
  const demo = fixture({
    role: 'host',
    remotes: [remoteBase64User, remotePrivateUser],
    rpc: async (fn, args) => {
      if (fn === 'get_public_profile' && args.target_id === '22222222-2222-4222-8222-222222222222') {
        return { data: { avatar_url: 'data:image/webp;base64,chatTestOneAvatar', username: 'chattestone' }, error: null }
      }
      return { data: null, error: null }
    },
    rosterParticipants: [
      {
        identity: 'private-user-hash',
        name: 'Gizli Üye',
        avatarUrl: 'https://cdn.example/private-avatar.webp',
      },
    ],
  })
  const pending = demo.store.connect({ action: 'create', title: 'Full stack' })
  await demo.started
  demo.media.resolve()
  assert.equal(await pending, true)
  await new Promise((resolve) => setTimeout(resolve, 20))
  const chatTestOne = demo.store.participants.find((p) => p.id === 'chat-test-one-hash')
  const privateMember = demo.store.participants.find((p) => p.id === 'private-user-hash')
  assert.equal(chatTestOne.avatarUrl, 'data:image/webp;base64,chatTestOneAvatar')
  assert.equal(chatTestOne.username, 'chattestone')
  assert.equal(privateMember.avatarUrl, 'https://cdn.example/private-avatar.webp')
})


test('ticket request cancellation is immediate even if provider ignores abort', async () => {
  const deferredTicket = Promise.withResolvers()
  const demo = fixture({ deferredTicket })
  const pending = demo.store.connect({ action: 'create', title: 'Cancel' })
  assert.equal(demo.store.busy, true)
  demo.store.cancelConnection()
  assert.equal(await pending, false)
  assert.equal(deferredTicket.signal.aborted, true)
  assert.equal(demo.store.connection, 'idle')
  assert.equal(demo.store.activeRoom, null)
  deferredTicket.resolve({ data: { url: 'wss://test.livekit.cloud', token: 'test', code: 'cancelled', title: 'Cancel' } })
  await Promise.resolve()
  assert.equal(demo.room, undefined)
})

test('media join cancel and hard deadline disconnect late success without opening room', async () => {
  for (const timedOut of [false, true]) {
    const demo = fixture()
    const pending = demo.store.connect({ action: 'join', code: 'test-room' })
    await demo.started
    if (timedOut) assert.equal(demo.triggerTimeout(35_000), true)
    else demo.store.cancelConnection()
    assert.equal(await pending, false)
    assert.equal(demo.store.busy, false)
    assert.equal(demo.store.activeRoom, null)
    assert.equal(demo.room.disconnected, true)
    if (timedOut) assert.match(demo.store.error, /zaman aşımı/)
    demo.media.resolve()
    await Promise.resolve()
    assert.equal(demo.store.activeRoom, null)
    assert.equal(demo.intervals.size, 0)
  }
})

test('reconnecting is bounded, recovery cancels deadline, room switch does not abandon host', async () => {
  const demo = fixture({ role: 'host' })
  const pending = demo.store.connect({ action: 'create', title: 'Home' })
  await demo.started
  demo.media.resolve()
  assert.equal(await pending, true)
  assert.equal(await demo.store.connect({ action: 'join', code: 'other' }), false)
  assert.equal(demo.room.disconnected, false)
  demo.room.emit('SignalReconnecting')
  assert.equal(demo.store.connection, 'reconnecting')
  assert.equal(demo.store.canUseMic, false)
  demo.room.emit('Reconnecting')
  assert.equal([...demo.timers.values()].filter((timer) => timer.delay === 30_000).length, 1)
  demo.room.emit('Reconnected')
  assert.equal(demo.store.connection, 'connected')
  assert.equal(demo.triggerTimeout(30_000), false)
  demo.room.emit('Reconnecting')
  assert.equal(demo.triggerTimeout(30_000), true)
  assert.equal(demo.store.connection, 'idle')
  assert.equal(demo.store.activeRoom, null)
  assert.equal(demo.room.disconnected, true)
  assert.equal(demo.intervals.size, 0)
})

test('WebRTC RTT, jitter and incoming loss use selected audio transport and interval deltas', () => {
  const { summarizeVoiceStats } = fixture().exports
  const first = new Map([
    ['transport', { type: 'transport', selectedCandidatePairId: 'correct' }],
    ['correct', { type: 'candidate-pair', id: 'correct', currentRoundTripTime: .08 }],
    ['wrong', { type: 'candidate-pair', id: 'wrong', currentRoundTripTime: .9, nominated: true, state: 'succeeded' }],
    ['in', { type: 'inbound-rtp', id: 'in', kind: 'audio', jitter: .014, packetsLost: 4, packetsReceived: 96 }],
    ['video', { type: 'inbound-rtp', id: 'video', kind: 'video', jitter: 3, packetsLost: 200, packetsReceived: 1 }],
  ])
  const a = summarizeVoiceStats(first, new Map())
  assert.equal(a.rttMs, 80)
  assert.equal(a.jitterMs, 14)
  assert.equal(a.hasLossDelta, false)
  first.set('in', { type: 'inbound-rtp', id: 'in', kind: 'audio', jitter: .02, packetsLost: 6, packetsReceived: 194 })
  const b = summarizeVoiceStats(first, a.counters)
  assert.equal(b.received, 98)
  assert.equal(b.lost, 2)
  assert.equal(b.hasLossDelta, true)
  assert.equal(b.jitterMs, 20)
})

test('participant volume combines with master volume, survives resubscription and stays local', async () => {
  const remote = { identity: 'speaker', sid: 'speaker-session', name: 'Speaker', attributes: {}, permissions: { canPublish: true }, isMicrophoneEnabled: true }
  const demo = fixture({ remotes: [remote], browser: { document: { body: { appendChild() {} }, createElement() { return { volume: 1 } } } } })
  const pending = demo.store.connect({ action: 'join', code: 'test-room' })
  await demo.started
  demo.media.resolve()
  await pending
  const track = new demo.TestRemoteAudioTrack()
  demo.room.emit('TrackSubscribed', track, {}, remote)
  demo.store.setParticipantVolume('speaker', 50)
  demo.store.setOutputVolume(60)
  assert.equal(track.volume, .3)
  demo.store.toggleOutputMute()
  assert.equal(track.element.muted, true)
  demo.room.emit('TrackUnsubscribed', track)
  assert.equal(track.element.removed, true)
  const retrack = new demo.TestRemoteAudioTrack()
  demo.room.emit('TrackSubscribed', retrack, {}, remote)
  assert.equal(retrack.volume, 0)
  assert.equal(retrack.element.muted, true)
  demo.store.toggleOutputMute()
  assert.equal(retrack.volume, .3)
  assert.equal(demo.invocations.some((item) => item.action === 'mute'), false)
  await demo.store.leaveRoom()
  assert.equal(retrack.element.removed, true)
  assert.equal(Object.keys(demo.store.participantVolumes).length, 0)
})

test('cancelled microphone testing never publishes audio and stops late permission result', async () => {
  const microphone = Promise.withResolvers()
  let stopped = 0
  const browser = { navigator: { mediaDevices: { getUserMedia: () => microphone.promise } }, AudioContext: class {} }
  const demo = fixture({ role: 'host', browser })
  const pending = demo.store.connect({ action: 'create', title: 'Local test' })
  await demo.started
  demo.media.resolve()
  await pending
  const testing = demo.store.startMicrophoneTest()
  assert.equal(demo.store.micTestState, 'requesting')
  assert.equal(demo.store.canUseMic, false)
  demo.store.stopMicrophoneTest()
  microphone.resolve({ getTracks: () => [{ stop: () => stopped++ }] })
  await testing
  assert.equal(stopped, 1)
  assert.equal(demo.store.micTestState, 'idle')
  assert.equal(demo.microphoneCalls, 0)
  assert.equal(demo.store.canUseMic, true)
})

test('device selection is explicit and rejects unknown devices', async () => {
  let requests = 0
  const browser = { navigator: { mediaDevices: {
    enumerateDevices: async () => [
      { deviceId: 'mic-2', kind: 'audioinput', label: 'Mic' },
      { deviceId: 'speaker-2', kind: 'audiooutput', label: 'Speaker' },
    ],
    getUserMedia: () => { requests++; throw Error('unexpected') },
  } }, HTMLMediaElement: class { setSinkId() {} } }
  const demo = fixture({ browser })
  const pending = demo.store.connect({ action: 'join', code: 'test-room' })
  await demo.started
  demo.media.resolve()
  await pending
  await demo.store.refreshAudioDevices()
  assert.equal(requests, 0)
  assert.equal(await demo.store.setAudioDevice('audioinput', 'unknown'), false)
  assert.equal(await demo.store.setAudioDevice('audioinput', 'mic-2'), true)
  assert.equal(demo.store.microphoneId, 'mic-2')
  assert.equal(await demo.store.setAudioDevice('audiooutput', 'speaker-2'), true)
  assert.equal(demo.store.speakerId, 'speaker-2')
  assert.equal(demo.microphoneCalls, 0)
})

import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { Participant, RemoteAudioTrack, Room } from 'livekit-client'
import { supabase } from '@/lib/supabase'
import { getCategoryConfig } from '@/lib/voiceRoomPresentation'
import { useAuthStore } from './auth'
import { useProfileStore } from './profile'
import type { GroupCategory } from './teams'
import { useUIStore } from './ui'

interface RoomDetails {
  title: string
  category: GroupCategory
  description: string
  mode: 'speaker' | 'listen'
}

interface RoomTicket extends RoomDetails {
  code: string
  url: string
  token: string
}

export interface RoomParticipantPreview {
  name: string
  avatarUrl?: string
  role?: 'host' | 'moderator' | 'speaker' | 'listener'
  profileId?: string
}

interface RoomSummary extends RoomDetails {
  code: string
  hostProfileId?: string
  hostUsername?: string
  hostName: string
  hostAvatarUrl?: string
  hostOnline: boolean
  participantCount: number
  speakerCount: number
  speakerNames: string[]
  speakerAvatars?: string[]
  previewParticipants?: RoomParticipantPreview[]
}

const errors: Record<string, string> = {
  MEDIA_NOT_CONFIGURED: 'Sesli oda sunucusu henüz yapılandırılmadı.',
  VOICE_BACKEND_UNAVAILABLE: 'Sesli oda sunucusuna ulaşılamadı. Biraz sonra tekrar dene.',
  SIGN_IN_REQUIRED: 'Sesli odaya girmek için oturumunu doğrula.',
  INVALID_TITLE: 'Oda adı 1 ile 80 karakter arasında olmalı.',
  INVALID_CODE: 'Geçerli bir oda kodu gir.',
  ROOM_GONE: 'Bu oda kapanmış veya kod artık geçerli değil.',
  HOST_OFFLINE: 'Ev sahibi henüz odaya bağlanmadı.',
  ALREADY_JOINED: 'Bu hesap başka bir sekmede veya cihazda odaya bağlı.',
  ROOM_FULL: 'Oda dolu.',
  RATE_LIMITED: 'Kısa sürede çok fazla oda işlemi yapıldı. Biraz bekleyip tekrar dene.',
  PARTICIPANT_CHANGED: 'Katılımcının bağlantısı değişti. Tekrar dene.',
  NO_REQUEST: 'Katılımcının bekleyen söz isteği yok.',
  NO_INVITE: 'Konuşmacı daveti artık geçerli değil.',
  SPEAKER_REQUIRED: 'Bu işlem için önce konuşmacı olmalısın.',
  SUCCESSOR_REQUIRED: 'Odadan ayrılmadan önce aktif bir moderatör atamalısın.',
  SUCCESSOR_CHANGED: 'Seçilen moderatör artık odada değil. Başka bir moderatör seç.',
  NOT_A_LISTENER: 'Bu katılımcının zaten konuşma izni var.',
  FORBIDDEN: 'Bu işlem için oda yetkin yok.',
}

const JOIN_TIMEOUT_MS = 35_000
const RECONNECT_TIMEOUT_MS = 30_000
const QUALITY_INTERVAL_MS = 5_000
const MIC_TEST_TIMEOUT_MS = 20_000

async function request<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const result = await supabase.functions.invoke('voice-rooms', { body, timeout: 25_000, ...(signal ? { signal } : {}) })
  if (result.error) {
    let code: string | undefined
    try {
      code = (await (result.error.context as Response).json()).error
    } catch {
      // Connection errors do not have a JSON response.
    }
    throw new Error((code && errors[code]) || errors.VOICE_BACKEND_UNAVAILABLE)
  }
  return result.data as T
}

type AudioDeviceKind = 'audioinput' | 'audiooutput'
type VoiceQuality = 'excellent' | 'good' | 'poor' | 'lost' | 'unknown'
type PacketCounters = { received: number; lost: number }
type VoiceMetrics = { rttMs: number | null; jitterMs: number | null; lossPercent: number | null; sampledTracks: number; availableTracks: number }

const emptyMetrics = (): VoiceMetrics => ({ rttMs: null, jitterMs: null, lossPercent: null, sampledTracks: 0, availableTracks: 0 })
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const clampVolume = (value: number) => Math.max(0, Math.min(100, value))

// Only current-session aggregate transport metrics are held in memory. RTT is
// a round trip to a WebRTC endpoint, not speaker-to-listener audio latency.
export function summarizeVoiceStats(
  report: RTCStatsReport,
  previous: Map<string, PacketCounters>,
) {
  const stats: Array<Record<string, unknown>> = []
  report.forEach((item) => stats.push(item as unknown as Record<string, unknown>))
  const selectedPairIds = new Set(stats.filter((item) => item.type === 'transport' && typeof item.selectedCandidatePairId === 'string').map((item) => item.selectedCandidatePairId))
  let rttMs: number | null = null
  let jitterMs: number | null = null
  let received = 0
  let lost = 0
  let hasLossDelta = false
  const counters = new Map<string, PacketCounters>()
  const max = (current: number | null, next: number) => Math.max(current ?? 0, next)
  for (const item of stats) {
    if (item.type === 'candidate-pair' && (selectedPairIds.has(item.id) || (selectedPairIds.size === 0 && item.nominated === true && item.state === 'succeeded'))) {
      if (finite(item.currentRoundTripTime) && item.currentRoundTripTime >= 0) rttMs = max(rttMs, item.currentRoundTripTime * 1000)
    }
    if ((item.kind ?? item.mediaType) !== 'audio') continue
    if (item.type === 'remote-inbound-rtp' && finite(item.roundTripTime) && item.roundTripTime >= 0) rttMs = max(rttMs, item.roundTripTime * 1000)
    if (item.type !== 'inbound-rtp') continue
    if (finite(item.jitter) && item.jitter >= 0) jitterMs = max(jitterMs, item.jitter * 1000)
    if (typeof item.id !== 'string' || !finite(item.packetsReceived) || !finite(item.packetsLost)) continue
    const now = { received: item.packetsReceived, lost: item.packetsLost }
    counters.set(item.id, now)
    const before = previous.get(item.id)
    if (!before || now.received < before.received) continue
    const deltaReceived = now.received - before.received
    const deltaLost = Math.max(0, now.lost - before.lost)
    if (deltaReceived + deltaLost <= 0) continue
    received += deltaReceived
    lost += deltaLost
    hasLossDelta = true
  }
  return { rttMs, jitterMs, received, lost, hasLossDelta, counters }
}

interface HydratedParticipantLookup {
  byProfileId: Record<string, string>
  byIdentity: Record<string, string>
  byName: Record<string, string>
  usernamesByProfileId: Record<string, string>
}

function viewOf(
  participant: Participant,
  localIdentity?: string,
  localAvatarUrl?: string,
  localUserId?: string,
  localUsername?: string,
  hydrated?: HydratedParticipantLookup,
) {
  const host = participant.attributes.voiceHost === '1'
  const canSpeak = participant.permissions?.canPublish === true
  const micOpen = participant.isMicrophoneEnabled
  const name = participant.name || 'Katılımcı'
  const profileId =
    participant.attributes.voiceProfileId ||
    (localIdentity && participant.identity === localIdentity ? (localUserId || '') : '')
  const normName = name.trim().toLocaleLowerCase('tr')
  const customAvatar =
    (localIdentity && participant.identity === localIdentity && localAvatarUrl) ||
    participant.attributes.voiceAvatar ||
    (profileId ? hydrated?.byProfileId[profileId] || '' : '') ||
    hydrated?.byIdentity[participant.identity] ||
    (normName ? hydrated?.byName[normName] || '' : '') ||
    ''
  const username =
    participant.attributes.voiceUsername ||
    (localIdentity && participant.identity === localIdentity ? (localUsername || '') : '') ||
    (profileId ? hydrated?.usernamesByProfileId[profileId] || '' : '')
  return {
    id: participant.identity,
    user_id: participant.identity,
    profileId,
    username,
    sid: participant.sid,
    name,
    role: host ? 'host' : canSpeak && participant.attributes.voiceModerator === '1' ? 'moderator' : canSpeak ? 'speaker' : 'listener',
    avatarUrl: customAvatar,
    customAvatarUrl: customAvatar,
    micOpen,
    speaking: micOpen && participant.isSpeaking,
    isMuted: !micOpen,
    isSpeaking: micOpen && participant.isSpeaking,
    handRaised: !canSpeak && participant.attributes.voiceHand === '1',
    invitedBy: !canSpeak ? participant.attributes.voiceInvite : undefined,
  } as const
}

export const useVoiceRoomsStore = defineStore('voiceRooms', () => {
  const auth = useAuthStore()
  const profileStore = useProfileStore()
  const ui = useUIStore()
  const roomDetails = ref<(RoomDetails & { code: string }) | null>(null)
  const ownedRooms = ref<RoomSummary[]>([])
  const connection = ref<'idle' | 'connecting' | 'connected' | 'reconnecting'>('idle')
  const participants = ref<ReturnType<typeof viewOf>[]>([])
  const localIdentity = ref('')
  const isMinimized = ref(false)
  const error = ref('')
  const micPending = ref(false)
  const actionPending = ref(false)
  const needsAudioGesture = ref(false)
  const outputMuted = ref(false)
  const outputVolume = ref(100)
  const participantVolumes = ref<Record<string, number>>({})
  const quality = ref<VoiceQuality>('unknown')
  const metrics = ref<VoiceMetrics>(emptyMetrics())
  const audioDevices = ref<Array<{ deviceId: string; kind: AudioDeviceKind; label: string }>>([])
  const microphoneId = ref('default')
  const speakerId = ref('default')
  const devicePending = ref(false)
  const deviceError = ref('')
  const micTestState = ref<'idle' | 'requesting' | 'testing'>('idle')
  const micTestLevel = ref(0)
  const supportsOutputSelection = computed(() => typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype)
  const supportsParticipantVolume = computed(() => {
    if (typeof document === 'undefined') return false
    try {
      const element = document.createElement('audio')
      element.volume = 0.5
      return element.volume === 0.5
    } catch { return false }
  })
  let joinAbort: AbortController | null = null
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  let qualityTimer: ReturnType<typeof setInterval> | undefined
  let qualityGeneration = 0
  let qualityInFlight = false
  let qualityOffset = 0
  const pendingStats = new Set<object>()
  const lastCounters = new Map<object, Map<string, PacketCounters>>()
  let micTestGeneration = 0
  let micTestStream: MediaStream | undefined
  let micTestContext: AudioContext | undefined
  let micTestFrame: number | undefined
  let micTestTimer: ReturnType<typeof setTimeout> | undefined
  const selectedParticipantId = ref<string | null>(null)
  const showAllListeners = ref(false)
  const hydratedAvatarsByProfileId = ref<Record<string, string>>({})
  const hydratedAvatarsByIdentity = ref<Record<string, string>>({})
  const hydratedAvatarsByName = ref<Record<string, string>>({})
  const hydratedUsernamesByProfileId = ref<Record<string, string>>({})
  const attemptedProfileLookups = new Set<string>()
  let session: Room | null = null
  let attempt = 0
  let disconnectIntent: 'leave' | 'end' | null = null
  let loadRoomsPromise: Promise<void> | null = null
  let lastRoomsLoadedAt = 0
  let roomsGeneration = 0
  let rosterFetchCode = ''
  let rosterFetchKey = ''
  let rosterInFlight = false
  const audioElements = new Map<RemoteAudioTrack, { element: HTMLMediaElement; participantId: string }>()

  const me = computed(() => participants.value.find((participant) => participant.id === localIdentity.value))
  const host = computed(() => participants.value.find((participant) => participant.role === 'host'))
  const activeRoom = computed(() => {
    if (!roomDetails.value) return null
    const details = roomDetails.value
    const category = getCategoryConfig(details.category)
    return {
      ...details,
      categoryLabel: category.label,
      categoryBadgeClass: category.badgeClass,
      avatarClass: category.avatarClass,
      hostName: host.value?.name || 'Ev Sahibi',
      hostAvatarUrl: host.value?.customAvatarUrl || '',
      hostProfileId: host.value?.profileId || '',
      hostUsername: host.value?.username || '',
    }
  })
  const busy = computed(() => connection.value === 'connecting')
  const speakersAndHost = computed(() => participants.value.filter((participant) => participant.role !== 'listener'))
  const listeners = computed(() => participants.value.filter((participant) => participant.role === 'listener'))
  const handRaiseRequests = computed(() => participants.value.filter((participant) => participant.handRaised))
  const activeModerators = computed(() => participants.value.filter((participant) => participant.role === 'moderator'))
  const activeSpeaker = computed(() => participants.value.find((participant) => participant.speaking))
  const selectedParticipant = computed(() => participants.value.find((participant) => participant.id === selectedParticipantId.value))
  const canManageRoomModerators = computed(() => me.value?.role === 'host')
  const canManageRoomSpeakers = computed(() => canManageRoomModerators.value || me.value?.role === 'moderator')
  const canUseMic = computed(() => Boolean(me.value && me.value.role !== 'listener' && connection.value === 'connected' && micTestState.value === 'idle' && !devicePending.value))
  const myPendingInvitation = computed(() => {
    const inviter = me.value?.invitedBy
    return inviter ? { invitedByName: participants.value.find((participant) => participant.id === inviter)?.name || 'Oda yönetimi' } : null
  })

  function harvestRoomSummaryAvatars(summary: RoomSummary): boolean {
    let updated = false
    const hostAv = typeof summary.hostAvatarUrl === 'string' ? summary.hostAvatarUrl.trim() : ''
    if (summary.hostProfileId && hostAv && hydratedAvatarsByProfileId.value[summary.hostProfileId] !== hostAv) {
      hydratedAvatarsByProfileId.value[summary.hostProfileId] = hostAv
      updated = true
    }
    if (summary.hostProfileId && summary.hostUsername && !hydratedUsernamesByProfileId.value[summary.hostProfileId]) {
      hydratedUsernamesByProfileId.value[summary.hostProfileId] = summary.hostUsername
      updated = true
    }
    const nameCounts = new Map<string, number>()
    const bump = (rawName?: string) => {
      const key = (rawName || '').trim().toLocaleLowerCase('tr')
      if (key) nameCounts.set(key, (nameCounts.get(key) || 0) + 1)
    }
    bump(summary.hostName)
    for (const p of summary.previewParticipants || []) {
      const pAv = typeof p.avatarUrl === 'string' ? p.avatarUrl.trim() : ''
      if (p.profileId && pAv && hydratedAvatarsByProfileId.value[p.profileId] !== pAv) {
        hydratedAvatarsByProfileId.value[p.profileId] = pAv
        updated = true
      }
      bump(p.name)
    }
    const hostKey = (summary.hostName || '').trim().toLocaleLowerCase('tr')
    if (hostKey && hostAv && nameCounts.get(hostKey) === 1 && hydratedAvatarsByName.value[hostKey] !== hostAv) {
      hydratedAvatarsByName.value[hostKey] = hostAv
      updated = true
    }
    for (const p of summary.previewParticipants || []) {
      const pAv = typeof p.avatarUrl === 'string' ? p.avatarUrl.trim() : ''
      const pKey = (p.name || '').trim().toLocaleLowerCase('tr')
      if (pKey && pAv && nameCounts.get(pKey) === 1 && hydratedAvatarsByName.value[pKey] !== pAv) {
        hydratedAvatarsByName.value[pKey] = pAv
        updated = true
      }
    }
    return updated
  }

  function hydrateRemoteAvatars(room: Room) {
    const missing = participants.value.filter(
      (participant) => participant.id !== localIdentity.value && !participant.avatarUrl,
    )
    if (!missing.length) return

    if (typeof supabase.rpc === 'function') {
      for (const participant of missing) {
        const pid = participant.profileId
        if (!pid || attemptedProfileLookups.has(pid)) continue
        attemptedProfileLookups.add(pid)
        void (async () => {
          try {
            const { data, error: rpcError } = await supabase.rpc('get_public_profile', { target_id: pid })
            if (session !== room || rpcError || !data || typeof data !== 'object') return
            const record = data as Record<string, unknown>
            const av = typeof record.avatar_url === 'string' ? record.avatar_url.trim() : ''
            const uname = typeof record.username === 'string' ? record.username.trim() : ''
            let changed = false
            if (av && hydratedAvatarsByProfileId.value[pid] !== av) {
              hydratedAvatarsByProfileId.value[pid] = av
              changed = true
            }
            if (uname && !hydratedUsernamesByProfileId.value[pid]) {
              hydratedUsernamesByProfileId.value[pid] = uname
              changed = true
            }
            if (changed && session === room) sync(room)
          } catch {
            // Best-effort profile avatar lookup; roster fallback below handles private profiles.
          }
        })()
      }
    }

    const code = roomDetails.value?.code || ''
    const missingKey = missing.map((participant) => participant.id).sort().join(',')
    if (
      code &&
      connection.value === 'connected' &&
      !rosterInFlight &&
      (rosterFetchCode !== code || rosterFetchKey !== missingKey)
    ) {
      rosterInFlight = true
      rosterFetchCode = code
      rosterFetchKey = missingKey
      void (async () => {
        try {
          const res = await request<{
            participants?: Array<{ identity: string; profileId?: string; username?: string; name?: string; avatarUrl?: string }>
          }>({ action: 'roster', code })
          if (session !== room || roomDetails.value?.code !== code || !Array.isArray(res?.participants)) return
          let changed = false
          for (const entry of res.participants) {
            const av = typeof entry.avatarUrl === 'string' ? entry.avatarUrl.trim() : ''
            if (entry.identity && av && hydratedAvatarsByIdentity.value[entry.identity] !== av) {
              hydratedAvatarsByIdentity.value[entry.identity] = av
              changed = true
            }
            if (entry.profileId && av && hydratedAvatarsByProfileId.value[entry.profileId] !== av) {
              hydratedAvatarsByProfileId.value[entry.profileId] = av
              changed = true
            }
            if (entry.profileId && typeof entry.username === 'string' && entry.username.trim() && !hydratedUsernamesByProfileId.value[entry.profileId]) {
              hydratedUsernamesByProfileId.value[entry.profileId] = entry.username.trim()
              changed = true
            }
          }
          if (changed && session === room) sync(room)
        } catch {
          // Ignore when backend has not deployed roster action yet.
        } finally {
          if (session === room) rosterInFlight = false
        }
      })()
    }
  }

  async function loadRooms(force = false) {
    const userId = auth.user?.id
    if (!userId) return
    if (loadRoomsPromise) return loadRoomsPromise
    if (!force && Date.now() - lastRoomsLoadedAt < 5000) return
    const generation = roomsGeneration
    loadRoomsPromise = (async () => {
      try {
        const { rooms } = await request<{ rooms: RoomSummary[] }>({ action: 'list' })
        if (auth.user?.id === userId && generation === roomsGeneration) {
          ownedRooms.value = rooms
          const activeCode = roomDetails.value?.code
          if (activeCode && session) {
            const matched = rooms.find((room) => room.code === activeCode)
            if (matched && harvestRoomSummaryAvatars(matched)) sync(session)
          }
        }
      } catch {
        if (auth.user?.id === userId && generation === roomsGeneration) ownedRooms.value = []
      } finally {
        if (generation === roomsGeneration) {
          lastRoomsLoadedAt = Date.now()
          loadRoomsPromise = null
        }
      }
    })()
    return loadRoomsPromise
  }

  function sync(room: Room) {
    if (room !== session) return
    localIdentity.value = room.localParticipant.identity
    const myAvatarUrl = profileStore.profile?.avatar_url || (auth.user as { avatarUrl?: string } | null)?.avatarUrl || ''
    const myUserId = auth.user?.id || ''
    const myUsername = profileStore.profile?.username || ''
    const hydrated: HydratedParticipantLookup = {
      byProfileId: hydratedAvatarsByProfileId.value,
      byIdentity: hydratedAvatarsByIdentity.value,
      byName: hydratedAvatarsByName.value,
      usernamesByProfileId: hydratedUsernamesByProfileId.value,
    }
    participants.value = [room.localParticipant, ...room.remoteParticipants.values()]
      .filter((participant) => participant.identity && participant.sid)
      .map((participant) => viewOf(participant, room.localParticipant.identity, myAvatarUrl, myUserId, myUsername, hydrated))
    needsAudioGesture.value = !room.canPlaybackAudio
    const reportedQuality = room.localParticipant.connectionQuality
    quality.value = connection.value === 'connected' && ['excellent', 'good', 'poor', 'lost'].includes(reportedQuality) ? reportedQuality as VoiceQuality : 'unknown'
    hydrateRemoteAvatars(room)
  }

  function detachAudio(track: RemoteAudioTrack) {
    const entry = audioElements.get(track)
    if (!entry) return
    try {
      track.detach(entry.element)
    } finally {
      entry.element.remove()
      audioElements.delete(track)
      lastCounters.delete(track)
    }
  }

  function stopQuality() {
    if (qualityTimer !== undefined) clearInterval(qualityTimer)
    qualityTimer = undefined
    qualityGeneration++
    qualityInFlight = false
    qualityOffset = 0
    lastCounters.clear()
    pendingStats.clear()
    metrics.value = emptyMetrics()
    quality.value = 'unknown'
  }

  async function sampleQuality(room: Room) {
    if (qualityInFlight || session !== room || connection.value !== 'connected') return
    qualityInFlight = true
    const generation = qualityGeneration
    const tracks = [...audioElements.keys(), ...Array.from(room.localParticipant.audioTrackPublications.values())
      .map((publication) => publication.track).filter((track): track is NonNullable<typeof track> => Boolean(track))]
      .filter((track) => typeof track.getRTCStatsReport === 'function')
    const active = new Set<object>(tracks)
    for (const track of lastCounters.keys()) if (!active.has(track)) lastCounters.delete(track)
    // Sample at most eight audio tracks per interval, rotating in larger rooms.
    const sample = [...tracks.slice(qualityOffset), ...tracks.slice(0, qualityOffset)].filter((track) => !pendingStats.has(track)).slice(0, 8)
    qualityOffset = tracks.length ? (qualityOffset + sample.length) % tracks.length : 0
    const aggregate = emptyMetrics()
    aggregate.availableTracks = tracks.length
    let received = 0
    let lost = 0
    let hasLossDelta = false
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const jobs = sample.map(async (track) => {
        pendingStats.add(track)
        try { return await track.getRTCStatsReport() }
        finally { if (generation === qualityGeneration) pendingStats.delete(track) }
      })
      const reports = await Promise.race([
        Promise.allSettled(jobs),
        new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 2_000) }),
      ])
      if (session !== room || generation !== qualityGeneration || connection.value !== 'connected') return
      if (!reports) { metrics.value = aggregate; return }
      for (let index = 0; index < reports.length; index++) {
        const report = reports[index]
        if (report.status !== 'fulfilled' || !report.value || !active.has(sample[index])) continue
        const track = sample[index]
        const summary = summarizeVoiceStats(report.value, lastCounters.get(track) ?? new Map())
        if (audioElements.has(track as RemoteAudioTrack) || Array.from(room.localParticipant.audioTrackPublications.values()).some((publication) => publication.track === track)) {
          lastCounters.set(track, summary.counters)
        } else continue
        aggregate.sampledTracks++
        if (summary.rttMs !== null) aggregate.rttMs = Math.max(aggregate.rttMs ?? 0, summary.rttMs)
        if (summary.jitterMs !== null) aggregate.jitterMs = Math.max(aggregate.jitterMs ?? 0, summary.jitterMs)
        received += summary.received
        lost += summary.lost
        hasLossDelta ||= summary.hasLossDelta
      }
      aggregate.lossPercent = hasLossDelta ? lost * 100 / (received + lost) : null
      metrics.value = aggregate
    } catch {
      if (session === room && generation === qualityGeneration) metrics.value = emptyMetrics()
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      if (session === room && generation === qualityGeneration) qualityInFlight = false
    }
  }

  function startQuality(room: Room) {
    stopQuality()
    void sampleQuality(room)
    qualityTimer = setInterval(() => { void sampleQuality(room) }, QUALITY_INTERVAL_MS)
  }

  function clearReconnectDeadline() {
    if (reconnectTimer !== undefined) clearTimeout(reconnectTimer)
    reconnectTimer = undefined
  }

  function stopMicrophoneTest() {
    micTestGeneration++
    if (micTestTimer !== undefined) clearTimeout(micTestTimer)
    micTestTimer = undefined
    if (micTestFrame !== undefined) cancelAnimationFrame(micTestFrame)
    micTestFrame = undefined
    micTestStream?.getTracks().forEach((track) => track.stop())
    micTestStream = undefined
    if (micTestContext) void micTestContext.close().catch(() => {})
    micTestContext = undefined
    micTestLevel.value = 0
    micTestState.value = 'idle'
  }

  function clearSession() {
    attempt++
    joinAbort?.abort()
    joinAbort = null
    disconnectIntent = null
    clearReconnectDeadline()
    stopQuality()
    stopMicrophoneTest()
    const room = session
    session = null
    let disconnected: Promise<void> | undefined
    if (room) {
      room.removeAllListeners()
      for (const publication of room.localParticipant.audioTrackPublications.values()) publication.track?.stop()
      for (const track of audioElements.keys()) {
        try { detachAudio(track) } catch { /* Continue cleanup even if a track is already disposed. */ }
      }
      disconnected = room.disconnect(true).catch(() => {})
    }
    roomDetails.value = null
    participants.value = []
    localIdentity.value = ''
    isMinimized.value = false
    needsAudioGesture.value = false
    micPending.value = false
    actionPending.value = false
    participantVolumes.value = {}
    audioDevices.value = []
    microphoneId.value = 'default'
    speakerId.value = 'default'
    devicePending.value = false
    deviceError.value = ''
    selectedParticipantId.value = null
    showAllListeners.value = false
    hydratedAvatarsByIdentity.value = {}
    hydratedAvatarsByName.value = {}
    rosterFetchCode = ''
    rosterFetchKey = ''
    rosterInFlight = false
    connection.value = 'idle'
    return disconnected
  }

  async function leaveRoom(successorId?: string, successorSid?: string) {
    const code = roomDetails.value?.code
    if (!code) return false
    const pending = attempt
    const userId = auth.user?.id
    const role = me.value?.role
    if (role === 'host' || role === 'moderator') {
      if (actionPending.value || connection.value !== 'connected') return false
      actionPending.value = true
      disconnectIntent = 'leave'
      try {
        await request({ action: 'leave', code, ...(successorId ? { target: successorId, sid: successorSid } : {}) })
      } catch (failure) {
        if (pending === attempt) {
          disconnectIntent = null
          error.value = failure instanceof Error ? failure.message : errors.VOICE_BACKEND_UNAVAILABLE
          actionPending.value = false
        }
        return false
      }
    }
    if (pending !== attempt) return auth.user?.id === userId && !session
    ownedRooms.value = ownedRooms.value.filter((room) => room.code !== code)
    void clearSession()
    void loadRooms(true)
    return true
  }

  async function endRoom() {
    const code = roomDetails.value?.code
    if (!code || me.value?.role !== 'host' || actionPending.value || connection.value !== 'connected') return false
    const pending = attempt
    const userId = auth.user?.id
    actionPending.value = true
    disconnectIntent = 'end'
    try {
      await request({ action: 'end', code })
    } catch (failure) {
      if (pending === attempt) {
        disconnectIntent = null
        error.value = failure instanceof Error ? failure.message : errors.VOICE_BACKEND_UNAVAILABLE
        actionPending.value = false
      }
      return false
    }
    if (pending !== attempt) return auth.user?.id === userId && !session
    ownedRooms.value = ownedRooms.value.filter((room) => room.code !== code)
    void clearSession()
    void loadRooms(true)
    return true
  }

  function minimizeRoom() {
    isMinimized.value = true
    selectedParticipantId.value = null
    stopMicrophoneTest()
  }

  async function connect(body: ({ action: 'create' } & Partial<RoomDetails> & { title: string }) | { action: 'join'; code: string }) {
    if (busy.value) return false
    if (activeRoom.value) {
      if (body.action === 'join' && activeRoom.value.code === body.code.trim().toLowerCase()) {
        isMinimized.value = false
        return true
      }
      // A host must explicitly leave/transfer, not silently abandon a room.
      error.value = 'Başka bir sesli odaya geçmeden önce mevcut odadan ayrıl.'
      isMinimized.value = false
      return false
    }
    error.value = ''
    connection.value = 'connecting'
    const pending = ++attempt
    const controller = new AbortController()
    joinAbort = controller
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; controller.abort() }, JOIN_TIMEOUT_MS)
    const aborted = new Promise<never>((_resolve, reject) => {
      controller.signal.addEventListener('abort', () => reject(new Error(timedOut ? 'Bağlantı zaman aşımına uğradı. Tekrar dene.' : 'Bağlantı iptal edildi.')), { once: true })
    })
    try {
      const [ticket, sdk] = await Promise.race([Promise.all([request<RoomTicket>(body, controller.signal), import('livekit-client')]), aborted])
      if (pending !== attempt) return false
      if (controller.signal.aborted) throw new Error('Bağlantı zaman aşımına uğradı. Tekrar dene.')
      const room = new sdk.Room({
        audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        publishDefaults: { stopMicTrackOnMute: true },
      })
      session = room
      const update = () => sync(room)
      for (const event of [
        sdk.RoomEvent.ParticipantConnected, sdk.RoomEvent.ParticipantDisconnected,
        sdk.RoomEvent.ParticipantAttributesChanged, sdk.RoomEvent.ActiveSpeakersChanged,
        sdk.RoomEvent.TrackMuted, sdk.RoomEvent.TrackUnmuted,
        sdk.RoomEvent.TrackPublished, sdk.RoomEvent.TrackUnpublished,
        sdk.RoomEvent.LocalTrackPublished, sdk.RoomEvent.LocalTrackUnpublished,
        sdk.RoomEvent.AudioPlaybackStatusChanged, sdk.RoomEvent.ConnectionQualityChanged,
      ] as const) {
        room.on(event, update)
      }
      room.on(sdk.RoomEvent.ParticipantPermissionsChanged, (_previous, participant) => {
        if (session !== room) return
        if (participant === room.localParticipant && !participant.permissions?.canPublish) {
          const mic = room.localParticipant.getTrackPublication(sdk.Track.Source.Microphone)?.track
          mic?.stop()
          stopMicrophoneTest()
        }
        update()
      })
      room.on(sdk.RoomEvent.TrackSubscribed, (track, _publication, participant) => {
        if (session !== room || !(track instanceof sdk.RemoteAudioTrack) || audioElements.has(track)) return
        const element = track.attach()
        element.hidden = true
        element.muted = outputMuted.value
        const participantId = participant.identity
        track.setVolume(effectiveVolume(participantId))
        document.body.appendChild(element)
        audioElements.set(track, { element, participantId })
        update()
      })
      room.on(sdk.RoomEvent.TrackUnsubscribed, (track) => {
        if (track instanceof sdk.RemoteAudioTrack) detachAudio(track)
      })
      const reconnecting = () => {
        if (session !== room || !activeRoom.value || connection.value === 'reconnecting') return
        connection.value = 'reconnecting'
        stopQuality()
        stopMicrophoneTest()
        reconnectTimer = setTimeout(() => {
          if (session !== room || connection.value !== 'reconnecting') return
          void clearSession()
          error.value = 'Sesli oda yeniden bağlanamadı. Oda koduyla tekrar katılabilirsin.'
          ui.addToast(error.value, 'error')
          void loadRooms(true)
        }, RECONNECT_TIMEOUT_MS)
      }
      room.on(sdk.RoomEvent.Reconnecting, reconnecting)
      room.on(sdk.RoomEvent.SignalReconnecting, reconnecting)
      room.on(sdk.RoomEvent.Reconnected, () => {
        if (session !== room || !activeRoom.value) return
        clearReconnectDeadline()
        connection.value = 'connected'
        startQuality(room)
        update()
      })
      room.on(sdk.RoomEvent.ActiveDeviceChanged, (kind, deviceId) => {
        if (session !== room) return
        if (kind === 'audioinput') microphoneId.value = deviceId || 'default'
        if (kind === 'audiooutput') speakerId.value = deviceId || 'default'
      })
      room.on(sdk.RoomEvent.MediaDevicesChanged, () => { if (session === room) void refreshAudioDevices() })
      room.on(sdk.RoomEvent.MediaDevicesError, () => {
        if (session === room) error.value = 'Mikrofon kullanılamadı. İzni ve ses cihazını kontrol et.'
      })
      room.on(sdk.RoomEvent.Disconnected, (reason) => {
        if (session !== room || !activeRoom.value) return
        const expected = disconnectIntent
        disconnectIntent = null
        clearSession()
        if (expected) { void loadRooms(true); return }
        if (reason === sdk.DisconnectReason.ROOM_DELETED) {
          error.value = ''
          ui.addToast('Sesli oda yönetici tarafından kapatıldı.', 'info')
          void loadRooms(true)
          return
        }
        if (reason === sdk.DisconnectReason.PARTICIPANT_REMOVED) {
          error.value = ''
          ui.addToast('Oda yönetimi tarafından odadan çıkarıldınız.', 'info')
          void loadRooms(true)
          return
        }
        error.value = 'Sesli oda bağlantısı kesildi. Oda koduyla yeniden katılabilirsin.'
        ui.addToast(error.value, 'error')
        void loadRooms(true)
      })
      try {
        const media = room.connect(ticket.url, ticket.token, { maxRetries: 1, websocketTimeout: 12_000, peerConnectionTimeout: 12_000 })
        // Ignore (and disconnect) a late successful connection after cancellation/timeout.
        void media.then(() => {
          if (pending !== attempt || controller.signal.aborted) void room.disconnect(true).catch(() => {})
        }, () => {})
        await Promise.race([media, aborted])
      } catch (failure) {
        if (controller.signal.aborted) throw failure
        throw new Error('Ses bağlantısı kurulamadı. Ağını kontrol edip tekrar dene.')
      }
      if (pending !== attempt) return false
      if (controller.signal.aborted) throw new Error('Bağlantı zaman aşımına uğradı. Tekrar dene.')
      roomDetails.value = { code: ticket.code, title: ticket.title, category: ticket.category ?? 'general', description: ticket.description ?? '', mode: ticket.mode ?? 'speaker' }
      connection.value = 'connected'
      startQuality(room)
      update()
      void loadRooms(true)
      return true
    } catch (failure) {
      if (pending !== attempt) return false
      void clearSession()
      error.value = failure instanceof Error ? failure.message : errors.VOICE_BACKEND_UNAVAILABLE
      void loadRooms(true)
      return false
    } finally {
      clearTimeout(timer)
      if (joinAbort === controller) joinAbort = null
    }
  }

  function cancelConnection() {
    if (connection.value !== 'connecting' && connection.value !== 'reconnecting') return
    void clearSession()
    error.value = ''
    void loadRooms(true)
  }

  async function toggleMic() {
    const room = session
    if (!room || !canUseMic.value || !room.localParticipant.permissions?.canPublish || micPending.value) return
    error.value = ''
    micPending.value = true
    const enable = !room.localParticipant.isMicrophoneEnabled
    try {
      await room.localParticipant.setMicrophoneEnabled(enable)
      if (enable && (session !== room || !room.localParticipant.permissions?.canPublish)) {
        await room.localParticipant.setMicrophoneEnabled(false)
      }
    } catch {
      if (session === room) error.value = 'Mikrofon kullanılamadı. İzni ve ses cihazını kontrol et.'
    } finally {
      if (session === room) {
        micPending.value = false
        sync(room)
      }
    }
  }

  async function enableAudio() {
    const room = session
    if (!room || outputMuted.value) return
    try {
      await room.startAudio()
    } catch {
      if (session === room) error.value = 'Ses başlatılamadı. Tarayıcının ses ayarını kontrol et.'
    }
    if (session !== room) return
    for (const [track, entry] of audioElements) {
      entry.element.muted = outputMuted.value
      track.setVolume(effectiveVolume(entry.participantId))
    }
    sync(room)
  }

  function toggleOutput() {
    outputMuted.value = !outputMuted.value
    for (const [track, entry] of audioElements) {
      entry.element.muted = outputMuted.value
      track.setVolume(effectiveVolume(entry.participantId))
    }
  }

  function effectiveVolume(participantId: string) {
    return (outputMuted.value ? 0 : outputVolume.value / 100) * ((participantVolumes.value[participantId] ?? 100) / 100)
  }

  function setOutputVolume(volume: number) {
    if (!Number.isFinite(volume)) return
    outputVolume.value = clampVolume(volume)
    for (const [track, entry] of audioElements) track.setVolume(effectiveVolume(entry.participantId))
  }

  function setParticipantVolume(participantId: string, volume: number) {
    if (!supportsParticipantVolume.value || !Number.isFinite(volume) || participantId === localIdentity.value || !participants.value.some((participant) => participant.id === participantId)) return
    participantVolumes.value = { ...participantVolumes.value, [participantId]: clampVolume(volume) }
    for (const [track, entry] of audioElements) {
      if (entry.participantId === participantId) track.setVolume(effectiveVolume(participantId))
    }
  }

  async function refreshAudioDevices() {
    const room = session
    if (!room || typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      if (session !== room) return
      const counts = { audioinput: 0, audiooutput: 0 }
      audioDevices.value = devices.flatMap((device) => {
        if ((device.kind !== 'audioinput' && device.kind !== 'audiooutput') || !device.deviceId || device.deviceId === 'default') return []
        counts[device.kind]++
        return [{ deviceId: device.deviceId, kind: device.kind, label: device.label || (device.kind === 'audioinput' ? 'Mikrofon ' : 'Hoparlör ') + counts[device.kind] }]
      })
      microphoneId.value = room.getActiveDevice('audioinput') || 'default'
      speakerId.value = room.getActiveDevice('audiooutput') || 'default'
    } catch {
      if (session === room) deviceError.value = 'Ses cihazları listelenemedi. Tarayıcı izinlerini kontrol et.'
    }
  }

  async function setAudioDevice(kind: AudioDeviceKind, id: string) {
    const room = session
    if (!room || connection.value !== 'connected' || devicePending.value || micPending.value || micTestState.value !== 'idle') return false
    if (id !== 'default' && !audioDevices.value.some((device) => device.kind === kind && device.deviceId === id)) return false
    if (kind === 'audiooutput' && !supportsOutputSelection.value) return false
    devicePending.value = true
    deviceError.value = ''
    try {
      if (!await room.switchActiveDevice(kind, id, id !== 'default')) throw new Error('device not applied')
      if (session !== room) return false
      if (kind === 'audioinput') microphoneId.value = id
      else speakerId.value = id
      return true
    } catch {
      if (session === room) deviceError.value = 'Ses cihazı değiştirilemedi. Bağlantıyı veya tarayıcı izinlerini kontrol et.'
      return false
    } finally {
      if (session === room) devicePending.value = false
    }
  }

  async function startMicrophoneTest() {
    const room = session
    if (!room || connection.value !== 'connected' || micPending.value || devicePending.value || room.localParticipant.isMicrophoneEnabled || micTestState.value !== 'idle') return
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
      deviceError.value = 'Bu tarayıcıda mikrofon testi desteklenmiyor.'
      return
    }
    const generation = ++micTestGeneration
    deviceError.value = ''
    micTestState.value = 'requesting'
    micTestTimer = setTimeout(() => {
      const requesting = micTestState.value === 'requesting'
      stopMicrophoneTest()
      if (requesting) deviceError.value = 'Mikrofon izni zaman aşımına uğradı.'
    }, MIC_TEST_TIMEOUT_MS)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { ...(microphoneId.value !== 'default' ? { deviceId: { exact: microphoneId.value } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      })
      if (session !== room || generation !== micTestGeneration) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      micTestStream = stream
      const context = new AudioContext()
      micTestContext = context
      await context.resume()
      if (session !== room || generation !== micTestGeneration) return
      const source = context.createMediaStreamSource(stream)
      const analyser = context.createAnalyser()
      analyser.fftSize = 1024
      source.connect(analyser) // No destination: never plays, records or publishes test audio.
      const data = new Float32Array(analyser.fftSize)
      micTestState.value = 'testing'
      const tick = () => {
        if (session !== room || generation !== micTestGeneration) return
        analyser.getFloatTimeDomainData(data)
        const rms = Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length)
        micTestLevel.value = Math.min(100, Math.round(rms * 300))
        micTestFrame = requestAnimationFrame(tick)
      }
      tick()
      void refreshAudioDevices()
    } catch {
      if (session === room && generation === micTestGeneration) {
        stopMicrophoneTest()
        deviceError.value = 'Mikrofon testi başlatılamadı. İzni ve cihazı kontrol et.'
      }
    }
  }

  async function control(payload: Record<string, unknown>) {
    if (!activeRoom.value || actionPending.value || connection.value !== 'connected') return false
    const pending = attempt
    error.value = ''
    actionPending.value = true
    try {
      await request({ ...payload, code: activeRoom.value.code })
      return pending === attempt
    } catch (failure) {
      if (pending === attempt) error.value = (failure as Error).message
      return false
    } finally {
      if (pending === attempt) actionPending.value = false
    }
  }

  watch(
    () => [profileStore.profile?.avatar_url, profileStore.profile?.username, (auth.user as { avatarUrl?: string } | null)?.avatarUrl],
    () => {
      if (session) sync(session)
    },
  )

  watch(() => auth.user?.id, () => {
    clearSession()
    roomsGeneration++
    loadRoomsPromise = null
    lastRoomsLoadedAt = 0
    hydratedAvatarsByProfileId.value = {}
    hydratedUsernamesByProfileId.value = {}
    attemptedProfileLookups.clear()
    error.value = ''
    outputMuted.value = false
    outputVolume.value = 100
    ownedRooms.value = []
  }, { flush: 'sync' })

  return {
    activeRoom, connection, participants, me, host, isMinimized, error, busy, micPending, ownedRooms, loadRooms,
    activeSpeaker, speakersAndHost, listeners, handRaiseRequests, activeModerators, selectedParticipant, selectedParticipantId,
    showAllListeners, canManageRoomModerators, canManageRoomSpeakers, canUseMic, myPendingInvitation,
    totalParticipantCount: computed(() => participants.value.length),
    totalListenerCount: computed(() => participants.value.length - speakersAndHost.value.length),
    currentUserId: localIdentity, myRole: computed(() => me.value?.role ?? 'listener'),
    isListener: computed(() => me.value?.role === 'listener'),
    isSpeaker: computed(() => me.value?.role === 'speaker'),
    isModerator: computed(() => me.value?.role === 'moderator'),
    isMicMuted: computed(() => !me.value?.micOpen),
    isMyHandRaised: computed(() => Boolean(me.value?.handRaised)),
    isOutputMuted: outputMuted, outputVolume, setOutputVolume, toggleOutputMute: toggleOutput,
    selectParticipant: (id: string | null) => { selectedParticipantId.value = id === selectedParticipantId.value ? null : id },
    minimizeRoom, closePanel: minimizeRoom,
    expandRoom: () => { isMinimized.value = false },
    actionPending, needsAudioGesture, outputMuted, connect, toggleMic, enableAudio,
    toggleOutput, control, leaveRoom, endRoom, cancelConnection,
    quality, metrics, participantVolumes, setParticipantVolume,
    audioDevices, microphoneId, speakerId, supportsOutputSelection, supportsParticipantVolume, devicePending, deviceError,
    refreshAudioDevices, setAudioDevice, micTestLevel, micTestState, startMicrophoneTest, stopMicrophoneTest,
  }
})

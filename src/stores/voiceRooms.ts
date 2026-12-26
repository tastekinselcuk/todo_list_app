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

async function request<T>(body: Record<string, unknown>): Promise<T> {
  const result = await supabase.functions.invoke('voice-rooms', { body, timeout: 25_000 })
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
  let rosterFetchCode = ''
  let rosterFetchKey = ''
  let rosterInFlight = false
  const audioElements = new Map<RemoteAudioTrack, HTMLMediaElement>()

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
  const canUseMic = computed(() => Boolean(me.value && me.value.role !== 'listener' && connection.value === 'connected'))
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
            if (rpcError || !data || typeof data !== 'object') return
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
          rosterInFlight = false
        }
      })()
    }
  }

  async function loadRooms(force = false) {
    const userId = auth.user?.id
    if (!userId) return
    if (loadRoomsPromise) return loadRoomsPromise
    if (!force && Date.now() - lastRoomsLoadedAt < 5000) return
    loadRoomsPromise = (async () => {
      try {
        const { rooms } = await request<{ rooms: RoomSummary[] }>({ action: 'list' })
        if (auth.user?.id === userId) {
          ownedRooms.value = rooms
          const activeCode = roomDetails.value?.code
          if (activeCode && session) {
            const matched = rooms.find((room) => room.code === activeCode)
            if (matched && harvestRoomSummaryAvatars(matched)) sync(session)
          }
        }
      } catch {
        if (auth.user?.id === userId) ownedRooms.value = []
      } finally {
        lastRoomsLoadedAt = Date.now()
        loadRoomsPromise = null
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
    hydrateRemoteAvatars(room)
  }

  function detachAudio(track: RemoteAudioTrack) {
    const element = audioElements.get(track)
    if (!element) return
    track.detach(element)
    element.remove()
    audioElements.delete(track)
  }

  function clearSession() {
    attempt++
    const room = session
    session = null
    let disconnected: Promise<void> | undefined
    if (room) {
      room.removeAllListeners()
      for (const publication of room.localParticipant.audioTrackPublications.values()) publication.track?.stop()
      for (const track of audioElements.keys()) detachAudio(track)
      disconnected = room.disconnect(true).catch(() => {})
    }
    roomDetails.value = null
    participants.value = []
    localIdentity.value = ''
    isMinimized.value = false
    needsAudioGesture.value = false
    micPending.value = false
    actionPending.value = false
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
    const role = me.value?.role
    if (role === 'host' || role === 'moderator') {
      if (actionPending.value || connection.value !== 'connected') return false
      actionPending.value = true
      disconnectIntent = 'leave'
      try {
        await request({ action: 'leave', code, ...(successorId ? { target: successorId, sid: successorSid } : {}) })
      } catch (failure) {
        disconnectIntent = null
        error.value = failure instanceof Error ? failure.message : errors.VOICE_BACKEND_UNAVAILABLE
        actionPending.value = false
        return false
      }
    }
    ownedRooms.value = ownedRooms.value.filter((room) => room.code !== code)
    await clearSession()
    disconnectIntent = null
    if (code) void loadRooms(true)
    return true
  }

  async function endRoom() {
    const code = roomDetails.value?.code
    if (!code || me.value?.role !== 'host' || actionPending.value || connection.value !== 'connected') return false
    actionPending.value = true
    disconnectIntent = 'end'
    try {
      await request({ action: 'end', code })
    } catch (failure) {
      disconnectIntent = null
      error.value = failure instanceof Error ? failure.message : errors.VOICE_BACKEND_UNAVAILABLE
      actionPending.value = false
      return false
    }
    ownedRooms.value = ownedRooms.value.filter((room) => room.code !== code)
    await clearSession()
    disconnectIntent = null
    void loadRooms(true)
    return true
  }

  function minimizeRoom() {
    isMinimized.value = true
    selectedParticipantId.value = null
  }

  async function connect(body: ({ action: 'create' } & Partial<RoomDetails> & { title: string }) | { action: 'join'; code: string }) {
    if (busy.value) return false
    if (activeRoom.value) {
      if (body.action === 'join' && activeRoom.value.code === body.code.trim().toLowerCase()) {
        isMinimized.value = false
        return true
      }
      await clearSession()
    }
    error.value = ''
    connection.value = 'connecting'
    const pending = ++attempt
    try {
      const [ticket, sdk] = await Promise.all([request<RoomTicket>(body), import('livekit-client')])
      if (pending !== attempt) return false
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
        sdk.RoomEvent.AudioPlaybackStatusChanged,
      ] as const) {
        room.on(event, update)
      }
      room.on(sdk.RoomEvent.ParticipantPermissionsChanged, (_previous, participant) => {
        if (session !== room) return
        if (participant === room.localParticipant && !participant.permissions?.canPublish) {
          const mic = room.localParticipant.getTrackPublication(sdk.Track.Source.Microphone)?.track
          mic?.stop()
        }
        update()
      })
      room.on(sdk.RoomEvent.TrackSubscribed, (track) => {
        if (session !== room || !(track instanceof sdk.RemoteAudioTrack) || audioElements.has(track)) return
        const element = track.attach()
        element.hidden = true
        element.muted = outputMuted.value
        track.setVolume(outputVolume.value / 100)
        document.body.appendChild(element)
        audioElements.set(track, element)
        update()
      })
      room.on(sdk.RoomEvent.TrackUnsubscribed, (track) => {
        if (track instanceof sdk.RemoteAudioTrack) detachAudio(track)
      })
      room.on(sdk.RoomEvent.Reconnecting, () => {
        if (session === room && activeRoom.value) connection.value = 'reconnecting'
      })
      room.on(sdk.RoomEvent.Reconnected, () => {
        if (session !== room || !activeRoom.value) return
        connection.value = 'connected'
        update()
      })
      room.on(sdk.RoomEvent.MediaDevicesError, () => {
        if (session === room) error.value = 'Mikrofon kullanılamadı. İzni ve ses cihazını kontrol et.'
      })
      room.on(sdk.RoomEvent.Disconnected, (reason) => {
        if (session !== room || !activeRoom.value) return
        const expected = disconnectIntent
        disconnectIntent = null
        clearSession()
        if (expected) return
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
      })
      try {
        await room.connect(ticket.url, ticket.token, { maxRetries: 1, peerConnectionTimeout: 12_000 })
      } catch {
        throw new Error('Ses bağlantısı kurulamadı. Ağını kontrol edip tekrar dene.')
      }
      if (pending !== attempt) {
        await room.disconnect(true)
        return false
      }
      roomDetails.value = { code: ticket.code, title: ticket.title, category: ticket.category ?? 'general', description: ticket.description ?? '', mode: ticket.mode ?? 'speaker' }
      connection.value = 'connected'
      update()
      void loadRooms(true)
      return true
    } catch (failure) {
      if (pending !== attempt) return false
      clearSession()
      error.value = failure instanceof Error ? failure.message : errors.VOICE_BACKEND_UNAVAILABLE
      return false
    }
  }

  async function toggleMic() {
    const room = session
    if (!room || connection.value !== 'connected' || !room.localParticipant.permissions?.canPublish || micPending.value) return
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
    if (!room) return
    try {
      await room.startAudio()
    } catch {
      if (session === room) error.value = 'Ses başlatılamadı. Tarayıcının ses ayarını kontrol et.'
    }
    sync(room)
  }

  function toggleOutput() {
    outputMuted.value = !outputMuted.value
    for (const element of audioElements.values()) element.muted = outputMuted.value
  }

  function setOutputVolume(volume: number) {
    if (!Number.isFinite(volume)) return
    outputVolume.value = Math.max(0, Math.min(100, volume))
    for (const track of audioElements.keys()) track.setVolume(outputVolume.value / 100)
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
    toggleOutput, control, leaveRoom, endRoom,
  }
})

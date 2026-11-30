import { AccessToken, RoomServiceClient, TrackSource } from 'npm:livekit-server-sdk@2.20.1'

const roomPrefix = 'pomodolist-voice-'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export const actions = ['list', 'create', 'join', 'hand', 'approve', 'accept', 'decline', 'reject', 'demote', 'step-down', 'mute', 'assign-moderator', 'revoke-moderator'] as const
type Action = typeof actions[number]
const categories = ['general', 'exam', 'coding', 'language', 'academic', 'business', 'design'] as const
type RoomDetails = {
  host: string
  title: string
  category: typeof categories[number]
  description: string
  mode: 'speaker' | 'listen'
}

function readDetails(metadata: string): RoomDetails | null {
  try {
    const details = JSON.parse(metadata) as Partial<RoomDetails> | null
    if (!details?.host || !details.title) return null
    return { host: details.host, title: details.title, category: details.category ?? 'general', description: details.description ?? '', mode: details.mode ?? 'speaker' }
  } catch {
    return null
  }
}

export class VoiceRoomError extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(code)
  }
}

function mediaPermission(canPublish: boolean) {
  return {
    canSubscribe: true,
    canPublish,
    canPublishData: false,
    canPublishSources: [TrackSource.MICROPHONE],
    canUpdateOwnMetadata: false,
  }
}

async function identityFor(code: string, userId: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${code}:${userId}`))
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function voiceRoomService(url: string, apiKey: string, apiSecret: string) {
  const apiUrl = new URL(url)
  apiUrl.protocol = apiUrl.protocol === 'wss:' ? 'https:' : 'http:'
  const media = new RoomServiceClient(apiUrl.href, apiKey, apiSecret, { requestTimeout: 8 })

  async function ticket(code: string, details: RoomDetails, identity: string, displayName: string, isHost: boolean) {
    const token = new AccessToken(apiKey, apiSecret, {
      identity,
      name: displayName,
      ttl: '60s',
      attributes: isHost ? { voiceHost: '1' } : {},
    })
    token.addGrant({ roomJoin: true, room: roomPrefix + code, ...mediaPermission(isHost) })
    const { host: _host, ...presentation } = details
    return { url, token: await token.toJwt(), code, ...presentation }
  }

  return async function execute(action: Action, body: Record<string, unknown>, user: { id: string; name: string }) {
    if (action === 'list') {
      const rooms = await media.listRooms()
      const owned = []
      for (const room of rooms) {
        if (!room.name.startsWith(roomPrefix) || !room.numParticipants) continue
        const code = room.name.slice(roomPrefix.length)
        const details = readDetails(room.metadata)
        if (!details || !uuid.test(code) || details.host !== await identityFor(code, user.id)) continue
        owned.push({ room, details, code })
      }
      return { rooms: await Promise.all(owned.map(async ({ room, details, code }) => {
        const participants = await media.listParticipants(room.name)
        const host = participants.find((participant) => participant.identity === details.host)
        const speakers = participants.filter((participant) => participant.permission?.canPublish)
        return {
          code, title: details.title, category: details.category, description: details.description, mode: details.mode,
          hostName: host?.name || user.name, hostOnline: Boolean(host), participantCount: participants.length,
          speakerCount: speakers.length, speakerNames: speakers.filter((participant) => participant.identity !== details.host).slice(0, 2).map((participant) => participant.name),
        }
      })) }
    }

    if (action === 'create') {
      const title = typeof body.title === 'string' ? body.title.trim() : ''
      if (!title || title.length > 80) throw new VoiceRoomError('INVALID_TITLE', 400)
      const code = crypto.randomUUID()
      const host = await identityFor(code, user.id)
      const details: RoomDetails = {
        host, title,
        category: categories.find((category) => category === body.category) ?? 'general',
        description: typeof body.description === 'string' ? body.description.trim().slice(0, 200) : '',
        mode: body.mode === 'listen' ? 'listen' : 'speaker',
      }
      await media.createRoom({
        name: roomPrefix + code,
        emptyTimeout: 90,
        departureTimeout: 20,
        maxParticipants: 4,
        metadata: JSON.stringify(details),
      })
      return ticket(code, details, host, user.name, true)
    }

    const code = typeof body.code === 'string' ? body.code.trim().toLowerCase() : ''
    if (!uuid.test(code)) throw new VoiceRoomError('INVALID_CODE', 400)
    const roomName = roomPrefix + code
    const room = (await media.listRooms([roomName]))[0]
    const details = room && readDetails(room.metadata)
    if (!details) throw new VoiceRoomError('ROOM_GONE', 404)
    const { host, mode } = details
    const identity = await identityFor(code, user.id)
    const isHost = host === identity

    if (action === 'join') {
      const participants = await media.listParticipants(roomName)
      if (!isHost && !participants.some((participant) => participant.identity === host)) {
        throw new VoiceRoomError('HOST_OFFLINE', 409)
      }
      if (participants.some((participant) => participant.identity === identity)) {
        throw new VoiceRoomError('ALREADY_JOINED', 409)
      }
      if (participants.length >= room.maxParticipants) throw new VoiceRoomError('ROOM_FULL', 409)
      return ticket(code, details, identity, user.name, isHost)
    }

    const actor = await media.getParticipant(roomName, identity)
    if (action === 'hand') {
      if (typeof body.raised !== 'boolean') throw new VoiceRoomError('INVALID_REQUEST', 400)
      if (actor.permission?.canPublish || mode === 'listen') throw new VoiceRoomError('NOT_A_LISTENER', 409)
      await media.updateParticipant(roomName, identity, { attributes: body.raised ? { voiceHand: '1' } : { voiceHand: '', voiceInvite: '' } })
      return { ok: true }
    }

    if (action === 'accept' || action === 'decline') {
      if (!actor.attributes.voiceInvite || mode === 'listen' || actor.permission?.canPublish) throw new VoiceRoomError('NO_INVITE', 409)
      await media.updateParticipant(roomName, identity, {
        ...(action === 'accept' ? { permission: mediaPermission(true) } : {}),
        attributes: { voiceInvite: '', voiceHand: '' },
      })
      return { ok: true }
    }
    if (action === 'step-down') {
      if (isHost) throw new VoiceRoomError('FORBIDDEN', 403)
      await media.updateParticipant(roomName, identity, {
        permission: mediaPermission(false), attributes: { voiceModerator: '', voiceInvite: '', voiceHand: '' },
      })
      return { ok: true }
    }

    const isModerator = actor.attributes.voiceModerator === '1' && actor.permission?.canPublish
    if ((!isHost && !isModerator) || typeof body.target !== 'string' || body.target === host || body.target === identity || !/^[a-f0-9]{64}$/.test(body.target)) {
      throw new VoiceRoomError('FORBIDDEN', 403)
    }
    const participant = await media.getParticipant(roomName, body.target)
    if (participant.sid !== body.sid) throw new VoiceRoomError('PARTICIPANT_CHANGED', 409)
    if (!isHost && (participant.attributes.voiceModerator === '1' || action === 'assign-moderator' || action === 'revoke-moderator')) {
      throw new VoiceRoomError('FORBIDDEN', 403)
    }
    switch (action) {
      case 'approve':
        if (mode === 'listen' || participant.permission?.canPublish) throw new VoiceRoomError('NOT_A_LISTENER', 409)
        await media.updateParticipant(roomName, participant.identity, { attributes: { voiceInvite: identity, voiceHand: '' } })
        break
      case 'reject':
        await media.updateParticipant(roomName, participant.identity, { attributes: { voiceInvite: '', voiceHand: '' } })
        break
      case 'mute': {
        const microphone = participant.tracks.find((track) => track.source === TrackSource.MICROPHONE && !track.muted)
        if (microphone) await media.mutePublishedTrack(roomName, participant.identity, microphone.sid, true)
        break
      }
      case 'assign-moderator':
      case 'revoke-moderator':
        if (!participant.permission?.canPublish) throw new VoiceRoomError('SPEAKER_REQUIRED', 409)
        await media.updateParticipant(roomName, participant.identity, { attributes: { voiceModerator: action === 'assign-moderator' ? '1' : '' } })
        break
      case 'demote':
        await media.updateParticipant(roomName, participant.identity, {
          permission: mediaPermission(false), attributes: { voiceModerator: '', voiceInvite: '', voiceHand: '' },
        })
        break
    }
    return { ok: true }
  }
}

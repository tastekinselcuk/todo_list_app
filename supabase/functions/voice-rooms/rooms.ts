import { AccessToken, RoomServiceClient, TrackSource } from 'npm:livekit-server-sdk@2.20.1'

const roomPrefix = 'pomodolist-voice-'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const anyUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const actions = ['list', 'create', 'join', 'roster', 'leave', 'end', 'hand', 'approve', 'accept', 'decline', 'reject', 'demote', 'step-down', 'mute', 'kick', 'assign-moderator', 'revoke-moderator'] as const
type Action = typeof actions[number]
const categories = ['general', 'exam', 'coding', 'language', 'academic', 'business', 'design'] as const
type RoomModerator = {
  identity: string
  profileId?: string
  username?: string
  name: string
  avatarUrl?: string
  assignedAt: number
}
type RoomDetails = {
  host: string
  hostProfileId?: string
  hostUsername?: string
  hostName?: string
  hostAvatarUrl?: string
  moderators: RoomModerator[]
  title: string
  category: typeof categories[number]
  description: string
  mode: 'speaker' | 'listen'
}

function safeLivekitAvatar(url?: string): string {
  const trimmed = typeof url === 'string' ? url.trim() : ''
  return trimmed && trimmed.length <= 4096 ? trimmed : ''
}

export function readDetails(metadata: string): RoomDetails | null {
  try {
    const details = JSON.parse(metadata) as Partial<RoomDetails> | null
    if (!details?.host || !details.title) return null
    const moderators = Array.isArray(details.moderators)
      ? details.moderators.flatMap((candidate) => {
          if (!candidate || typeof candidate !== 'object') return []
          const value = candidate as Partial<RoomModerator>
          if (typeof value.identity !== 'string' || !/^[a-f0-9]{64}$/.test(value.identity)) return []
          return [{
            identity: value.identity,
            profileId: typeof value.profileId === 'string' && anyUuid.test(value.profileId) ? value.profileId : undefined,
            username: typeof value.username === 'string' && value.username.trim() ? value.username.trim().slice(0, 40) : undefined,
            name: typeof value.name === 'string' && value.name.trim() ? value.name.trim().slice(0, 60) : 'Moderatör',
            avatarUrl: safeLivekitAvatar(value.avatarUrl) || undefined,
            assignedAt: typeof value.assignedAt === 'number' && Number.isFinite(value.assignedAt) ? value.assignedAt : 0,
          }]
        }).sort((left, right) => left.assignedAt - right.assignedAt)
      : []
    return {
      host: details.host,
      hostProfileId: typeof details.hostProfileId === 'string' && anyUuid.test(details.hostProfileId) ? details.hostProfileId : undefined,
      hostUsername: typeof details.hostUsername === 'string' && details.hostUsername.trim() ? details.hostUsername.trim().slice(0, 40) : undefined,
      hostName: typeof details.hostName === 'string' && details.hostName.trim() ? details.hostName.trim() : undefined,
      hostAvatarUrl: safeLivekitAvatar(details.hostAvatarUrl) || undefined,
      moderators,
      title: details.title,
      category: details.category ?? 'general',
      description: details.description ?? '',
      mode: details.mode ?? 'speaker',
    }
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

  async function ticket(
    code: string,
    details: RoomDetails,
    identity: string,
    displayName: string,
    isHost: boolean,
    avatarUrl?: string,
    userId?: string,
    username?: string,
  ) {
    const moderator = details.moderators.find((candidate) => candidate.identity === identity)
    const isModerator = !isHost && Boolean(moderator)
    const attributes: Record<string, string> = {}
    if (isHost) attributes.voiceHost = '1'
    if (isModerator) {
      attributes.voiceModerator = '1'
      attributes.voiceModeratorOrder = String(moderator?.assignedAt ?? 0)
    }
    if (userId && anyUuid.test(userId)) attributes.voiceProfileId = userId
    if (username && username.trim()) attributes.voiceUsername = username.trim().slice(0, 40)
    const safeAvatar = safeLivekitAvatar(avatarUrl)
    if (safeAvatar) attributes.voiceAvatar = safeAvatar
    const token = new AccessToken(apiKey, apiSecret, {
      identity,
      name: displayName,
      ttl: '60s',
      attributes,
    })
    token.addGrant({ roomJoin: true, room: roomPrefix + code, ...mediaPermission(isHost || isModerator) })
    const { host: _host, moderators: _moderators, ...presentation } = details
    return { url, token: await token.toJwt(), code, ...presentation }
  }

  return async function execute(action: Action, body: Record<string, unknown>, user: { id: string; name: string; username?: string; avatarUrl?: string }) {
    if (action === 'list') {
      const rooms = await media.listRooms()
      const active = []
      for (const room of rooms) {
        if (!room.name.startsWith(roomPrefix) || !room.numParticipants) continue
        const code = room.name.slice(roomPrefix.length)
        const details = readDetails(room.metadata)
        if (!details || !uuid.test(code)) continue
        active.push({ room, details, code })
      }
      const summaries = await Promise.all(active.map(async ({ room, details, code }) => {
        const participants = await media.listParticipants(room.name)
        const host = participants.find((participant) => participant.identity === details.host)
        const speakers = participants.filter((participant) => participant.permission?.canPublish)
        const otherSpeakers = speakers.filter((participant) => participant.identity !== details.host)
        const listeners = participants.filter((participant) => !participant.permission?.canPublish)
        const orderedPreview = [
          ...(host ? [host] : []),
          ...otherSpeakers,
          ...listeners,
        ].slice(0, 4)
        const previewParticipants = orderedPreview.map((participant) => ({
          name: participant.name || 'Katılımcı',
          avatarUrl: participant.attributes?.voiceAvatar || '',
          role: participant.identity === details.host
            ? 'host' as const
            : participant.permission?.canPublish
              ? (participant.attributes?.voiceModerator === '1' ? 'moderator' as const : 'speaker' as const)
              : 'listener' as const,
          profileId: participant.attributes?.voiceProfileId || '',
        }))
        return {
          code,
          title: details.title,
          category: details.category,
          description: details.description,
          mode: details.mode,
          hostProfileId: host?.attributes?.voiceProfileId || details.hostProfileId || '',
          hostUsername: host?.attributes?.voiceUsername || details.hostUsername || '',
          hostName: host?.name || details.hostName || speakers[0]?.name || 'Ev Sahibi',
          hostAvatarUrl: host?.attributes?.voiceAvatar || details.hostAvatarUrl || speakers[0]?.attributes?.voiceAvatar || '',
          hostOnline: Boolean(host),
          participantCount: participants.length,
          speakerCount: speakers.length,
          speakerNames: otherSpeakers.slice(0, 2).map((participant) => participant.name),
          speakerAvatars: otherSpeakers.slice(0, 2).map((participant) => participant.attributes?.voiceAvatar || ''),
          previewParticipants,
        }
      }))
      return { rooms: summaries.filter((item) => item.participantCount > 0) }
    }

    if (action === 'create') {
      const title = typeof body.title === 'string' ? body.title.trim() : ''
      if (!title || title.length > 80) throw new VoiceRoomError('INVALID_TITLE', 400)
      const code = crypto.randomUUID()
      const host = await identityFor(code, user.id)
      const details: RoomDetails = {
        host,
        hostProfileId: user.id,
        hostUsername: user.username?.trim() || '',
        hostName: user.name,
        hostAvatarUrl: safeLivekitAvatar(user.avatarUrl),
        moderators: [],
        title,
        category: categories.find((category) => category === body.category) ?? 'general',
        description: typeof body.description === 'string' ? body.description.trim().slice(0, 200) : '',
        mode: body.mode === 'listen' ? 'listen' : 'speaker',
      }
      await media.createRoom({
        name: roomPrefix + code,
        emptyTimeout: 90,
        departureTimeout: 20,
        maxParticipants: 50,
        metadata: JSON.stringify(details),
      })
      return ticket(code, details, host, user.name, true, user.avatarUrl, user.id, user.username)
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
    const isStoredModerator = details.moderators.some((candidate) => candidate.identity === identity)

    if (action === 'join') {
      const participants = await media.listParticipants(roomName)
      const managerOnline = participants.some((participant) => participant.identity === host || details.moderators.some((moderator) => moderator.identity === participant.identity))
      if (!isHost && !isStoredModerator && !managerOnline) {
        throw new VoiceRoomError('HOST_OFFLINE', 409)
      }
      if (participants.some((participant) => participant.identity === identity)) {
        throw new VoiceRoomError('ALREADY_JOINED', 409)
      }
      if (participants.length >= room.maxParticipants) throw new VoiceRoomError('ROOM_FULL', 409)
      return ticket(code, details, identity, user.name, isHost, user.avatarUrl, user.id, user.username)
    }

    const actor = await media.getParticipant(roomName, identity)
    if (action === 'roster') {
      const participants = await media.listParticipants(roomName)
      return {
        participants: participants.map((participant) => ({
          identity: participant.identity,
          profileId: participant.attributes?.voiceProfileId || '',
          username: participant.attributes?.voiceUsername || '',
          name: participant.name || 'Katılımcı',
          avatarUrl: participant.attributes?.voiceAvatar || '',
        })),
      }
    }
    if (action === 'end') {
      if (!isHost) throw new VoiceRoomError('FORBIDDEN', 403)
      await media.deleteRoom(roomName)
      return { ok: true, outcome: 'ended' }
    }
    if (action === 'leave') {
      if (!isHost) {
        if (isStoredModerator) {
          await media.updateRoomMetadata(roomName, JSON.stringify({
            ...details,
            moderators: details.moderators.filter((candidate) => candidate.identity !== identity),
          }))
        }
        await media.removeParticipant(roomName, identity)
        return { ok: true, outcome: 'left' }
      }

      const participants = (await media.listParticipants(roomName)).filter((participant) => participant.identity !== identity)
      if (!participants.length) {
        await media.deleteRoom(roomName)
        return { ok: true, outcome: 'ended' }
      }
      const activeModerators = details.moderators.flatMap((moderator) => {
        const participant = participants.find((candidate) => candidate.identity === moderator.identity)
        return participant ? [{ moderator, participant }] : []
      })
      if (!activeModerators.length) throw new VoiceRoomError('SUCCESSOR_REQUIRED', 409)

      const requested = typeof body.target === 'string' ? body.target : activeModerators[0].moderator.identity
      const successor = activeModerators.find((candidate) => candidate.moderator.identity === requested)
      if (!successor || (typeof body.sid === 'string' && body.sid !== successor.participant.sid)) {
        throw new VoiceRoomError('SUCCESSOR_CHANGED', 409)
      }
      const nextDetails: RoomDetails = {
        ...details,
        host: successor.participant.identity,
        hostProfileId: successor.participant.attributes.voiceProfileId || successor.moderator.profileId || '',
        hostUsername: successor.participant.attributes.voiceUsername || successor.moderator.username || '',
        hostName: successor.participant.name || successor.moderator.name,
        hostAvatarUrl: safeLivekitAvatar(successor.participant.attributes.voiceAvatar || successor.moderator.avatarUrl),
        moderators: details.moderators.filter((candidate) => candidate.identity !== successor.participant.identity),
      }
      await media.updateRoomMetadata(roomName, JSON.stringify(nextDetails))
      await media.updateParticipant(roomName, successor.participant.identity, {
        permission: mediaPermission(true),
        attributes: { voiceHost: '1', voiceModerator: '', voiceModeratorOrder: '' },
      })
      await media.removeParticipant(roomName, identity)
      return { ok: true, outcome: 'transferred', successor: successor.participant.identity }
    }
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
      if (isStoredModerator) {
        await media.updateRoomMetadata(roomName, JSON.stringify({
          ...details,
          moderators: details.moderators.filter((candidate) => candidate.identity !== identity),
        }))
      }
      await media.updateParticipant(roomName, identity, {
        permission: mediaPermission(false), attributes: { voiceModerator: '', voiceModeratorOrder: '', voiceInvite: '', voiceHand: '' },
      })
      return { ok: true }
    }

    const isModerator = isStoredModerator && actor.attributes.voiceModerator === '1' && actor.permission?.canPublish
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
        if (!participant.permission?.canPublish) throw new VoiceRoomError('SPEAKER_REQUIRED', 409)
        if (!details.moderators.some((candidate) => candidate.identity === participant.identity)) {
          const assignedAt = Date.now()
          await media.updateRoomMetadata(roomName, JSON.stringify({
            ...details,
            moderators: [...details.moderators, {
              identity: participant.identity,
              profileId: participant.attributes.voiceProfileId || '',
              username: participant.attributes.voiceUsername || '',
              name: participant.name || 'Moderatör',
              avatarUrl: safeLivekitAvatar(participant.attributes.voiceAvatar),
              assignedAt,
            }],
          }))
          await media.updateParticipant(roomName, participant.identity, {
            attributes: { voiceModerator: '1', voiceModeratorOrder: String(assignedAt) },
          })
        }
        break
      case 'revoke-moderator':
        await media.updateRoomMetadata(roomName, JSON.stringify({
          ...details,
          moderators: details.moderators.filter((candidate) => candidate.identity !== participant.identity),
        }))
        await media.updateParticipant(roomName, participant.identity, { attributes: { voiceModerator: '', voiceModeratorOrder: '' } })
        break
      case 'demote':
        if (details.moderators.some((candidate) => candidate.identity === participant.identity)) {
          await media.updateRoomMetadata(roomName, JSON.stringify({
            ...details,
            moderators: details.moderators.filter((candidate) => candidate.identity !== participant.identity),
          }))
        }
        await media.updateParticipant(roomName, participant.identity, {
          permission: mediaPermission(false), attributes: { voiceModerator: '', voiceModeratorOrder: '', voiceInvite: '', voiceHand: '' },
        })
        break
      case 'kick':
        if (details.moderators.some((candidate) => candidate.identity === participant.identity)) {
          await media.updateRoomMetadata(roomName, JSON.stringify({
            ...details,
            moderators: details.moderators.filter((candidate) => candidate.identity !== participant.identity),
          }))
        }
        await media.removeParticipant(roomName, participant.identity)
        break
    }
    return { ok: true }
  }
}

export function voiceRoomWebhookService(url: string, apiKey: string, apiSecret: string) {
  const apiUrl = new URL(url)
  apiUrl.protocol = apiUrl.protocol === 'wss:' ? 'https:' : 'http:'
  const media = new RoomServiceClient(apiUrl.href, apiKey, apiSecret, { requestTimeout: 8 })

  return async function handleParticipantLeft(roomName: string, departedIdentity: string) {
    if (!roomName.startsWith(roomPrefix) || !/^[a-f0-9]{64}$/.test(departedIdentity)) return
    const room = (await media.listRooms([roomName]))[0]
    const details = room && readDetails(room.metadata)
    if (!details) return

    if (details.host !== departedIdentity) {
      if (!details.moderators.some((candidate) => candidate.identity === departedIdentity)) return
      await media.updateRoomMetadata(roomName, JSON.stringify({
        ...details,
        moderators: details.moderators.filter((candidate) => candidate.identity !== departedIdentity),
      }))
      await media.removeParticipant(roomName, departedIdentity)
      return
    }

    const participants = await media.listParticipants(roomName)
    const successor = details.moderators.flatMap((moderator) => {
      const participant = participants.find((candidate) => candidate.identity === moderator.identity)
      return participant ? [{ moderator, participant }] : []
    })[0]
    if (!successor) {
      await media.deleteRoom(roomName)
      return
    }

    const nextDetails: RoomDetails = {
      ...details,
      host: successor.participant.identity,
      hostProfileId: successor.participant.attributes.voiceProfileId || successor.moderator.profileId || '',
      hostUsername: successor.participant.attributes.voiceUsername || successor.moderator.username || '',
      hostName: successor.participant.name || successor.moderator.name,
      hostAvatarUrl: safeLivekitAvatar(successor.participant.attributes.voiceAvatar || successor.moderator.avatarUrl),
      moderators: details.moderators.filter((candidate) => candidate.identity !== successor.participant.identity),
    }
    await media.updateRoomMetadata(roomName, JSON.stringify(nextDetails))
    await media.updateParticipant(roomName, successor.participant.identity, {
      permission: mediaPermission(true),
      attributes: { voiceHost: '1', voiceModerator: '', voiceModeratorOrder: '' },
    })
    await media.removeParticipant(roomName, departedIdentity)
  }
}

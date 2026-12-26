import { createClient } from 'npm:@supabase/supabase-js@2'
import { verifiedUserHasRequiredAssurance } from '../_shared/authAssurance.ts'
import { actions, VoiceRoomError, voiceRoomService } from './rooms.ts'

const origins = new Set((Deno.env.get('VOICE_ROOM_ALLOWED_ORIGINS') || 'https://pomodolist.netlify.app,http://localhost:5173').split(',').map((item) => item.trim()))

Deno.serve(async (request) => {
  const origin = request.headers.get('origin')
  if (origin && !origins.has(origin)) return new Response(null, { status: 403 })
  const headers = {
    ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  }
  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers })
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405)
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!token) return json({ error: 'SIGN_IN_REQUIRED' }, 401)

  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const auth = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } })
    const { data: { user }, error } = await auth.auth.getUser(token)
    if (error || !user?.email_confirmed_at || !verifiedUserHasRequiredAssurance(token, user)) {
      return json({ error: 'SIGN_IN_REQUIRED' }, 401)
    }
    const livekitUrl = Deno.env.get('LIVEKIT_URL')
    const key = Deno.env.get('LIVEKIT_API_KEY')
    const secret = Deno.env.get('LIVEKIT_API_SECRET')
    if (!livekitUrl || !/^wss:\/\/[a-z0-9-]+\.livekit\.cloud$/i.test(livekitUrl) || !key || !secret) {
      return json({ error: 'MEDIA_NOT_CONFIGURED' }, 503)
    }

    const raw = await request.text()
    if (raw.length > 2048) return json({ error: 'INVALID_REQUEST' }, 400)
    let body: Record<string, unknown>
    try {
      body = JSON.parse(raw)
    } catch {
      return json({ error: 'INVALID_REQUEST' }, 400)
    }
    const action = actions.find((candidate) => candidate === body?.action)
    if (!action) return json({ error: 'INVALID_REQUEST' }, 400)

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    const budget = await admin.rpc('consume_voice_room_budget', { uid: user.id, creating: action === 'create' })
    if (budget.error) return json({ error: 'VOICE_BACKEND_UNAVAILABLE' }, 503)
    if (budget.data !== true) return json({ error: 'RATE_LIMITED' }, 429)

    const profileRow = await admin
      .from('profiles')
      .select('display_name, avatar_url, username')
      .eq('id', user.id)
      .maybeSingle()
    const metadataName = user.user_metadata?.display_name ?? user.user_metadata?.full_name
    const rawName = (typeof profileRow.data?.display_name === 'string' && profileRow.data.display_name.trim())
      ? profileRow.data.display_name
      : (typeof metadataName === 'string' ? metadataName : '')
    const name = rawName.trim().slice(0, 60)
    const username = typeof profileRow.data?.username === 'string' ? profileRow.data.username.trim().slice(0, 40) : ''
    const metadataAvatar = user.user_metadata?.avatar_url
    const rawAvatar = (typeof profileRow.data?.avatar_url === 'string' && profileRow.data.avatar_url.trim())
      ? profileRow.data.avatar_url.trim()
      : (typeof metadataAvatar === 'string' ? metadataAvatar.trim() : '')
    const avatarUrl = rawAvatar.length <= 65536 ? rawAvatar : ''
    const execute = voiceRoomService(livekitUrl, key, secret)
    const result = await execute(action, body, { id: user.id, name: name || 'Katılımcı', username, avatarUrl })

    if (action === 'list' && result && typeof result === 'object' && Array.isArray((result as { rooms?: unknown[] }).rooms)) {
      const roomsList = (result as {
        rooms: Array<{
          hostProfileId?: string
          hostAvatarUrl?: string
          previewParticipants?: Array<{ profileId?: string; avatarUrl?: string }>
        }>
      }).rooms
      const profileIds = new Set<string>()
      for (const room of roomsList) {
        if (room.hostProfileId) profileIds.add(room.hostProfileId)
        if (Array.isArray(room.previewParticipants)) {
          for (const participant of room.previewParticipants) {
            if (participant.profileId) profileIds.add(participant.profileId)
          }
        }
      }
      if (profileIds.size > 0) {
        const { data: profilesData } = await admin
          .from('profiles')
          .select('id, avatar_url')
          .in('id', [...profileIds])
        if (Array.isArray(profilesData)) {
          const avatarById = new Map<string, string>()
          for (const row of profilesData) {
            const av = typeof row?.avatar_url === 'string' ? row.avatar_url.trim() : ''
            if (row?.id && av && av.length <= 65536) avatarById.set(String(row.id), av)
          }
          for (const room of roomsList) {
            const dbHostAvatar = room.hostProfileId ? avatarById.get(room.hostProfileId) : undefined
            if (dbHostAvatar) room.hostAvatarUrl = dbHostAvatar
            if (Array.isArray(room.previewParticipants)) {
              for (const participant of room.previewParticipants) {
                const dbAvatar = participant.profileId ? avatarById.get(participant.profileId) : undefined
                if (dbAvatar) participant.avatarUrl = dbAvatar
              }
            }
          }
        }
      }
    }

    if (action === 'roster' && result && typeof result === 'object' && Array.isArray((result as { participants?: unknown[] }).participants)) {
      const participantsList = (result as {
        participants: Array<{ profileId?: string; username?: string; avatarUrl?: string }>
      }).participants
      const profileIds = new Set<string>()
      for (const participant of participantsList) {
        if (participant.profileId) profileIds.add(participant.profileId)
      }
      if (profileIds.size > 0) {
        const { data: profilesData } = await admin
          .from('profiles')
          .select('id, avatar_url, username')
          .in('id', [...profileIds])
        if (Array.isArray(profilesData)) {
          const profileById = new Map<string, { avatarUrl: string; username: string }>()
          for (const row of profilesData) {
            if (!row?.id) continue
            const av = typeof row.avatar_url === 'string' ? row.avatar_url.trim() : ''
            const uname = typeof row.username === 'string' ? row.username.trim() : ''
            profileById.set(String(row.id), {
              avatarUrl: av && av.length <= 65536 ? av : '',
              username: uname,
            })
          }
          for (const participant of participantsList) {
            const dbProfile = participant.profileId ? profileById.get(participant.profileId) : undefined
            if (dbProfile?.avatarUrl) participant.avatarUrl = dbProfile.avatarUrl
            if (dbProfile?.username && !participant.username) participant.username = dbProfile.username
          }
        }
      }
    }

    return json(result)
  } catch (error) {
    if (error instanceof VoiceRoomError) return json({ error: error.code }, error.status)
    return json({ error: 'VOICE_BACKEND_UNAVAILABLE' }, 503)
  }
})

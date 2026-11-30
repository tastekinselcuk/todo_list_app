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
      .select('display_name, avatar_url')
      .eq('id', user.id)
      .maybeSingle()
    const metadataName = user.user_metadata?.display_name ?? user.user_metadata?.full_name
    const rawName = (typeof profileRow.data?.display_name === 'string' && profileRow.data.display_name.trim())
      ? profileRow.data.display_name
      : (typeof metadataName === 'string' ? metadataName : '')
    const name = rawName.trim().slice(0, 60)
    const metadataAvatar = user.user_metadata?.avatar_url
    const rawAvatar = (typeof profileRow.data?.avatar_url === 'string' && profileRow.data.avatar_url.trim())
      ? profileRow.data.avatar_url.trim()
      : (typeof metadataAvatar === 'string' ? metadataAvatar.trim() : '')
    const avatarUrl = rawAvatar.length <= 65536 ? rawAvatar : ''
    const execute = voiceRoomService(livekitUrl, key, secret)
    return json(await execute(action, body, { id: user.id, name: name || 'Katılımcı', avatarUrl }))
  } catch (error) {
    if (error instanceof VoiceRoomError) return json({ error: error.code }, error.status)
    return json({ error: 'VOICE_BACKEND_UNAVAILABLE' }, 503)
  }
})

import { WebhookReceiver } from 'npm:livekit-server-sdk@2.20.1'
import { voiceRoomWebhookService } from '../voice-rooms/rooms.ts'

const json = (value: unknown, status: number) => new Response(JSON.stringify(value), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
})

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405)

  const livekitUrl = Deno.env.get('LIVEKIT_URL')
  const apiKey = Deno.env.get('LIVEKIT_API_KEY')
  const apiSecret = Deno.env.get('LIVEKIT_API_SECRET')
  if (!livekitUrl || !/^wss:\/\/[a-z0-9-]+\.livekit\.cloud$/i.test(livekitUrl) || !apiKey || !apiSecret) {
    return json({ error: 'MEDIA_NOT_CONFIGURED' }, 503)
  }

  const contentLength = Number(request.headers.get('content-length') || 0)
  if (contentLength > 65_536) return json({ error: 'PAYLOAD_TOO_LARGE' }, 413)

  const rawBody = await request.text()
  if (!rawBody || rawBody.length > 65_536) return json({ error: 'INVALID_REQUEST' }, 400)

  let event
  try {
    const receiver = new WebhookReceiver(apiKey, apiSecret)
    event = await receiver.receive(rawBody, request.headers.get('authorization') || undefined)
  } catch {
    return json({ error: 'INVALID_WEBHOOK' }, 401)
  }

  try {
    if (event.event === 'participant_left' && event.room?.name && event.participant?.identity) {
      const handleParticipantLeft = voiceRoomWebhookService(livekitUrl, apiKey, apiSecret)
      await handleParticipantLeft(event.room.name, event.participant.identity)
    }
    return new Response(null, { status: 204 })
  } catch {
    return json({ error: 'WEBHOOK_PROCESSING_FAILED' }, 500)
  }
})

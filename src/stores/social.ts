import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from './auth'
import { useWorkspacesStore } from './workspaces'
import { validAvatarTone, type AvatarTone } from '@/lib/accountProfile'
import type { InviteRole } from '@/lib/sharing'

export type InvitationKind = 'connection' | 'collection' | 'focus_room' | 'team' | 'task_assignment'

export interface SocialActor {
  id: string
  username: string | null
  display_name: string
  avatar_tone: AvatarTone
}

export interface IncomingInvitation {
  id: string
  kind: InvitationKind
  target_id: string | null
  module: string | null
  role: string
  metadata: Record<string, unknown>
  expires_at: string
  created_at: string
  sender: SocialActor
}

export interface OutgoingInvitation {
  id: string
  kind: InvitationKind
  target_id: string | null
  module: string | null
  role: string
  metadata: Record<string, unknown>
  expires_at: string
  created_at: string
  recipient: SocialActor
}

export interface ConnectionEntry extends SocialActor {
  connected_at: string
}

export interface AppNotification {
  id: string
  kind:
    | 'invitation_received'
    | 'invitation_accepted'
    | 'task_assigned'
    | 'task_status_changed'
    | 'focus_room_invite'
    | 'team_join_request'
    | 'team_join_approved'
    | 'team_announcement'
    | 'chat_message'
    | 'chat_mention'
    | 'system'
  actor_id: string | null
  entity_type: string
  entity_id: string | null
  payload: Record<string, unknown>
  read_at: string | null
  created_at: string
}

const KNOWN_SOCIAL_ERRORS = new Set([
  'AUTH_REQUIRED',
  'RATE_LIMITED',
  'INVALID_ROLE',
  'INVALID_INVITE_TARGET',
  'USER_NOT_FOUND',
  'USER_BLOCKED',
  'INVITES_DISABLED',
  'CONNECTIONS_ONLY',
  'MODULE_NOT_SHAREABLE',
  'OWNER_REQUIRED',
  'VAULT_UPGRADE_REQUIRED',
  'ALREADY_MEMBER',
  'ALREADY_SHARED',
  'ALREADY_CONNECTED',
  'INVITE_ALREADY_PENDING',
  'INVITE_INVALID',
  'INVITE_USED',
  'INVITE_EXPIRED',
  'WORKSPACE_ACCESS_DENIED',
  'SOCIAL_SETUP_REQUIRED',
  'SESSION_CHANGED',
])

export function socialErrorCode(err: unknown): string {
  const raw = err as { code?: string; message?: string } | null
  const msg = String(raw?.message || '')
  if (raw?.code === 'PGRST202' || raw?.code === '42883' || msg.includes('Could not find the function')) {
    return 'SOCIAL_SETUP_REQUIRED'
  }
  for (const code of KNOWN_SOCIAL_ERRORS) {
    if (msg.includes(code)) return code
  }
  return 'SAVE_FAILED'
}

function normalizeActor(raw: Record<string, unknown> | null | undefined): SocialActor {
  return {
    id: typeof raw?.id === 'string' ? raw.id : '',
    username: typeof raw?.username === 'string' && raw.username ? raw.username : null,
    display_name: typeof raw?.display_name === 'string' ? raw.display_name : '',
    avatar_tone: validAvatarTone(raw?.avatar_tone),
  }
}

function normalizeNotificationRow(n: Record<string, unknown>): AppNotification {
  return {
    id: String(n.id || ''),
    kind: (n.kind as AppNotification['kind']) || 'system',
    actor_id: typeof n.actor_id === 'string' ? n.actor_id : null,
    entity_type: String(n.entity_type || ''),
    entity_id: typeof n.entity_id === 'string' ? n.entity_id : null,
    payload: (n.payload as Record<string, unknown>) || {},
    read_at: typeof n.read_at === 'string' ? n.read_at : null,
    created_at: String(n.created_at || new Date().toISOString()),
  }
}

export const useSocialStore = defineStore('social', () => {
  const auth = useAuthStore()
  const workspaces = useWorkspacesStore()

  const incoming = ref<IncomingInvitation[]>([])
  const outgoing = ref<OutgoingInvitation[]>([])
  const connections = ref<ConnectionEntry[]>([])
  const notifications = ref<AppNotification[]>([])
  const loaded = ref(false)
  const loading = ref(false)
  const busy = ref(false)
  const unavailable = ref(false)
  const error = ref('')
  let generation = 0
  let sessionGeneration = 0
  let realtimeConnected = false
  let lastPoll = 0
  let pendingReload = false

  let realtimeChannel: RealtimeChannel | null = null
  let realtimeUserId = ''
  let pokeTimer: ReturnType<typeof setTimeout> | null = null
  let pollTimer: ReturnType<typeof setInterval> | null = null
  let listenersAttached = false

  const unreadCount = computed(() => {
    const unreadNotifs = notifications.value.filter((n) => !n.read_at).length
    return Math.max(unreadNotifs, incoming.value.length)
  })

  function stopRealtime() {
    if (pokeTimer && typeof clearTimeout === 'function') {
      clearTimeout(pokeTimer)
      pokeTimer = null
    }
    if (pollTimer && typeof clearInterval === 'function') {
      clearInterval(pollTimer)
      pollTimer = null
    }
    if (realtimeChannel && typeof supabase.removeChannel === 'function') {
      try {
        void supabase.removeChannel(realtimeChannel)
      } catch {
        /* ignore */
      }
    }
    realtimeChannel = null
    realtimeUserId = ''
    realtimeConnected = false
    if (listenersAttached && typeof window !== 'undefined') {
      window.removeEventListener('focus', handleFocusPoke)
      window.removeEventListener('social-realtime-poke', handleFocusPoke)
      document?.removeEventListener?.('visibilitychange', handleVisibilityPoke)
      listenersAttached = false
    }
  }

  function scheduleSilentReload() {
    if (typeof setTimeout !== 'function') {
      void load(true, { silent: true })
      return
    }
    if (pokeTimer) clearTimeout(pokeTimer)
    pokeTimer = setTimeout(() => {
      pokeTimer = null
      void load(true, { silent: true })
    }, 50)
  }

  function handleFocusPoke() {
    if (!auth.user?.id || unavailable.value) return
    scheduleSilentReload()
  }

  function handleVisibilityPoke() {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      handleFocusPoke()
    }
  }

  function ensureRealtime() {
    const uid = auth.user?.id
    if (!uid || typeof supabase.channel !== 'function') return
    if (realtimeChannel && realtimeUserId === uid) return
    stopRealtime()
    realtimeUserId = uid
    const session = sessionGeneration
    const ch = supabase.channel(`social-user-v2:${uid}`, { config: { private: true } })
    realtimeChannel = ch
    ch.on('broadcast', { event: 'changed' }, () => {
      if (realtimeChannel !== ch || auth.user?.id !== uid || session !== sessionGeneration) return
      scheduleSilentReload()
    }).subscribe((status) => {
      if (realtimeChannel !== ch || auth.user?.id !== uid || session !== sessionGeneration) return
      realtimeConnected = status === 'SUBSCRIBED'
      if (realtimeConnected) scheduleSilentReload()
    })

    if (!listenersAttached && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('focus', handleFocusPoke)
      window.addEventListener('social-realtime-poke', handleFocusPoke)
      document?.addEventListener?.('visibilitychange', handleVisibilityPoke)
      listenersAttached = true
    }

    if (!pollTimer && typeof setInterval === 'function') {
      pollTimer = setInterval(() => {
        if (!auth.user?.id || unavailable.value) return
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
        const now = Date.now()
        if (now - lastPoll < (realtimeConnected ? 60_000 : 30_000)) return
        lastPoll = now
        void load(true, { silent: true })
      }, 30_000)
    }
  }

  function reset() {
    generation++
    sessionGeneration++
    lastPoll = 0
    pendingReload = false
    stopRealtime()
    incoming.value = []
    outgoing.value = []
    connections.value = []
    notifications.value = []
    loaded.value = false
    loading.value = false
    busy.value = false
    unavailable.value = false
    error.value = ''
  }

  async function callRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const uid = auth.user?.id
    const session = sessionGeneration
    const { data, error: rpcError } = await supabase.rpc(name, args)
    if (!uid || auth.user?.id !== uid || session !== sessionGeneration) throw new Error('SESSION_CHANGED')
    if (rpcError) throw rpcError
    return data as T
  }

  async function load(force = false, options: { silent?: boolean } = {}) {
    const uid = auth.user?.id
    if (!uid) {
      reset()
      return
    }
    ensureRealtime()
    if (loading.value) {
      if (force) pendingReload = true
      return
    }
    if (loaded.value && !force) return
    const reqGen = ++generation
    loading.value = true
    if (!options.silent) error.value = ''
    try {
      const [invRes, notifRes, connRes] = await Promise.all([
        callRpc<{ incoming?: Array<Record<string, unknown>>; outgoing?: Array<Record<string, unknown>> }>('list_my_invitations'),
        callRpc<Array<Record<string, unknown>>>('list_notifications', { p_limit: 30 }),
        callRpc<Array<Record<string, unknown>>>('list_my_connections'),
      ])
      if (reqGen !== generation || auth.user?.id !== uid) return
      incoming.value = (invRes?.incoming || []).map((item) => ({
        id: String(item.id || ''),
        kind: (item.kind as InvitationKind) || 'connection',
        target_id: typeof item.target_id === 'string' ? item.target_id : null,
        module: typeof item.module === 'string' ? item.module : null,
        role: typeof item.role === 'string' ? item.role : 'viewer',
        metadata: (item.metadata as Record<string, unknown>) || {},
        expires_at: String(item.expires_at || ''),
        created_at: String(item.created_at || ''),
        sender: normalizeActor(item.sender as Record<string, unknown>),
      }))
      outgoing.value = (invRes?.outgoing || []).map((item) => ({
        id: String(item.id || ''),
        kind: (item.kind as InvitationKind) || 'connection',
        target_id: typeof item.target_id === 'string' ? item.target_id : null,
        module: typeof item.module === 'string' ? item.module : null,
        role: typeof item.role === 'string' ? item.role : 'viewer',
        metadata: (item.metadata as Record<string, unknown>) || {},
        expires_at: String(item.expires_at || ''),
        created_at: String(item.created_at || ''),
        recipient: normalizeActor(item.recipient as Record<string, unknown>),
      }))
      notifications.value = (Array.isArray(notifRes) ? notifRes : []).map(normalizeNotificationRow)
      connections.value = (Array.isArray(connRes) ? connRes : []).map((c) => ({
        ...normalizeActor(c),
        connected_at: String(c.connected_at || ''),
      }))
      unavailable.value = false
      loaded.value = true
    } catch (err) {
      if (reqGen !== generation || auth.user?.id !== uid) return
      const code = socialErrorCode(err)
      if (!options.silent) error.value = code
      if (code === 'SOCIAL_SETUP_REQUIRED') unavailable.value = true
      loaded.value = true
    } finally {
      if (reqGen === generation) {
        loading.value = false
        if (pendingReload && auth.user?.id === uid) {
          pendingReload = false
          void load(true, { silent: true })
        }
      }
    }
  }

  async function inviteToCollection(wid: string, moduleId: string, recipientId: string, role: InviteRole = 'viewer') {
    const session = sessionGeneration
    busy.value = true
    error.value = ''
    try {
      await callRpc('invite_user_to_collection', {
        wid,
        module_id: moduleId,
        p_recipient_id: recipientId,
        invite_role: role,
      })
      await load(true, { silent: true })
      if (session !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '' }
    } catch (err) {
      if (session !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = socialErrorCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      if (session === sessionGeneration) busy.value = false
    }
  }

  async function sendConnectionRequest(recipientId: string) {
    const session = sessionGeneration
    busy.value = true
    error.value = ''
    try {
      await callRpc('send_connection_request', { p_recipient_id: recipientId })
      await load(true, { silent: true })
      if (session !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '' }
    } catch (err) {
      if (session !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = socialErrorCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      if (session === sessionGeneration) busy.value = false
    }
  }

  async function respondInvitation(invitationId: string, decision: 'accept' | 'decline', targetWorkspaceId?: string) {
    const session = sessionGeneration
    busy.value = true
    error.value = ''
    try {
      const res = await callRpc<{ kind?: string; workspace_id?: string | null }>('respond_social_invitation', {
        p_invitation_id: invitationId,
        p_decision: decision,
        p_target_workspace_id: targetWorkspaceId || null,
      })
      if (session !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      if (decision === 'accept' && res?.kind === 'collection') {
        const wid = res.workspace_id || targetWorkspaceId || workspaces.activeId
        if (wid) await workspaces.refreshBindings(wid, true)
      }
      if (session !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      await load(true, { silent: true })
      if (session !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '', result: res }
    } catch (err) {
      if (session !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = socialErrorCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      if (session === sessionGeneration) busy.value = false
    }
  }

  async function revokeInvitation(invitationId: string) {
    const session = sessionGeneration
    busy.value = true
    error.value = ''
    try {
      await callRpc('revoke_social_invitation', { p_invitation_id: invitationId })
      await load(true, { silent: true })
      if (session !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '' }
    } catch (err) {
      if (session !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = socialErrorCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      if (session === sessionGeneration) busy.value = false
    }
  }

  async function removeConnection(otherUserId: string) {
    const session = sessionGeneration
    busy.value = true
    error.value = ''
    try {
      await callRpc('remove_connection', { other_user_id: otherUserId })
      connections.value = connections.value.filter((c) => c.id !== otherUserId)
      if (session !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '' }
    } catch (err) {
      if (session !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = socialErrorCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      if (session === sessionGeneration) busy.value = false
    }
  }

  async function markNotificationsRead(ids?: string[]) {
    const nowIso = new Date().toISOString()
    const idSet = ids ? new Set(ids) : null
    notifications.value = notifications.value.map((n) =>
      !n.read_at && (!idSet || idSet.has(n.id)) ? { ...n, read_at: nowIso } : n,
    )
    try {
      await callRpc('mark_notifications_read', { p_ids: ids ?? null })
    } catch {
      /* Ignore read-mark failure while offline. */
    }
  }

  watch(
    () => auth.user?.id,
    (nextId, prevId) => {
      if (!nextId || nextId !== prevId) reset()
      if (nextId) ensureRealtime()
    },
    { flush: 'sync' },
  )

  return {
    incoming,
    outgoing,
    connections,
    notifications,
    unreadCount,
    loaded,
    loading,
    busy,
    unavailable,
    error,
    load,
    reset,
    inviteToCollection,
    sendConnectionRequest,
    respondInvitation,
    revokeInvitation,
    removeConnection,
    markNotificationsRead,
  }
})

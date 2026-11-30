import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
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

  const unreadCount = computed(() => {
    const unreadNotifs = notifications.value.filter((n) => !n.read_at).length
    return Math.max(unreadNotifs, incoming.value.length)
  })

  function reset() {
    generation++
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
    const { data, error: rpcError } = await supabase.rpc(name, args)
    if (rpcError) throw rpcError
    return data as T
  }

  async function load(force = false) {
    const uid = auth.user?.id
    if (!uid) {
      reset()
      return
    }
    if (loading.value || (loaded.value && !force)) return
    const reqGen = ++generation
    loading.value = true
    error.value = ''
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
      notifications.value = (Array.isArray(notifRes) ? notifRes : []).map((n) => ({
        id: String(n.id || ''),
        kind: (n.kind as AppNotification['kind']) || 'system',
        actor_id: typeof n.actor_id === 'string' ? n.actor_id : null,
        entity_type: String(n.entity_type || ''),
        entity_id: typeof n.entity_id === 'string' ? n.entity_id : null,
        payload: (n.payload as Record<string, unknown>) || {},
        read_at: typeof n.read_at === 'string' ? n.read_at : null,
        created_at: String(n.created_at || ''),
      }))
      connections.value = (Array.isArray(connRes) ? connRes : []).map((c) => ({
        ...normalizeActor(c),
        connected_at: String(c.connected_at || ''),
      }))
      unavailable.value = false
      loaded.value = true
    } catch (err) {
      if (reqGen !== generation || auth.user?.id !== uid) return
      const code = socialErrorCode(err)
      error.value = code
      if (code === 'SOCIAL_SETUP_REQUIRED') unavailable.value = true
      loaded.value = true
    } finally {
      if (reqGen === generation) loading.value = false
    }
  }

  async function inviteToCollection(wid: string, moduleId: string, recipientId: string, role: InviteRole = 'viewer') {
    busy.value = true
    error.value = ''
    try {
      await callRpc('invite_user_to_collection', {
        wid,
        module_id: moduleId,
        p_recipient_id: recipientId,
        invite_role: role,
      })
      await load(true)
      return { success: true, code: '' }
    } catch (err) {
      const code = socialErrorCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function sendConnectionRequest(recipientId: string) {
    busy.value = true
    error.value = ''
    try {
      await callRpc('send_connection_request', { p_recipient_id: recipientId })
      await load(true)
      return { success: true, code: '' }
    } catch (err) {
      const code = socialErrorCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function respondInvitation(invitationId: string, decision: 'accept' | 'decline', targetWorkspaceId?: string) {
    busy.value = true
    error.value = ''
    try {
      const res = await callRpc<{ kind?: string; workspace_id?: string | null }>('respond_social_invitation', {
        p_invitation_id: invitationId,
        p_decision: decision,
        p_target_workspace_id: targetWorkspaceId || null,
      })
      if (decision === 'accept' && res?.kind === 'collection') {
        const wid = res.workspace_id || targetWorkspaceId || workspaces.activeId
        if (wid) await workspaces.refreshBindings(wid, true)
      }
      await load(true)
      return { success: true, code: '', result: res }
    } catch (err) {
      const code = socialErrorCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function revokeInvitation(invitationId: string) {
    busy.value = true
    error.value = ''
    try {
      await callRpc('revoke_social_invitation', { p_invitation_id: invitationId })
      await load(true)
      return { success: true, code: '' }
    } catch (err) {
      const code = socialErrorCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function removeConnection(otherUserId: string) {
    busy.value = true
    error.value = ''
    try {
      await callRpc('remove_connection', { other_user_id: otherUserId })
      connections.value = connections.value.filter((c) => c.id !== otherUserId)
      return { success: true, code: '' }
    } catch (err) {
      const code = socialErrorCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function markNotificationsRead(ids?: string[]) {
    try {
      await callRpc('mark_notifications_read', { p_ids: ids ?? null })
      const nowIso = new Date().toISOString()
      const idSet = ids ? new Set(ids) : null
      notifications.value = notifications.value.map((n) =>
        !n.read_at && (!idSet || idSet.has(n.id)) ? { ...n, read_at: nowIso } : n,
      )
    } catch {
      /* Ignore read-mark failure while offline. */
    }
  }

  watch(
    () => auth.user?.id,
    (nextId, prevId) => {
      if (!nextId || nextId !== prevId) reset()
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

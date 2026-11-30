import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from './auth'
import { validAvatarTone, type AvatarTone } from '@/lib/accountProfile'

export type ChatConversationKind = 'dm' | 'team'
export type ChatBuiltInFilter = 'all' | 'unread' | 'favorites' | 'dm' | 'team' | 'archived'
export type ChatConversationFilter = ChatBuiltInFilter | `list:${string}`
export type ChatContextKind = 'none' | 'task' | 'resource' | 'focus_session'

export interface ChatCustomList {
  id: string
  name: string
  conversation_ids: string[]
  conversation_count: number
  created_at: string
}
export const CHAT_ALL_REACTIONS = [
  '👍',
  '❤️',
  '😂',
  '😮',
  '😢',
  '🙏',
  '🔥',
  '🎯',
  '👏',
  '✅',
  '🎉',
  '🚀',
  '💯',
  '🤔',
  '🙌',
  '✨',
  '💪',
  '📚',
  '🧠',
  '☕',
  '⚡',
  '🥳',
  '😎',
  '🤝',
] as const

export type ChatEmoji = (typeof CHAT_ALL_REACTIONS)[number]

export const CHAT_QUICK_REACTIONS: readonly ChatEmoji[] = ['👍', '❤️', '😂', '😮', '😢', '🙏']

export interface ChatReactionSummary {
  emoji: ChatEmoji
  count: number
  reacted_by_me: boolean
}

export interface ChatMessageSeenEntry {
  user_id: string
  username: string | null
  display_name: string
  avatar_tone: AvatarTone
  read_at: string
}

export interface ChatConversation {
  id: string
  kind: ChatConversationKind
  team_id: string | null
  title: string
  topic: string
  avatar_tone: AvatarTone
  avatar_url: string
  peer_user_id: string | null
  peer_username: string | null
  peer_display_name: string
  team_category: string | null
  team_group_code: string | null
  member_count: number
  live_focus_count: number
  is_peer_focusing: boolean
  peer_focus_label: string
  last_message_at: string | null
  last_message_preview: string
  last_sender_id: string | null
  last_sender_name: string
  message_count: number
  unread_count: number
  marked_unread: boolean
  muted: boolean
  pinned: boolean
  favorited: boolean
  archived: boolean
  archived_at: string | null
  cleared_at: string | null
  deleted_at: string | null
  is_peer_blocked: boolean
  custom_list_ids: string[]
  created_at: string
}

export interface ChatMessage {
  id: string
  conversation_id: string
  sender_id: string
  sender_username: string | null
  sender_display_name: string
  sender_avatar_tone: AvatarTone
  sender_avatar_url: string
  body: string
  reply_to_id: string | null
  reply_preview: string
  reply_sender_name: string
  context_kind: ChatContextKind
  context_id: string | null
  context_title: string
  context_module: string
  mentions: string[]
  is_pinned: boolean
  pinned_by: string | null
  edited_at: string | null
  created_at: string
  reactions: ChatReactionSummary[]
  seen_by: ChatMessageSeenEntry[]
}

export interface SendChatMessageInput {
  conversationId: string
  body: string
  replyToId?: string | null
  contextKind?: ChatContextKind
  contextId?: string | null
  contextTitle?: string
  contextModule?: string
}

const KNOWN_CHAT_ERRORS = new Set([
  'AUTH_REQUIRED',
  'RATE_LIMITED',
  'USER_NOT_FOUND',
  'USER_BLOCKED',
  'INVALID_DM_TARGET',
  'DM_NOT_ALLOWED',
  'TEAM_NOT_FOUND',
  'NOT_AUTHORIZED',
  'EMPTY_MESSAGE',
  'MESSAGE_TOO_LONG',
  'INVALID_CONTEXT',
  'INVALID_REPLY_TARGET',
  'MESSAGE_NOT_FOUND',
  'INVALID_REACTION',
  'TEAM_ADMIN_REQUIRED',
  'INVALID_LIST_NAME',
  'DUPLICATE_LIST_NAME',
  'LIST_LIMIT_REACHED',
  'LIST_NOT_FOUND',
  'CHAT_SETUP_REQUIRED',
])

const VALID_EMOJI_SET = new Set<string>(CHAT_ALL_REACTIONS)

function validContextKind(raw: unknown): ChatContextKind {
  return raw === 'task' || raw === 'resource' || raw === 'focus_session' ? raw : 'none'
}

function normalizeConversation(raw: Record<string, unknown>): ChatConversation {
  return {
    id: String(raw.id || ''),
    kind: raw.kind === 'team' ? 'team' : 'dm',
    team_id: typeof raw.team_id === 'string' ? raw.team_id : null,
    title: String(raw.title || ''),
    topic: String(raw.topic || ''),
    avatar_tone: validAvatarTone(raw.avatar_tone),
    avatar_url: typeof raw.avatar_url === 'string' ? raw.avatar_url : '',
    peer_user_id: typeof raw.peer_user_id === 'string' ? raw.peer_user_id : null,
    peer_username: typeof raw.peer_username === 'string' && raw.peer_username ? raw.peer_username : null,
    peer_display_name: String(raw.peer_display_name || ''),
    team_category: typeof raw.team_category === 'string' ? raw.team_category : null,
    team_group_code: typeof raw.team_group_code === 'string' ? raw.team_group_code : null,
    member_count: Number(raw.member_count || 0),
    live_focus_count: Number(raw.live_focus_count || 0),
    is_peer_focusing: Boolean(raw.is_peer_focusing),
    peer_focus_label: String(raw.peer_focus_label || ''),
    last_message_at: typeof raw.last_message_at === 'string' ? raw.last_message_at : null,
    last_message_preview: String(raw.last_message_preview || ''),
    last_sender_id: typeof raw.last_sender_id === 'string' ? raw.last_sender_id : null,
    last_sender_name: String(raw.last_sender_name || ''),
    message_count: Number(raw.message_count || 0),
    unread_count: Number(raw.unread_count || 0),
    marked_unread: Boolean(raw.marked_unread),
    muted: Boolean(raw.muted),
    pinned: Boolean(raw.pinned),
    favorited: Boolean(raw.favorited),
    archived: Boolean(raw.archived),
    archived_at: typeof raw.archived_at === 'string' ? raw.archived_at : null,
    cleared_at: typeof raw.cleared_at === 'string' ? raw.cleared_at : null,
    deleted_at: typeof raw.deleted_at === 'string' ? raw.deleted_at : null,
    is_peer_blocked: Boolean(raw.is_peer_blocked),
    custom_list_ids: Array.isArray(raw.custom_list_ids)
      ? raw.custom_list_ids.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : [],
    created_at: String(raw.created_at || ''),
  }
}

function normalizeCustomList(raw: Record<string, unknown>): ChatCustomList {
  const convIds = Array.isArray(raw.conversation_ids)
    ? raw.conversation_ids.filter((item): item is string => typeof item === 'string' && item.length > 0)
    : []
  return {
    id: String(raw.id || ''),
    name: String(raw.name || ''),
    conversation_ids: convIds,
    conversation_count: Number(raw.conversation_count ?? convIds.length ?? 0),
    created_at: String(raw.created_at || ''),
  }
}

function normalizeMessage(raw: Record<string, unknown>): ChatMessage {
  const reactions = Array.isArray(raw.reactions)
    ? (raw.reactions as Array<Record<string, unknown>>)
        .filter((r) => VALID_EMOJI_SET.has(String(r.emoji || '')))
        .map((r) => ({
          emoji: r.emoji as ChatEmoji,
          count: Number(r.count || 0),
          reacted_by_me: Boolean(r.reacted_by_me),
        }))
    : []

  const seenBy: ChatMessageSeenEntry[] = Array.isArray(raw.seen_by)
    ? (raw.seen_by as Array<Record<string, unknown>>)
        .filter((s) => typeof s.user_id === 'string' && s.user_id.length > 0)
        .map((s) => ({
          user_id: String(s.user_id || ''),
          username: typeof s.username === 'string' && s.username ? s.username : null,
          display_name: String(s.display_name || ''),
          avatar_tone: validAvatarTone(s.avatar_tone),
          read_at: String(s.read_at || ''),
        }))
    : []

  return {
    id: String(raw.id || ''),
    conversation_id: String(raw.conversation_id || ''),
    sender_id: String(raw.sender_id || ''),
    sender_username: typeof raw.sender_username === 'string' && raw.sender_username ? raw.sender_username : null,
    sender_display_name: String(raw.sender_display_name || ''),
    sender_avatar_tone: validAvatarTone(raw.sender_avatar_tone),
    sender_avatar_url: typeof raw.sender_avatar_url === 'string' ? raw.sender_avatar_url : '',
    body: String(raw.body || ''),
    reply_to_id: typeof raw.reply_to_id === 'string' ? raw.reply_to_id : null,
    reply_preview: String(raw.reply_preview || ''),
    reply_sender_name: String(raw.reply_sender_name || ''),
    context_kind: validContextKind(raw.context_kind),
    context_id: typeof raw.context_id === 'string' ? raw.context_id : null,
    context_title: String(raw.context_title || ''),
    context_module: String(raw.context_module || ''),
    mentions: Array.isArray(raw.mentions)
      ? raw.mentions.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : [],
    is_pinned: Boolean(raw.is_pinned),
    pinned_by: typeof raw.pinned_by === 'string' ? raw.pinned_by : null,
    edited_at: typeof raw.edited_at === 'string' ? raw.edited_at : null,
    created_at: String(raw.created_at || ''),
    reactions,
    seen_by: seenBy,
  }
}

function sortConversations(list: ChatConversation[]): ChatConversation[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
    const ta = a.last_message_at ? new Date(a.last_message_at).getTime() : new Date(a.created_at || 0).getTime()
    const tb = b.last_message_at ? new Date(b.last_message_at).getTime() : new Date(b.created_at || 0).getTime()
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta)
  })
}

export const useChatStore = defineStore('chat', () => {
  const auth = useAuthStore()

  const conversations = ref<ChatConversation[]>([])
  const customLists = ref<ChatCustomList[]>([])
  const selectedConversationId = ref<string | null>(null)
  const messages = ref<ChatMessage[]>([])
  const filter = ref<ChatConversationFilter>('all')
  const searchQuery = ref('')
  const messageSearchQuery = ref('')
  const pinnedOnly = ref(false)
  const busy = ref(false)
  const messagesBusy = ref(false)
  const sending = ref(false)
  const unavailable = ref(false)
  const error = ref('')
  let listGeneration = 0
  let msgGeneration = 0

  // Per-conversation instant message cache to eliminate tab/conversation switch lag
  const messagesCache = new Map<string, ChatMessage[]>()
  let realtimeChannel: RealtimeChannel | null = null
  let realtimeUserId = ''
  let syncDebounceTimer: ReturnType<typeof setTimeout> | null = null
  let fallbackPollTimer: ReturnType<typeof setInterval> | null = null
  let windowListenersAttached = false

  const selectedConversation = computed(
    () => conversations.value.find((c) => c.id === selectedConversationId.value) ?? null,
  )
  const pinnedMessages = computed(() => messages.value.filter((m) => m.is_pinned))
  const totalUnreadCount = computed(() =>
    conversations.value.reduce((acc, c) => acc + (c.muted ? 0 : c.unread_count), 0),
  )

  function extractCode(err: unknown): string {
    const raw = err as { code?: string; message?: string } | null
    const msg = String(raw?.message || '')
    if (
      raw?.code === 'PGRST202' ||
      raw?.code === '42883' ||
      raw?.code === '42P01' ||
      msg.includes('Could not find the function')
    ) {
      return 'CHAT_SETUP_REQUIRED'
    }
    for (const code of KNOWN_CHAT_ERRORS) {
      if (msg.includes(code)) return code
    }
    return 'SAVE_FAILED'
  }

  async function callRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error: rpcError } = await supabase.rpc(name, args)
    if (rpcError) throw rpcError
    return data as T
  }

  function dispatchChatDomEvent(eventName: string, detail: Record<string, unknown> = {}) {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      try {
        window.dispatchEvent(new CustomEvent(eventName, { detail }))
      } catch {
        /* ignore in headless environments */
      }
    }
  }

  function stopRealtime() {
    if (syncDebounceTimer && typeof clearTimeout === 'function') {
      clearTimeout(syncDebounceTimer)
      syncDebounceTimer = null
    }
    if (fallbackPollTimer && typeof clearInterval === 'function') {
      clearInterval(fallbackPollTimer)
      fallbackPollTimer = null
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
    if (windowListenersAttached && typeof window !== 'undefined') {
      window.removeEventListener('focus', handleWindowFocusSync)
      document?.removeEventListener?.('visibilitychange', handleVisibilitySync)
      windowListenersAttached = false
    }
  }

  function scheduleSilentSync(conversationId?: string) {
    if (typeof setTimeout !== 'function') return
    if (syncDebounceTimer) clearTimeout(syncDebounceTimer)
    syncDebounceTimer = setTimeout(() => {
      syncDebounceTimer = null
      void loadConversations(searchQuery.value, filter.value, { silent: true })
      const activeId = selectedConversationId.value
      if (activeId && (!conversationId || conversationId === activeId)) {
        void loadMessages(activeId, messageSearchQuery.value, { silent: true })
      }
    }, 60)
  }

  function handleWindowFocusSync() {
    if (!auth.user?.id || unavailable.value) return
    void loadConversations(searchQuery.value, filter.value, { silent: true })
    if (selectedConversationId.value) {
      void loadMessages(selectedConversationId.value, messageSearchQuery.value, { silent: true })
    }
  }

  function handleVisibilitySync() {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      handleWindowFocusSync()
    }
  }

  function applyLocalConversationPreview(convId: string, msg: ChatMessage, isIncomingUnread: boolean) {
    const idx = conversations.value.findIndex((c) => c.id === convId)
    if (idx < 0) return false
    const current = conversations.value[idx]!
    const senderLabel =
      msg.sender_display_name || (msg.sender_username ? `@${msg.sender_username}` : current.last_sender_name)
    const updated: ChatConversation = {
      ...current,
      last_message_at: msg.created_at || new Date().toISOString(),
      last_message_preview: msg.body.slice(0, 160),
      last_sender_id: msg.sender_id,
      last_sender_name: senderLabel,
      message_count: (current.message_count || 0) + 1,
      unread_count: isIncomingUnread ? (current.unread_count || 0) + 1 : 0,
    }
    const nextList = [...conversations.value]
    nextList[idx] = updated
    conversations.value = sortConversations(nextList)
    return true
  }

  function broadcastChatEvent(payload: Record<string, unknown>) {
    if (!realtimeChannel) return
    try {
      void realtimeChannel.send({
        type: 'broadcast',
        event: 'chat_event',
        payload: {
          ...payload,
          actorId: auth.user?.id || '',
          ts: Date.now(),
        },
      })
    } catch {
      /* Broadcast is best-effort */
    }
    dispatchChatDomEvent('social-realtime-poke', payload)
  }

  function ensureRealtime() {
    const uid = auth.user?.id
    if (!uid || typeof supabase.channel !== 'function') return
    if (realtimeChannel && realtimeUserId === uid) return

    stopRealtime()
    realtimeUserId = uid

    const ch = supabase.channel('chat-realtime-hub', {
      config: { broadcast: { self: false } },
    })

    ch.on('broadcast', { event: 'chat_event' }, ({ payload }) => {
      if (!payload || !auth.user?.id) return
      const kind = String(payload.kind || '')
      const convId = String(payload.conversationId || '')

      if (kind === 'message_sent' && payload.message && convId) {
        const incomingMsg = normalizeMessage(payload.message as Record<string, unknown>)
        const isCurrentActive = selectedConversationId.value === convId
        const isParticipant =
          conversations.value.some((c) => c.id === convId) ||
          payload.peerUserId === auth.user.id

        if (!isParticipant) {
          // Could be a new conversation or group channel we belong to
          scheduleSilentSync(convId)
          dispatchChatDomEvent('social-realtime-poke')
          return
        }

        // Update cached messages for this conversation immediately
        const cached = messagesCache.get(convId) || []
        if (!cached.some((m) => m.id === incomingMsg.id)) {
          messagesCache.set(convId, [...cached, incomingMsg])
        }

        if (isCurrentActive && !messageSearchQuery.value) {
          if (!messages.value.some((m) => m.id === incomingMsg.id)) {
            messages.value = [...messages.value, incomingMsg]
            dispatchChatDomEvent('chat-realtime-message', { conversationId: convId, message: incomingMsg })
          }
          void markRead(convId)
        }

        const updatedInPlace = applyLocalConversationPreview(convId, incomingMsg, !isCurrentActive)
        if (!updatedInPlace) {
          void loadConversations(searchQuery.value, filter.value, { silent: true })
        }
        dispatchChatDomEvent('social-realtime-poke')
        return
      }

      if (kind === 'message_updated' && payload.message && convId) {
        const updatedMsg = normalizeMessage(payload.message as Record<string, unknown>)
        const cached = messagesCache.get(convId)
        if (cached) {
          messagesCache.set(
            convId,
            cached.map((m) => (m.id === updatedMsg.id ? updatedMsg : m)),
          )
        }
        if (selectedConversationId.value === convId) {
          messages.value = messages.value.map((m) => (m.id === updatedMsg.id ? updatedMsg : m))
        }
        scheduleSilentSync(convId)
        return
      }

      if (kind === 'message_deleted' && payload.messageId && convId) {
        const deletedId = String(payload.messageId)
        const cached = messagesCache.get(convId)
        if (cached) {
          messagesCache.set(
            convId,
            cached.filter((m) => m.id !== deletedId),
          )
        }
        if (selectedConversationId.value === convId) {
          messages.value = messages.value.filter((m) => m.id !== deletedId)
        }
        scheduleSilentSync(convId)
        return
      }

      if (kind === 'conversation_read' && convId && payload.reader) {
        const reader = payload.reader as ChatMessageSeenEntry
        if (reader.user_id && reader.user_id !== auth.user.id) {
          const updateSeenList = (list: ChatMessage[]) =>
            list.map((m) => {
              if (m.sender_id !== auth.user?.id) return m
              if (m.seen_by.some((s) => s.user_id === reader.user_id)) return m
              return { ...m, seen_by: [...m.seen_by, reader] }
            })
          const cached = messagesCache.get(convId)
          if (cached) messagesCache.set(convId, updateSeenList(cached))
          if (selectedConversationId.value === convId) {
            messages.value = updateSeenList(messages.value)
          }
        }
        return
      }

      scheduleSilentSync(convId || undefined)
    })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_messages' },
        (change) => {
          const row = (change.new || change.old) as { conversation_id?: string } | null
          const convId = row?.conversation_id ? String(row.conversation_id) : undefined
          scheduleSilentSync(convId)
          dispatchChatDomEvent('social-realtime-poke')
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_conversations' },
        () => {
          scheduleSilentSync()
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chat_message_reactions' },
        () => {
          if (selectedConversationId.value) {
            scheduleSilentSync(selectedConversationId.value)
          }
        },
      )
      .subscribe()

    realtimeChannel = ch

    if (!windowListenersAttached && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('focus', handleWindowFocusSync)
      document?.addEventListener?.('visibilitychange', handleVisibilitySync)
      windowListenersAttached = true
    }

    if (!fallbackPollTimer && typeof setInterval === 'function') {
      fallbackPollTimer = setInterval(() => {
        if (!auth.user?.id || unavailable.value) return
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
        void loadConversations(searchQuery.value, filter.value, { silent: true })
        if (selectedConversationId.value && !sending.value) {
          void loadMessages(selectedConversationId.value, messageSearchQuery.value, { silent: true })
        }
      }, 4500)
    }
  }

  function reset() {
    listGeneration++
    msgGeneration++
    stopRealtime()
    messagesCache.clear()
    conversations.value = []
    customLists.value = []
    selectedConversationId.value = null
    messages.value = []
    filter.value = 'all'
    searchQuery.value = ''
    messageSearchQuery.value = ''
    pinnedOnly.value = false
    busy.value = false
    messagesBusy.value = false
    sending.value = false
    unavailable.value = false
    error.value = ''
  }

  function upsertConversation(summary: ChatConversation) {
    const idx = conversations.value.findIndex((c) => c.id === summary.id)
    if (idx >= 0) {
      const next = [...conversations.value]
      next[idx] = summary
      conversations.value = sortConversations(next)
    } else {
      conversations.value = sortConversations([summary, ...conversations.value])
    }
  }

  async function loadConversations(
    search = searchQuery.value,
    filterVal: ChatConversationFilter = filter.value,
    options: { silent?: boolean } = {},
  ) {
    const uid = auth.user?.id
    if (!uid) {
      reset()
      return
    }
    ensureRealtime()
    searchQuery.value = search
    filter.value = filterVal
    const reqGen = ++listGeneration
    if (!options.silent) busy.value = true
    error.value = ''
    try {
      const data = await callRpc<Array<Record<string, unknown>>>('list_chat_conversations', {
        p_search: search,
        p_filter: filterVal,
      })
      if (reqGen !== listGeneration || auth.user?.id !== uid) return
      conversations.value = (Array.isArray(data) ? data : []).map(normalizeConversation)
      unavailable.value = false
    } catch (err) {
      if (reqGen !== listGeneration || auth.user?.id !== uid) return
      const code = extractCode(err)
      if (!options.silent) error.value = code
      if (code === 'CHAT_SETUP_REQUIRED') unavailable.value = true
    } finally {
      if (reqGen === listGeneration && !options.silent) busy.value = false
    }
  }

  async function loadMessages(
    conversationId: string,
    search = messageSearchQuery.value,
    options: { silent?: boolean } = {},
  ) {
    const uid = auth.user?.id
    if (!uid || !conversationId) return
    ensureRealtime()
    messageSearchQuery.value = search
    const reqGen = ++msgGeneration
    if (!options.silent) messagesBusy.value = true
    error.value = ''
    try {
      const data = await callRpc<Array<Record<string, unknown>>>('list_chat_messages', {
        p_conversation_id: conversationId,
        p_limit: 80,
        p_search: search,
      })
      if (reqGen !== msgGeneration || auth.user?.id !== uid || selectedConversationId.value !== conversationId) {
        return
      }
      const nextMessages = (Array.isArray(data) ? data : []).map(normalizeMessage)
      const prevCount = messages.value.length
      const prevLastId = messages.value[prevCount - 1]?.id
      messages.value = nextMessages
      if (!search) {
        messagesCache.set(conversationId, nextMessages)
      }
      const conv = conversations.value.find((c) => c.id === conversationId)
      if (conv) conv.unread_count = 0
      unavailable.value = false

      const newLastId = nextMessages[nextMessages.length - 1]?.id
      if (options.silent && newLastId && newLastId !== prevLastId) {
        dispatchChatDomEvent('chat-realtime-message', { conversationId })
      }
    } catch (err) {
      if (reqGen !== msgGeneration || auth.user?.id !== uid) return
      const code = extractCode(err)
      if (!options.silent) error.value = code
      if (code === 'CHAT_SETUP_REQUIRED') unavailable.value = true
    } finally {
      if (reqGen === msgGeneration && !options.silent) messagesBusy.value = false
    }
  }

  async function selectConversation(conversationId: string) {
    const isSame = selectedConversationId.value === conversationId
    selectedConversationId.value = conversationId
    messageSearchQuery.value = ''
    pinnedOnly.value = false

    const conv = conversations.value.find((c) => c.id === conversationId)
    if (conv && (conv.unread_count > 0 || conv.marked_unread)) {
      conv.unread_count = 0
      conv.marked_unread = false
    }

    // Serve cached messages immediately (0ms switch time), then refresh silently
    const cached = messagesCache.get(conversationId)
    if (cached && cached.length > 0) {
      messages.value = cached
      if (!isSame) {
        dispatchChatDomEvent('chat-realtime-message', { conversationId })
      }
      await loadMessages(conversationId, '', { silent: true })
    } else {
      await loadMessages(conversationId, '')
    }
  }

  async function openDirectMessage(targetUserId: string) {
    busy.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('open_or_create_dm_conversation', {
        p_target_user_id: targetUserId,
      })
      const conv = normalizeConversation(raw)
      upsertConversation(conv)
      await selectConversation(conv.id)
      return { success: true, code: '', conversation: conv }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      if (code === 'CHAT_SETUP_REQUIRED') unavailable.value = true
      return { success: false, code, conversation: null }
    } finally {
      busy.value = false
    }
  }

  async function openTeamChat(teamId: string) {
    busy.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('open_or_create_team_conversation', {
        p_team_id: teamId,
      })
      const conv = normalizeConversation(raw)
      upsertConversation(conv)
      await selectConversation(conv.id)
      return { success: true, code: '', conversation: conv }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      if (code === 'CHAT_SETUP_REQUIRED') unavailable.value = true
      return { success: false, code, conversation: null }
    } finally {
      busy.value = false
    }
  }

  async function sendMessage(input: SendChatMessageInput) {
    sending.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('send_chat_message', {
        p_conversation_id: input.conversationId,
        p_body: input.body,
        p_reply_to_id: input.replyToId || null,
        p_context_kind: input.contextKind || 'none',
        p_context_id: input.contextId || null,
        p_context_title: input.contextTitle || '',
        p_context_module: input.contextModule || '',
      })
      const msg = normalizeMessage(raw)
      if (selectedConversationId.value === input.conversationId) {
        if (!messages.value.some((m) => m.id === msg.id)) {
          messages.value = [...messages.value, msg]
        }
      }
      const cached = messagesCache.get(input.conversationId) || []
      if (!cached.some((m) => m.id === msg.id)) {
        messagesCache.set(input.conversationId, [...cached, msg])
      }

      // Immediately update sidebar summary in-memory and broadcast to recipients without blocking
      const targetConv = conversations.value.find((c) => c.id === input.conversationId)
      applyLocalConversationPreview(input.conversationId, msg, false)
      broadcastChatEvent({
        kind: 'message_sent',
        conversationId: input.conversationId,
        peerUserId: targetConv?.peer_user_id || null,
        teamId: targetConv?.team_id || null,
        message: msg,
      })

      void loadConversations(searchQuery.value, filter.value, { silent: true })
      return { success: true, code: '', message: msg }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code, message: null }
    } finally {
      sending.value = false
    }
  }

  async function editMessage(messageId: string, body: string) {
    busy.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('edit_chat_message', {
        p_message_id: messageId,
        p_body: body,
      })
      const updated = normalizeMessage(raw)
      messages.value = messages.value.map((m) => (m.id === updated.id ? updated : m))
      const cached = messagesCache.get(updated.conversation_id)
      if (cached) {
        messagesCache.set(
          updated.conversation_id,
          cached.map((m) => (m.id === updated.id ? updated : m)),
        )
      }
      broadcastChatEvent({
        kind: 'message_updated',
        conversationId: updated.conversation_id,
        message: updated,
      })
      void loadConversations(searchQuery.value, filter.value, { silent: true })
      return { success: true, code: '' }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function deleteMessage(messageId: string) {
    busy.value = true
    error.value = ''
    const convId = selectedConversationId.value || messages.value.find((m) => m.id === messageId)?.conversation_id || ''
    try {
      await callRpc('delete_chat_message', { p_message_id: messageId })
      messages.value = messages.value.filter((m) => m.id !== messageId)
      if (convId) {
        const cached = messagesCache.get(convId)
        if (cached) {
          messagesCache.set(
            convId,
            cached.filter((m) => m.id !== messageId),
          )
        }
        broadcastChatEvent({
          kind: 'message_deleted',
          conversationId: convId,
          messageId,
        })
      }
      void loadConversations(searchQuery.value, filter.value, { silent: true })
      return { success: true, code: '' }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function toggleReaction(messageId: string, emoji: ChatEmoji) {
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('toggle_chat_reaction', {
        p_message_id: messageId,
        p_emoji: emoji,
      })
      const updated = normalizeMessage(raw)
      messages.value = messages.value.map((m) => (m.id === updated.id ? updated : m))
      const cached = messagesCache.get(updated.conversation_id)
      if (cached) {
        messagesCache.set(
          updated.conversation_id,
          cached.map((m) => (m.id === updated.id ? updated : m)),
        )
      }
      broadcastChatEvent({
        kind: 'message_updated',
        conversationId: updated.conversation_id,
        message: updated,
      })
      return { success: true, code: '' }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    }
  }

  async function togglePinMessage(messageId: string) {
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('toggle_pin_chat_message', {
        p_message_id: messageId,
      })
      const updated = normalizeMessage(raw)
      messages.value = messages.value.map((m) => (m.id === updated.id ? updated : m))
      const cached = messagesCache.get(updated.conversation_id)
      if (cached) {
        messagesCache.set(
          updated.conversation_id,
          cached.map((m) => (m.id === updated.id ? updated : m)),
        )
      }
      broadcastChatEvent({
        kind: 'message_updated',
        conversationId: updated.conversation_id,
        message: updated,
      })
      return { success: true, code: '' }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    }
  }

  async function updateConversationState(
    conversationId: string,
    patch: {
      muted?: boolean
      pinned?: boolean
      topic?: string
      favorited?: boolean
      archived?: boolean
      markedUnread?: boolean
    },
  ) {
    busy.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('update_chat_conversation_state', {
        p_conversation_id: conversationId,
        p_muted: patch.muted ?? null,
        p_pinned: patch.pinned ?? null,
        p_topic: patch.topic ?? null,
        p_favorited: patch.favorited ?? null,
        p_archived: patch.archived ?? null,
        p_marked_unread: patch.markedUnread ?? null,
      })
      const updated = normalizeConversation(raw)
      if (
        (filter.value !== 'archived' && updated.archived) ||
        (filter.value === 'archived' && !updated.archived) ||
        (filter.value === 'favorites' && !updated.favorited)
      ) {
        conversations.value = conversations.value.filter((c) => c.id !== conversationId)
      } else {
        upsertConversation(updated)
      }
      void loadConversations(searchQuery.value, filter.value, { silent: true })
      return { success: true, code: '', conversation: updated }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code, conversation: null }
    } finally {
      busy.value = false
    }
  }

  async function clearConversation(conversationId: string) {
    busy.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('clear_chat_conversation', {
        p_conversation_id: conversationId,
      })
      const updated = normalizeConversation(raw)
      messagesCache.set(conversationId, [])
      if (selectedConversationId.value === conversationId) {
        messages.value = []
      }
      upsertConversation(updated)
      void loadConversations(searchQuery.value, filter.value, { silent: true })
      return { success: true, code: '' }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function deleteConversation(conversationId: string) {
    busy.value = true
    error.value = ''
    try {
      await callRpc('delete_chat_conversation', {
        p_conversation_id: conversationId,
      })
      messagesCache.delete(conversationId)
      conversations.value = conversations.value.filter((c) => c.id !== conversationId)
      if (selectedConversationId.value === conversationId) {
        selectedConversationId.value = conversations.value[0]?.id ?? null
        if (selectedConversationId.value) {
          await selectConversation(selectedConversationId.value)
        } else {
          messages.value = []
        }
      }
      void loadConversations(searchQuery.value, filter.value, { silent: true })
      return { success: true, code: '' }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function markRead(conversationId: string) {
    const conv = conversations.value.find((c) => c.id === conversationId)
    if (conv) {
      conv.unread_count = 0
      conv.marked_unread = false
    }
    try {
      await callRpc('mark_chat_conversation_read', { p_conversation_id: conversationId })
      if (auth.user?.id) {
        broadcastChatEvent({
          kind: 'conversation_read',
          conversationId,
          reader: {
            user_id: auth.user.id,
            username: null,
            display_name: auth.user.displayName || auth.user.email?.split('@')[0] || '',
            avatar_tone: auth.user.avatarTone || 'slate',
            read_at: new Date().toISOString(),
          },
        })
      }
      dispatchChatDomEvent('social-realtime-poke')
    } catch {
      /* Ignore read marker sync failures while offline */
    }
  }

  async function loadCustomLists() {
    const uid = auth.user?.id
    if (!uid || unavailable.value) return
    try {
      const data = await callRpc<Array<Record<string, unknown>>>('list_chat_custom_lists')
      if (auth.user?.id !== uid) return
      customLists.value = (Array.isArray(data) ? data : []).map(normalizeCustomList)
    } catch {
      /* Ignore if custom lists table is not yet migrated */
    }
  }

  async function createCustomList(name: string, conversationIds: string[] = []) {
    busy.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('create_chat_custom_list', {
        p_name: name.trim(),
        p_conversation_ids: conversationIds,
      })
      const created = normalizeCustomList(raw)
      customLists.value = [...customLists.value.filter((l) => l.id !== created.id), created]
      if (conversationIds.length > 0) {
        const idSet = new Set(conversationIds)
        conversations.value = conversations.value.map((c) =>
          idSet.has(c.id) && !c.custom_list_ids.includes(created.id)
            ? { ...c, custom_list_ids: [...c.custom_list_ids, created.id] }
            : c,
        )
      }
      return { success: true, code: '', list: created }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code, list: null }
    } finally {
      busy.value = false
    }
  }

  async function deleteCustomList(listId: string) {
    busy.value = true
    error.value = ''
    try {
      await callRpc('delete_chat_custom_list', { p_list_id: listId })
      customLists.value = customLists.value.filter((l) => l.id !== listId)
      conversations.value = conversations.value.map((c) => ({
        ...c,
        custom_list_ids: c.custom_list_ids.filter((id) => id !== listId),
      }))
      if (filter.value === `list:${listId}`) {
        await loadConversations(searchQuery.value, 'all')
      }
      return { success: true, code: '' }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      busy.value = false
    }
  }

  async function toggleConversationInList(listId: string, conversationId: string) {
    error.value = ''
    try {
      const raw = await callRpc<{
        list_id: string
        conversation_id: string
        added: boolean
        conversation?: Record<string, unknown>
      }>('toggle_chat_conversation_in_list', {
        p_list_id: listId,
        p_conversation_id: conversationId,
      })
      const added = Boolean(raw?.added)
      customLists.value = customLists.value.map((l) => {
        if (l.id !== listId) return l
        const nextIds = added
          ? Array.from(new Set([...l.conversation_ids, conversationId]))
          : l.conversation_ids.filter((id) => id !== conversationId)
        return {
          ...l,
          conversation_ids: nextIds,
          conversation_count: nextIds.length,
        }
      })
      if (raw?.conversation) {
        const updatedConv = normalizeConversation(raw.conversation)
        if (filter.value === `list:${listId}` && !added) {
          conversations.value = conversations.value.filter((c) => c.id !== conversationId)
        } else {
          upsertConversation(updatedConv)
        }
      }
      return { success: true, code: '', added }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code, added: false }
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
    conversations,
    customLists,
    selectedConversationId,
    selectedConversation,
    messages,
    pinnedMessages,
    totalUnreadCount,
    filter,
    searchQuery,
    messageSearchQuery,
    pinnedOnly,
    busy,
    messagesBusy,
    sending,
    unavailable,
    error,
    loadConversations,
    loadCustomLists,
    createCustomList,
    deleteCustomList,
    toggleConversationInList,
    selectConversation,
    openDirectMessage,
    openTeamChat,
    loadMessages,
    sendMessage,
    editMessage,
    deleteMessage,
    toggleReaction,
    togglePinMessage,
    updateConversationState,
    clearConversation,
    deleteConversation,
    markRead,
    reset,
  }
})

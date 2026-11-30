import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from './auth'
import { validAvatarTone, type AvatarTone } from '@/lib/accountProfile'

export type ChatConversationKind = 'dm' | 'team'
export type ChatConversationFilter = 'all' | 'unread' | 'dm' | 'team'
export type ChatContextKind = 'none' | 'task' | 'resource' | 'focus_session'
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
  muted: boolean
  pinned: boolean
  created_at: string
}

export interface ChatMessage {
  id: string
  conversation_id: string
  sender_id: string
  sender_username: string | null
  sender_display_name: string
  sender_avatar_tone: AvatarTone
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
    muted: Boolean(raw.muted),
    pinned: Boolean(raw.pinned),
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

export const useChatStore = defineStore('chat', () => {
  const auth = useAuthStore()

  const conversations = ref<ChatConversation[]>([])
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

  function reset() {
    listGeneration++
    msgGeneration++
    conversations.value = []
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
      conversations.value[idx] = summary
    } else {
      conversations.value = [summary, ...conversations.value]
    }
  }

  async function loadConversations(
    search = searchQuery.value,
    filterVal: ChatConversationFilter = filter.value,
  ) {
    const uid = auth.user?.id
    if (!uid) {
      reset()
      return
    }
    searchQuery.value = search
    filter.value = filterVal
    const reqGen = ++listGeneration
    busy.value = true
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
      error.value = code
      if (code === 'CHAT_SETUP_REQUIRED') unavailable.value = true
    } finally {
      if (reqGen === listGeneration) busy.value = false
    }
  }

  async function loadMessages(conversationId: string, search = messageSearchQuery.value) {
    const uid = auth.user?.id
    if (!uid || !conversationId) return
    messageSearchQuery.value = search
    const reqGen = ++msgGeneration
    messagesBusy.value = true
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
      messages.value = (Array.isArray(data) ? data : []).map(normalizeMessage)
      const conv = conversations.value.find((c) => c.id === conversationId)
      if (conv) conv.unread_count = 0
      unavailable.value = false
    } catch (err) {
      if (reqGen !== msgGeneration || auth.user?.id !== uid) return
      const code = extractCode(err)
      error.value = code
      if (code === 'CHAT_SETUP_REQUIRED') unavailable.value = true
    } finally {
      if (reqGen === msgGeneration) messagesBusy.value = false
    }
  }

  async function selectConversation(conversationId: string) {
    selectedConversationId.value = conversationId
    messageSearchQuery.value = ''
    pinnedOnly.value = false
    await loadMessages(conversationId, '')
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
        messages.value = [...messages.value, msg]
      }
      await loadConversations(searchQuery.value, filter.value)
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
      await loadConversations(searchQuery.value, filter.value)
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
    try {
      await callRpc('delete_chat_message', { p_message_id: messageId })
      messages.value = messages.value.filter((m) => m.id !== messageId)
      await loadConversations(searchQuery.value, filter.value)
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
      return { success: true, code: '' }
    } catch (err) {
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    }
  }

  async function updateConversationState(
    conversationId: string,
    patch: { muted?: boolean; pinned?: boolean; topic?: string },
  ) {
    busy.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('update_chat_conversation_state', {
        p_conversation_id: conversationId,
        p_muted: patch.muted ?? null,
        p_pinned: patch.pinned ?? null,
        p_topic: patch.topic ?? null,
      })
      const updated = normalizeConversation(raw)
      upsertConversation(updated)
      await loadConversations(searchQuery.value, filter.value)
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
    try {
      await callRpc('mark_chat_conversation_read', { p_conversation_id: conversationId })
      const conv = conversations.value.find((c) => c.id === conversationId)
      if (conv) conv.unread_count = 0
    } catch {
      /* Ignore read marker sync failures while offline */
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
    conversations,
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
    markRead,
    reset,
  }
})

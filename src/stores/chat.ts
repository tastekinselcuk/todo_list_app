import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { recordChatQuality, resetChatQuality } from '@/lib/chatQuality'
import { useAuthStore } from './auth'
import { nativeChatOutboxPersistence, isDurableChatInput, CHAT_OUTBOX_TTL_MS, type DurableChatEntry } from '@/features/mobile/chatOutboxPersistence'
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
  can_send_message: boolean
  custom_list_ids: string[]
  created_at: string
}

export interface ChatMessage {
  id: string
  system_event?: 'member_joined'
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

export interface ChatOutboxEntry {
  key: string
  input: SendChatMessageInput
  state: 'queued' | 'sending' | 'failed'
  error: string
  createdAt?: number
  offlineQueued?: boolean
}

const PAGE_SIZE = 80
const compareMessages = (a: ChatMessage, b: ChatMessage) =>
  (Date.parse(a.created_at) - Date.parse(b.created_at) || 0) ||
  (((a.created_at.match(/\.(\d+)/)?.[1] || '').padEnd(6,'0')).localeCompare((b.created_at.match(/\.(\d+)/)?.[1] || '').padEnd(6,'0'))) ||
  (a.system_event ? 0 : 1) - (b.system_event ? 0 : 1) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
// Preserve the server timestamp's full microsecond precision in the cursor.
function cursorArgs(m?: ChatMessage) {
  return m ? { p_before_at: m.created_at, p_before_rank: m.system_event ? 0 : 1, p_before_id: m.id } : {}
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
  'SESSION_CHANGED',
  'INVALID_CLIENT_KEY',
  'CLIENT_KEY_CONFLICT',
  'INVALID_CURSOR',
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
    can_send_message: raw.can_send_message !== false && !Boolean(raw.is_peer_blocked),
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
    system_event: raw.system_event === 'member_joined' ? 'member_joined' : undefined,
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
  const hasOlderMessages = ref(false)
  const olderBusy = ref(false)
  const historySearchResults = ref<ChatMessage[]>([])
  const historySearchMore = ref(false)
  const historySearchBusy = ref(false)
  let historySearchGeneration = 0
  let historySearchTerm = ''

  const outbox = ref<ChatOutboxEntry[]>([])
  const outboxStorageError=ref('')
  const nativePersistence=nativeChatOutboxPersistence
  let nativeAccount=''
  const cancelingNativeEntries=new Set<string>()
  const nativeRevokedConversations=new Set<string>()
  let nativeSigningOut=false
  let nativeHydrated=false
  let nativeHydration:Promise<boolean>|undefined
  let nativeListAuthorized=new Set<string>()
  let nativeHistoryAuthorized=''
  let nativeListAt=0,nativeHistoryAt=0
  const nativeSession=()=>Boolean(auth.user?.id&&!nativeSigningOut&&!auth.nativeRecoveryPending&&auth.isAuthenticated!==false)
  const offline=()=>typeof navigator!=='undefined'&&navigator.onLine===false ||
    Boolean(nativePersistence&&typeof document!=='undefined'&&document.documentElement?.dataset.mobileNetwork==='offline')
  function durableRows(entries=outbox.value):DurableChatEntry[]{
    return entries.filter(e=>!cancelingNativeEntries.has(e.key)&&e.createdAt!==undefined&&isDurableChatInput(e.input)&&Date.now()-e.createdAt<CHAT_OUTBOX_TTL_MS).map(e=>({
      key:e.key,input:{conversationId:e.input.conversationId,body:e.input.body,replyToId:e.input.replyToId??null},
      state:e.state,error:e.error,createdAt:e.createdAt!,offlineQueued:e.offlineQueued===true
    }))
  }
  function nativeAuthorizationFresh(conversationId:string){
    return nativeSession()&&selectedConversationId.value===conversationId&&hasAuthorizedSnapshot.value&&
      nativeHistoryAuthorized===conversationId&&nativeListAuthorized.has(conversationId)&&
      Date.now()-nativeListAt<30000&&Date.now()-nativeHistoryAt<30000
  }
  async function hydrateNativeOutbox():Promise<boolean>{
    if(!nativePersistence)return true
    const uid=auth.user?.id,generation=sessionGeneration
    if(!uid||!nativeSession())return false
    if(nativeHydrated&&nativeAccount===uid)return !outboxStorageError.value
    if(nativeHydration&&nativeAccount===uid)return nativeHydration
    nativeAccount=uid
    nativeHydration=(async()=>{
      try{
        const entries=(await nativePersistence.read(uid)).filter(e=>!nativeRevokedConversations.has(e.input.conversationId))
        if(generation!==sessionGeneration||auth.user?.id!==uid||!nativeSession())return false
        // Persist quarantine/expiry before exposing any restored entry.
        await nativePersistence.write(uid,entries)
        if(generation!==sessionGeneration||auth.user?.id!==uid||!nativeSession())return false
        outbox.value=entries
        nativeHydrated=true;outboxStorageError.value=''
        return true
      }catch{
        if(generation===sessionGeneration&&auth.user?.id===uid){nativeHydrated=true;outboxStorageError.value='OUTBOX_STORAGE_UNAVAILABLE'}
        return false
      }finally{if(generation===sessionGeneration&&nativeAccount===uid)nativeHydration=undefined}
    })()
    return nativeHydration
  }
  async function persistNativeOutbox(entries=outbox.value):Promise<boolean>{
    if(!nativePersistence)return true
    const uid=auth.user?.id,generation=sessionGeneration
    if(!uid||!nativeSession()||!nativeHydrated||nativeAccount!==uid||outboxStorageError.value)return false
    try{await nativePersistence.write(uid,durableRows(entries));return generation===sessionGeneration&&auth.user?.id===uid&&nativeSession()}
    catch(err){
      if(generation===sessionGeneration&&auth.user?.id===uid&&String((err as Error)?.message)!=='OUTBOX_LIMIT')outboxStorageError.value='OUTBOX_STORAGE_UNAVAILABLE'
      return false
    }
  }
  function clearNativeAuthorization(){nativeListAuthorized.clear();nativeHistoryAuthorized='';nativeListAt=0;nativeHistoryAt=0}
  async function clearNativeOutboxForLogout(){
    if(!nativePersistence)return true
    const uid=auth.user?.id
    if(!uid)return true
    nativeSigningOut=true
    // Fence every in-flight read/send before the erase is queued. Even if
    // logout subsequently fails, no old continuation may restore this draft.
    sessionGeneration++;listGeneration++;msgGeneration++;sending.value=false
    hasAuthorizedSnapshot.value=false;stopRealtime();clearNativeAuthorization()
    outbox.value=[];cancelingNativeEntries.clear()
    nativeHydrated=false;nativeHydration=undefined
    let timeout:ReturnType<typeof setTimeout>|undefined
    try{
      await Promise.race([nativePersistence.clear(uid),new Promise<never>((_resolve,reject)=>{timeout=setTimeout(()=>reject(Error('OUTBOX_STORAGE_UNAVAILABLE')),4000)})])
      return true
    }catch{outboxStorageError.value='OUTBOX_STORAGE_UNAVAILABLE';return false}
    finally{clearTimeout(timeout)}
  }
  function resumeNativeOutboxAfterLogoutFailure(){
    nativeSigningOut=false
    nativeHydrated=false
    nativeHydration=undefined
    void hydrateNativeOutbox()
    ensureRealtime();requestVisibleSync()
  }
  function handleNativeSync(){
    if(!nativePersistence)return
    clearNativeAuthorization()
    if(!offline())handleWindowFocusSync()
  }
  const hasAuthorizedSnapshot = ref(false)
  const selectedOutbox = computed(() => hasAuthorizedSnapshot.value
    ? outbox.value.filter(e => e.input.conversationId === selectedConversationId.value) : [])

  const unavailable = ref(false)
  const error = ref('')
  let sessionGeneration = 0
  let viewActive = false
  let realtimeConnected = false
  let lastFallbackSync = 0
  const lastSeen = new Map<string, string>()
  let listGeneration = 0
  let msgGeneration = 0
  let deferHistorySync = false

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
    const uid = auth.user?.id
    const generation = sessionGeneration
    const { data, error: rpcError } = await supabase.rpc(name, args)
    if (!uid || auth.user?.id !== uid || generation !== sessionGeneration) throw new Error('SESSION_CHANGED')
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
    realtimeConnected = false
    if (windowListenersAttached && typeof window !== 'undefined') {
      window.removeEventListener('focus', handleWindowFocusSync)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('pomodolist:mobile-network', handleNativeSync)
      window.removeEventListener('pomodolist:mobile-resume', handleNativeSync)
      document?.removeEventListener?.('visibilitychange', handleVisibilitySync)
      windowListenersAttached = false
    }
  }

  function isViewVisible() {
    return viewActive && (typeof document === 'undefined' || document.visibilityState === 'visible') &&
      (typeof document === 'undefined' || typeof document.hasFocus !== 'function' || document.hasFocus())
  }

  function requestVisibleSync() {
    void loadConversations(searchQuery.value, filter.value, { silent: true })
    if (viewActive && selectedConversationId.value && !sending.value) {
      void loadMessages(selectedConversationId.value, messageSearchQuery.value, { silent: true })
    }
  }

  function scheduleSilentSync() {
    if (typeof setTimeout !== 'function') return
    if (syncDebounceTimer) return
    const generation = sessionGeneration
    syncDebounceTimer = setTimeout(() => {
      syncDebounceTimer = null
      if (generation !== sessionGeneration || !auth.user?.id) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      requestVisibleSync()
      dispatchChatDomEvent('social-realtime-poke')
    }, 180)
  }

  function handleOnline() {
    if(nativePersistence){handleNativeSync();return}
    handleWindowFocusSync()
    void flushQueued()
  }

  function handleWindowFocusSync() {
    if (!auth.user?.id || unavailable.value) return
    requestVisibleSync()
  }

  function handleVisibilitySync() {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      handleWindowFocusSync()
    }
  }

  function setViewActive(active: boolean) {
    viewActive = active
    if (active) handleWindowFocusSync()
    else {
      if(nativePersistence){nativeHistoryAuthorized='';nativeHistoryAt=0}
      // Never show cached private content on re-entry without authorization.
      msgGeneration++
      clearHistorySearch()
      lastSeen.clear()
      messages.value = []
      hasAuthorizedSnapshot.value = false
      hasOlderMessages.value = false
      olderBusy.value = false
      messagesBusy.value = false
    }
  }

  function purgeConversation(conversationId: string) {
    outbox.value = outbox.value.filter(e => e.input.conversationId !== conversationId)
    if(nativePersistence){nativeRevokedConversations.add(conversationId);nativeListAuthorized.delete(conversationId);void persistNativeOutbox()}
    messagesCache.delete(conversationId)
    lastSeen.delete(conversationId)
    conversations.value = conversations.value.filter(c => c.id !== conversationId)
    if (selectedConversationId.value === conversationId) {
      clearHistorySearch()
      selectedConversationId.value = null
      hasAuthorizedSnapshot.value = false
      hasOlderMessages.value = false
      olderBusy.value = false
      messagesBusy.value = false
      messages.value = []
      messageSearchQuery.value = ''
      pinnedOnly.value = false
    }
  }

  function ensureRealtime() {
    const uid = auth.user?.id
    if (!uid || typeof supabase.channel !== 'function') return
    if (realtimeChannel && realtimeUserId === uid) return

    stopRealtime()
    realtimeUserId = uid
    const generation = sessionGeneration
    // Server only: broadcast is an invalidation hint, never message data.
    const ch = supabase.channel(`chat-user-v2:${uid}`, { config: { private: true } })
    realtimeChannel = ch
    ch.on('broadcast', { event: 'changed' }, () => {
      if (realtimeChannel !== ch || auth.user?.id !== uid || generation !== sessionGeneration) return
      scheduleSilentSync()
    }).subscribe((status) => {
      if (realtimeChannel !== ch || auth.user?.id !== uid || generation !== sessionGeneration) return
      const connected = status === 'SUBSCRIBED'
      if (realtimeConnected && !connected) recordChatQuality('disconnect')
      if (!realtimeConnected && connected) recordChatQuality('reconnect')
      realtimeConnected = connected
      if (realtimeConnected) scheduleSilentSync()
    })

    if (!windowListenersAttached && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('focus', handleWindowFocusSync)
      window.addEventListener('online', handleOnline)
      if(nativePersistence){window.addEventListener('pomodolist:mobile-network', handleNativeSync);window.addEventListener('pomodolist:mobile-resume', handleNativeSync)}
      document?.addEventListener?.('visibilitychange', handleVisibilitySync)
      windowListenersAttached = true
    }

    if (!fallbackPollTimer && typeof setInterval === 'function') {
      fallbackPollTimer = setInterval(() => {
        if (!auth.user?.id || unavailable.value) return
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
        const now = Date.now()
        const interval = realtimeConnected || !viewActive ? 60_000 : 12_000
        if (now - lastFallbackSync < interval) return
        lastFallbackSync = now
        requestVisibleSync()
      }, 12_000)
    }
  }

  function reset(previousAccount?:string) {
    const erase=previousAccount||nativeAccount
    sessionGeneration++
    if(nativePersistence){nativeAccount='';nativeSigningOut=false;nativeHydrated=false;nativeHydration=undefined;cancelingNativeEntries.clear();nativeRevokedConversations.clear();clearNativeAuthorization();outboxStorageError.value='';if(erase){const generation=sessionGeneration;void nativePersistence.clear(erase).catch(()=>{if(generation===sessionGeneration)outboxStorageError.value='OUTBOX_STORAGE_UNAVAILABLE'})}}
    resetChatQuality()
    lastSeen.clear()
    lastFallbackSync = 0
    listGeneration++
    msgGeneration++
    stopRealtime()
    deferHistorySync=false
    messagesCache.clear()
    outbox.value = []
    clearHistorySearch()
    hasAuthorizedSnapshot.value = false
    hasOlderMessages.value = false
    olderBusy.value = false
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
    const generation=sessionGeneration
    ensureRealtime()
    if(nativePersistence&&!await hydrateNativeOutbox()) {if(!nativeSession())return}
    if(auth.user?.id!==uid||generation!==sessionGeneration)return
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
      if(nativePersistence){
        nativeListAt=Date.now()
        nativeListAuthorized=new Set(conversations.value.filter(c=>!c.is_peer_blocked&&c.can_send_message!==false).map(c=>c.id))
        const blocked=new Set(conversations.value.filter(c=>c.is_peer_blocked||c.can_send_message===false).map(c=>c.id))
        const next=outbox.value.filter(e=>!blocked.has(e.input.conversationId))
        if(next.length!==outbox.value.length){outbox.value=next;void persistNativeOutbox()}
        void flushQueued()
      }
      unavailable.value = false
    } catch (err) {
      if (reqGen !== listGeneration || auth.user?.id !== uid) return
      const code = extractCode(err)
      if (!options.silent) error.value = code
      if (code === 'CHAT_SETUP_REQUIRED') unavailable.value = true
    } finally {
      if (reqGen === listGeneration) busy.value = false
    }
  }

  async function fetchPage(conversationId: string, search: string, before?: ChatMessage) {
    const data = await callRpc<Array<Record<string, unknown>>>('list_chat_history_page', {
      p_conversation_id: conversationId, p_limit: PAGE_SIZE, p_search: search, ...cursorArgs(before),
    })
    return (Array.isArray(data) ? data : []).map(normalizeMessage)
  }

  async function loadMessages(
    conversationId: string, search = messageSearchQuery.value, options: { silent?: boolean } = {},
  ) {
    const uid = auth.user?.id
    if (!uid || !conversationId) return
    ensureRealtime()
    if (options.silent && olderBusy.value) {deferHistorySync=true;return}
    const sameSearch = search === messageSearchQuery.value
    const preserve = options.silent && sameSearch && hasAuthorizedSnapshot.value
    const previousOldest = preserve ? messages.value[0] : undefined
    const prevLastId = messages.value[messages.value.length - 1]?.id
    if (!preserve) {
      hasOlderMessages.value = false
      hasAuthorizedSnapshot.value = false
      olderBusy.value = false
    }
    messageSearchQuery.value = search
    const reqGen = ++msgGeneration
    const current = () => reqGen === msgGeneration && auth.user?.id === uid && selectedConversationId.value === conversationId
    if (!options.silent) messagesBusy.value = true
    error.value = ''
    const startedAt=Date.now()
    try {
      let latest = await fetchPage(conversationId, search)
      // Refresh the entire loaded window so edited/deleted rows disappear as well
      // as new ones arriving. Paging past a burst fills gaps without merging stale data.
      let page = latest
      let pages = 1
      while (current() && page.length === PAGE_SIZE && previousOldest &&
             compareMessages(latest[0]!,previousOldest)>0 && pages < 100) {
        const next = await fetchPage(conversationId,search,latest[0])
        if (!current()) return
        page = next
        latest = [...next,...latest]
        pages++
      }
      if (!current()) return
      const unique = new Map(latest.map(m => [m.id,m]))
      messages.value = Array.from(unique.values()).sort(compareMessages)
      hasOlderMessages.value = page.length === PAGE_SIZE
      hasAuthorizedSnapshot.value = true
      if(nativePersistence&&!search){nativeHistoryAuthorized=conversationId;nativeHistoryAt=Date.now();await hydrateNativeOutbox();if(!current())return}
      recordChatQuality('syncSucceeded',Date.now()-startedAt)
      if (!search) messagesCache.set(conversationId,messages.value)
      unavailable.value = false
      const newLastId = messages.value[messages.value.length - 1]?.id
      const lastMessageId = messages.value.slice().reverse().find(m => !m.system_event)?.id
      if (lastMessageId && !search && isViewVisible() && lastSeen.get(conversationId)!==lastMessageId) void markSeen(conversationId,lastMessageId)
      if (options.silent && newLastId && newLastId!==prevLastId) dispatchChatDomEvent('chat-realtime-message',{conversationId})
      void flushQueued()
    } catch (err) {
      if (!current()) return
      recordChatQuality('syncFailed')
      const code=extractCode(err)
      if(nativePersistence){nativeHistoryAuthorized='';nativeHistoryAt=0}
      if (code==='NOT_AUTHORIZED'||code==='AUTH_REQUIRED'||(err as {code?:string})?.code==='42501') {
        purgeConversation(conversationId);error.value=code
      } else if (!options.silent) error.value=code
      if (code==='CHAT_SETUP_REQUIRED') unavailable.value=true
    } finally {
      if (current()) messagesBusy.value=false
    }
  }

  async function loadOlderMessages() {
    const id=selectedConversationId.value, uid=auth.user?.id
    if (!id || !uid || !hasAuthorizedSnapshot.value || !hasOlderMessages.value || olderBusy.value || messagesBusy.value) return false
    const before=messages.value[0]
    if (!before) return false
    const generation=++msgGeneration
    const search=messageSearchQuery.value
    const current=()=>generation===msgGeneration && selectedConversationId.value===id && auth.user?.id===uid
    olderBusy.value=true
    try {
      const page=await fetchPage(id,search,before)
      if (!current()) return false
      messages.value=Array.from(new Map([...page,...messages.value].map(m=>[m.id,m])).values()).sort(compareMessages)
      hasOlderMessages.value=page.length===PAGE_SIZE
      if (!search) messagesCache.set(id,messages.value)
      return true
    } catch(err) {
      if (!current()) return false
      const code=extractCode(err)
      if (code==='NOT_AUTHORIZED'||code==='AUTH_REQUIRED'||(err as {code?:string})?.code==='42501') purgeConversation(id)
      error.value=code
      return false
    } finally {
      if(current()) {
        olderBusy.value=false
        if(deferHistorySync) {
          deferHistorySync=false
          void loadMessages(id,search,{silent:true})
        }
      }
    }
  }

  function clearHistorySearch() {
    historySearchGeneration++
    historySearchResults.value=[]
    historySearchMore.value=false
    historySearchBusy.value=false
    historySearchTerm=''
  }

  async function searchHistory(term:string, more=false) {
    const id=selectedConversationId.value,uid=auth.user?.id
    if(!id || !uid || !term.trim()) { clearHistorySearch();return }
    if(more && (historySearchBusy.value || term!==historySearchTerm || !historySearchMore.value)) return
    const generation=++historySearchGeneration
    const current=()=>generation===historySearchGeneration && selectedConversationId.value===id && auth.user?.id===uid
    if(!more) {historySearchResults.value=[];historySearchMore.value=false}
    historySearchTerm=term
    const before=more?historySearchResults.value[0]:undefined
    historySearchBusy.value=true
    try{
      const page=await fetchPage(id,term,before)
      if(!current())return
      historySearchResults.value=Array.from(new Map([...page,...historySearchResults.value].map(m=>[m.id,m])).values()).sort(compareMessages)
      historySearchMore.value=page.length===PAGE_SIZE
    }catch(err){
      if(!current())return
      const code=extractCode(err)
      if(code==='NOT_AUTHORIZED'||code==='AUTH_REQUIRED'||(err as {code?:string})?.code==='42501')purgeConversation(id)
      error.value=code
    }finally{if(current())historySearchBusy.value=false}
  }

  async function selectConversation(conversationId: string) {
    if (selectedConversationId.value !== conversationId) {
      clearHistorySearch()
      messages.value = []
      hasAuthorizedSnapshot.value = false
      hasOlderMessages.value = false
      olderBusy.value = false
      deferHistorySync=false
      lastSeen.delete(conversationId)
    }
    selectedConversationId.value = conversationId
    messageSearchQuery.value = ''
    pinnedOnly.value = false
    // Do not render cached messages for a new selection until access is verified.
    await loadMessages(conversationId, '')
  }

  async function openDirectMessage(targetUserId: string) {
    const generation = sessionGeneration
    busy.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('open_or_create_dm_conversation', {
        p_target_user_id: targetUserId,
      })
      const conv = normalizeConversation(raw)
      upsertConversation(conv)
      await selectConversation(conv.id)
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '', conversation: conv }
    } catch (err) {
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = extractCode(err)
      error.value = code
      if (code === 'CHAT_SETUP_REQUIRED') unavailable.value = true
      return { success: false, code, conversation: null }
    } finally {
      if (generation === sessionGeneration) busy.value = false
    }
  }

  async function openTeamChat(teamId: string) {
    const generation = sessionGeneration
    busy.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('open_or_create_team_conversation', {
        p_team_id: teamId,
      })
      const conv = normalizeConversation(raw)
      upsertConversation(conv)
      await selectConversation(conv.id)
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '', conversation: conv }
    } catch (err) {
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = extractCode(err)
      error.value = code
      if (code === 'CHAT_SETUP_REQUIRED') unavailable.value = true
      return { success: false, code, conversation: null }
    } finally {
      if (generation === sessionGeneration) busy.value = false
    }
  }

  function cancelQueued(key:string) {
    const entry=outbox.value.find(e=>e.key===key)
    if(!entry||entry.state==='sending'||cancelingNativeEntries.has(key))return
    if(!nativePersistence||entry.createdAt===undefined){outbox.value=outbox.value.filter(e=>e.key!==key);return}
    // A canceled queued message must not disappear from the UI before the
    // durable removal is acknowledged. It cannot auto-send while erasing.
    const generation=sessionGeneration
    entry.state='failed';entry.offlineQueued=false;cancelingNativeEntries.add(key)
    return persistNativeOutbox(outbox.value.filter(e=>e.key!==key)).then(saved=>{
      if(generation!==sessionGeneration)return
      cancelingNativeEntries.delete(key)
      if(saved)outbox.value=outbox.value.filter(e=>e.key!==key)
      else{entry.error='SAVE_FAILED';error.value='SAVE_FAILED'}
    })
  }
  function pruneNativeExpired(){
    if(!nativePersistence)return
    const next=outbox.value.filter(e=>e.createdAt===undefined||Date.now()-e.createdAt<CHAT_OUTBOX_TTL_MS)
    if(next.length!==outbox.value.length){outbox.value=next;void persistNativeOutbox()}
  }

  async function flushQueued() {
    if (sending.value || !auth.user?.id || offline()) return
    if(nativePersistence&&(!nativeSession()||!nativeHydrated||outboxStorageError.value))return
    // Automatically send only entries queued while explicitly offline; uncertain
    // failures require a deliberate retry with the same idempotency key.
    pruneNativeExpired()
    const entry=outbox.value.find(e=>e.state==='queued'&&(!nativePersistence||e.offlineQueued===true&&nativeAuthorizationFresh(e.input.conversationId)))
    if(entry) await attemptSend(entry)
  }

  async function retryQueued(key:string) {
    pruneNativeExpired()
    const entry=outbox.value.find(e=>e.key===key)
    if(entry && entry.state!=='sending' && !sending.value && !cancelingNativeEntries.has(key)) {
      if(nativePersistence){
        if(!nativeSession()||!nativeHydrated||outboxStorageError.value||!hasAuthorizedSnapshot.value||selectedConversationId.value!==entry.input.conversationId){error.value='NOT_AUTHORIZED';return}
        if(!offline()&&!nativeAuthorizationFresh(entry.input.conversationId)){
          // An explicit retry may request fresh scope, but cannot trigger a
          // stale queued automatic send while awaiting the permission read.
          entry.state='failed';entry.offlineQueued=false
          const generation=sessionGeneration
          try{
            const data=await callRpc<Array<Record<string,unknown>>>('list_chat_conversations',{p_search:'',p_filter:'all'})
            if(generation!==sessionGeneration)return
            const summaries=(Array.isArray(data)?data:[]).map(normalizeConversation)
            nativeListAuthorized=new Set(summaries.filter(c=>!c.is_peer_blocked&&c.can_send_message!==false).map(c=>c.id))
            nativeListAt=Date.now()
            if(!nativeListAuthorized.has(entry.input.conversationId)){await cancelQueued(key);error.value='NOT_AUTHORIZED';return}
          }catch{if(generation===sessionGeneration)error.value='NOT_AUTHORIZED';return}
          await loadMessages(entry.input.conversationId,'',{silent:true})
          if(generation!==sessionGeneration||!outbox.value.some(e=>e.key===key)||!nativeAuthorizationFresh(entry.input.conversationId)){error.value='NOT_AUTHORIZED';return}
        }
      }
      recordChatQuality('retry');await attemptSend(entry)
    }
  }

  async function sendMessage(input: SendChatMessageInput) {
    pruneNativeExpired()
    const conversation=conversations.value.find(c=>c.id===input.conversationId)
    if (!auth.user?.id||nativePersistence&&!nativeSession()) return {success:false,code:'AUTH_REQUIRED',message:null}
    if(nativePersistence){const uid=auth.user.id,generation=sessionGeneration;if(!await hydrateNativeOutbox()||uid!==auth.user?.id||generation!==sessionGeneration){return {success:false,code:'SAVE_FAILED',message:null}}}
    if (conversation?.kind==='dm' && (conversation.is_peer_blocked || conversation.can_send_message===false)) {
      return {success:false,code:'USER_BLOCKED',message:null}
    }
    if (outbox.value.length>=50 || sending.value) return {success:false,code:'RATE_LIMITED',message:null}
    if(nativePersistence&&offline()&&(!isDurableChatInput(input)||!hasAuthorizedSnapshot.value||selectedConversationId.value!==input.conversationId))return {success:false,code:'OFFLINE',message:null}
    const entry:ChatOutboxEntry={key:crypto.randomUUID(),input:{...input},state:'queued',error:'',...(nativePersistence&&isDurableChatInput(input)?{createdAt:Date.now(),offlineQueued:false}:{})}
    outbox.value=[...outbox.value,entry]
    return attemptSend(outbox.value.find(e=>e.key===entry.key)!,true)
  }

  async function attemptSend(entry:ChatOutboxEntry,newEntry=false):Promise<{success:boolean;code:string;message:ChatMessage|null;queued?:boolean}> {
    const input=entry.input
    const generation=sessionGeneration
    const current=()=>generation===sessionGeneration && outbox.value.some(e=>e.key===entry.key)
    const conversation=conversations.value.find(c=>c.id===input.conversationId)
    if (conversation?.kind==='dm' && (conversation.is_peer_blocked || conversation.can_send_message===false)) {
      if(nativePersistence){outbox.value=outbox.value.filter(e=>e.key!==entry.key);await persistNativeOutbox()}else cancelQueued(entry.key);return {success:false,code:'USER_BLOCKED',message:null}
    }
    if(nativePersistence&&!nativeSession())return {success:false,code:'AUTH_REQUIRED',message:null}
    if(offline()) {
      entry.state='queued'
      if(nativePersistence){
        if(entry.createdAt===undefined||!hasAuthorizedSnapshot.value||selectedConversationId.value!==input.conversationId){cancelQueued(entry.key);return {success:false,code:'OFFLINE',message:null}}
        entry.offlineQueued=true;sending.value=true
        const saved=await persistNativeOutbox()
        if(generation===sessionGeneration)sending.value=false
        if(!current())return {success:false,code:'SESSION_CHANGED',message:null}
        if(!saved){if(newEntry)outbox.value=outbox.value.filter(e=>e.key!==entry.key);else{entry.state='failed';entry.offlineQueued=false;entry.error='SAVE_FAILED'};return {success:false,code:'SAVE_FAILED',message:null,queued:!newEntry}}
      }
      return {success:false,code:'OFFLINE',message:null,queued:true}
    }
    sending.value=true;entry.state='sending';entry.error='';error.value=''
    if(nativePersistence&&entry.createdAt!==undefined){
      entry.offlineQueued=false
      if(!await persistNativeOutbox()){
        if(current()){if(newEntry)outbox.value=outbox.value.filter(e=>e.key!==entry.key);else{entry.state='failed';entry.error='SAVE_FAILED'};sending.value=false}
        return {success:false,code:'SAVE_FAILED',message:null,queued:!newEntry}
      }
      if(!current()||!nativeSession())return {success:false,code:'SESSION_CHANGED',message:null}
    }
    const startedAt=Date.now()
    try {
      const raw=await callRpc<Record<string,unknown>>('send_chat_message_reliable',{
        p_conversation_id:input.conversationId,p_client_key:entry.key,p_body:input.body,
        p_reply_to_id:input.replyToId||null,p_context_kind:input.contextKind||'none',
        p_context_id:input.contextId||null,p_context_title:input.contextTitle||'',p_context_module:input.contextModule||'',
      })
      if(!current()) return {success:false,code:'SESSION_CHANGED',message:null}
      const msg=normalizeMessage(raw)
      if(!msg.id || msg.conversation_id!==input.conversationId) throw Error('SAVE_FAILED')
      recordChatQuality('sendAccepted',Date.now()-startedAt)
      outbox.value=outbox.value.filter(e=>e.key!==entry.key)
      if(nativePersistence)await persistNativeOutbox()
      if(generation!==sessionGeneration)return {success:false,code:'SESSION_CHANGED',message:null}
      if(selectedConversationId.value===input.conversationId && hasAuthorizedSnapshot.value && !messageSearchQuery.value && !messages.value.some(m=>m.id===msg.id)) {
        messages.value=[...messages.value,msg].sort(compareMessages)
      }
      // Never increment preview counts after a replay: refresh authoritative summary.
      void loadConversations(searchQuery.value,filter.value,{silent:true})
      return {success:true,code:'',message:msg}
    } catch(err) {
      if(!current()) return {success:false,code:'SESSION_CHANGED',message:null}
      const code=extractCode(err)
      recordChatQuality('sendFailed')
      error.value=code
      if(code==='NOT_AUTHORIZED'||code==='AUTH_REQUIRED') {
        purgeConversation(input.conversationId)
      } else if(code==='USER_BLOCKED') {
        outbox.value=outbox.value.filter(e=>e.key!==entry.key)
        if(conversation?.kind==='dm') conversation.can_send_message=false
        void loadConversations(searchQuery.value,filter.value,{silent:true})
      } else if(code==='SAVE_FAILED'||code==='RATE_LIMITED') {
        entry.state='failed';entry.error=code;if(nativePersistence)entry.offlineQueued=false
        if(nativePersistence)await persistNativeOutbox()
        return {success:false,code,message:null,queued:true}
      } else {
        outbox.value=outbox.value.filter(e=>e.key!==entry.key)
        if(code==='CHAT_SETUP_REQUIRED') unavailable.value=true
      }
      return {success:false,code,message:null}
    } finally {
      if(generation===sessionGeneration){if(nativePersistence)await persistNativeOutbox();if(generation===sessionGeneration){sending.value=false;void flushQueued()}}
    }
  }

  async function editMessage(messageId: string, body: string) {
    const generation = sessionGeneration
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
      void loadConversations(searchQuery.value, filter.value, { silent: true })
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '' }
    } catch (err) {
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      if (generation === sessionGeneration) busy.value = false
    }
  }

  async function deleteMessage(messageId: string) {
    const generation = sessionGeneration
    busy.value = true
    error.value = ''
    const convId = messages.value.find((m) => m.id === messageId)?.conversation_id || selectedConversationId.value || ''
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
      }
      void loadConversations(searchQuery.value, filter.value, { silent: true })
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '' }
    } catch (err) {
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      if (generation === sessionGeneration) busy.value = false
    }
  }

  async function toggleReaction(messageId: string, emoji: ChatEmoji) {
    const generation = sessionGeneration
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
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '' }
    } catch (err) {
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    }
  }

  async function togglePinMessage(messageId: string) {
    const generation = sessionGeneration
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
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '' }
    } catch (err) {
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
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
    const generation = sessionGeneration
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
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '', conversation: updated }
    } catch (err) {
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = extractCode(err)
      error.value = code
      return { success: false, code, conversation: null }
    } finally {
      if (generation === sessionGeneration) busy.value = false
    }
  }

  async function clearConversation(conversationId: string) {
    const generation = sessionGeneration
    busy.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('clear_chat_conversation', {
        p_conversation_id: conversationId,
      })
      const updated = normalizeConversation(raw)
      outbox.value=outbox.value.filter(e=>e.input.conversationId!==conversationId)
      if(nativePersistence)await persistNativeOutbox()
      if(generation!==sessionGeneration)return {success:false,code:'SESSION_CHANGED'}
      hasOlderMessages.value=false
      olderBusy.value=false
      messagesCache.set(conversationId, [])
      lastSeen.delete(conversationId)
      if (selectedConversationId.value === conversationId) {
        msgGeneration++
        clearHistorySearch()
        messages.value = []
        messagesBusy.value = false
      }
      upsertConversation(updated)
      void loadConversations(searchQuery.value, filter.value, { silent: true })
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '' }
    } catch (err) {
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      if (generation === sessionGeneration) busy.value = false
    }
  }

  async function deleteConversation(conversationId: string) {
    const generation = sessionGeneration
    busy.value = true
    error.value = ''
    try {
      await callRpc('delete_chat_conversation', {
        p_conversation_id: conversationId,
      })
      outbox.value=outbox.value.filter(e=>e.input.conversationId!==conversationId)
      if(nativePersistence)await persistNativeOutbox()
      if(generation!==sessionGeneration)return {success:false,code:'SESSION_CHANGED'}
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
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '' }
    } catch (err) {
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      if (generation === sessionGeneration) busy.value = false
    }
  }

  async function markSeen(conversationId: string, lastMessageId: string) {
    const generation = sessionGeneration
    if (!isViewVisible() || selectedConversationId.value !== conversationId) return
    const conv = conversations.value.find(c => c.id === conversationId)
    if (conv?.is_peer_blocked) return
    const previous = lastSeen.get(conversationId)
    lastSeen.set(conversationId, lastMessageId)
    try {
      const result = await callRpc<{ unread_count?: number; marked_unread?: boolean }>('mark_chat_conversation_seen', {
        p_conversation_id: conversationId, p_message_id: lastMessageId,
      })
      if (generation !== sessionGeneration) return
      const current = conversations.value.find(c => c.id === conversationId)
      if (current) {
        current.unread_count = Number(result?.unread_count || 0)
        current.marked_unread = Boolean(result?.marked_unread)
      }
      dispatchChatDomEvent('social-realtime-poke')
    } catch (err) {
      if (generation !== sessionGeneration) return
      if (lastSeen.get(conversationId) === lastMessageId) {
        if (previous) lastSeen.set(conversationId, previous)
        else lastSeen.delete(conversationId)
      }
      if ((err as { code?: string })?.code === '42501' && extractCode(err) === 'NOT_AUTHORIZED') purgeConversation(conversationId)
    }
  }

  async function markRead(conversationId: string) {
    const generation = sessionGeneration
    try {
      await callRpc('mark_chat_conversation_read', { p_conversation_id: conversationId })
      if (generation !== sessionGeneration) return
      const conv = conversations.value.find((c) => c.id === conversationId)
      if (conv) {
        conv.unread_count = 0
        conv.marked_unread = false
      }
      dispatchChatDomEvent('social-realtime-poke')
    } catch (err) {
      if (generation === sessionGeneration && extractCode(err) === 'NOT_AUTHORIZED') purgeConversation(conversationId)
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
    const generation = sessionGeneration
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
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '', list: created }
    } catch (err) {
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = extractCode(err)
      error.value = code
      return { success: false, code, list: null }
    } finally {
      if (generation === sessionGeneration) busy.value = false
    }
  }

  async function deleteCustomList(listId: string) {
    const generation = sessionGeneration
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
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '' }
    } catch (err) {
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = extractCode(err)
      error.value = code
      return { success: false, code }
    } finally {
      if (generation === sessionGeneration) busy.value = false
    }
  }

  async function toggleConversationInList(listId: string, conversationId: string) {
    const generation = sessionGeneration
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
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '', added }
    } catch (err) {
      if (generation !== sessionGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const code = extractCode(err)
      error.value = code
      return { success: false, code, added: false }
    }
  }

  watch(
    () => auth.user?.id,
    (nextId, prevId) => {
      if (!nextId || nextId !== prevId) reset(prevId||undefined)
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
    setViewActive,
    totalUnreadCount,
    filter,
    searchQuery,
    messageSearchQuery,
    pinnedOnly,
    busy,
    messagesBusy,
    hasOlderMessages,
    olderBusy,
    selectedOutbox,
    outboxStorageError,
    clearNativeOutboxForLogout,
    resumeNativeOutboxAfterLogoutFailure,
    historySearchResults,
    historySearchMore,
    historySearchBusy,
    searchHistory,
    clearHistorySearch,
    loadOlderMessages,
    retryQueued,
    cancelQueued,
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

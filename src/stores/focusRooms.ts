import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from './auth'
import { validAvatarTone, type AvatarTone } from '@/lib/accountProfile'

export type FocusRoomStatus = 'idle' | 'focus' | 'break' | 'paused' | 'ended'

export interface FocusRoomMember {
  user_id: string
  role: 'host' | 'participant'
  username: string | null
  display_name: string
  avatar_tone: AvatarTone
  focus_label: string
  joined_at: string
}

export interface FocusRoomState {
  id: string
  host_id: string
  title: string
  visibility: 'invite_only' | 'link_only'
  invite_code: string | null
  max_participants: number
  focus_minutes: number
  break_minutes: number
  status: FocusRoomStatus
  paused_phase: 'focus' | 'break' | null
  phase_started_at: string | null
  phase_ends_at: string | null
  remaining_seconds_on_pause: number | null
  session_seq: number
  state_version: number
  server_now: string
  members: FocusRoomMember[]
  online_user_ids: string[]
}

function normalizeRoom(raw: Record<string, unknown> | null | undefined): FocusRoomState | null {
  if (!raw || typeof raw.id !== 'string') return null
  const membersRaw = Array.isArray(raw.members) ? raw.members : []
  return {
    id: raw.id,
    host_id: String(raw.host_id || ''),
    title: String(raw.title || ''),
    visibility: raw.visibility === 'link_only' ? 'link_only' : 'invite_only',
    invite_code: typeof raw.invite_code === 'string' ? raw.invite_code : null,
    max_participants: Number(raw.max_participants || 12),
    focus_minutes: Number(raw.focus_minutes || 25),
    break_minutes: Number(raw.break_minutes || 5),
    status: (['idle', 'focus', 'break', 'paused', 'ended'].includes(String(raw.status))
      ? raw.status
      : 'idle') as FocusRoomStatus,
    paused_phase: raw.paused_phase === 'focus' || raw.paused_phase === 'break' ? raw.paused_phase : null,
    phase_started_at: typeof raw.phase_started_at === 'string' ? raw.phase_started_at : null,
    phase_ends_at: typeof raw.phase_ends_at === 'string' ? raw.phase_ends_at : null,
    remaining_seconds_on_pause:
      typeof raw.remaining_seconds_on_pause === 'number' ? raw.remaining_seconds_on_pause : null,
    session_seq: Number(raw.session_seq || 0),
    state_version: Number(raw.state_version || 1),
    server_now: typeof raw.server_now === 'string' ? raw.server_now : new Date().toISOString(),
    online_user_ids: Array.isArray(raw.online_user_ids) ? raw.online_user_ids.filter((id): id is string => typeof id === 'string') : [],
    members: membersRaw.map((m: Record<string, unknown>) => ({
      user_id: String(m.user_id || ''),
      role: m.role === 'host' ? 'host' : 'participant',
      username: typeof m.username === 'string' ? m.username : null,
      display_name: typeof m.display_name === 'string' ? m.display_name : '',
      avatar_tone: validAvatarTone(m.avatar_tone),
      focus_label: typeof m.focus_label === 'string' ? m.focus_label : '',
      joined_at: typeof m.joined_at === 'string' ? m.joined_at : '',
    })),
  }
}

export const useFocusRoomsStore = defineStore('focusRooms', () => {
  const auth = useAuthStore()
  const dialogOpen = ref(false)
  const rooms = ref<FocusRoomState[]>([])
  const activeRoom = ref<FocusRoomState | null>(null)
  const onlineUserIds = ref<string[]>([])
  const busy = ref(false)
  const unavailable = ref(false)
  const error = ref('')

  // Clock offset (server_now - local_now) so countdown never drifts across devices
  const clockOffsetMs = ref(0)
  const nowTick = ref(Date.now())
  let tickTimer: ReturnType<typeof setInterval> | undefined
  let channel: RealtimeChannel | undefined
  let sessionGeneration = 0
  let roomGeneration = 0
  let refreshTimer: ReturnType<typeof setTimeout> | undefined
  let pollTimer: ReturnType<typeof setInterval> | undefined
  let refreshInFlight = false
  let refreshPending = false

  const isHost = computed(() => Boolean(activeRoom.value && auth.user?.id === activeRoom.value.host_id))

  const remainingSeconds = computed(() => {
    const r = activeRoom.value
    if (!r) return 0
    if (r.status === 'idle') return r.focus_minutes * 60
    if (r.status === 'paused') return Math.max(0, r.remaining_seconds_on_pause ?? r.focus_minutes * 60)
    if ((r.status === 'focus' || r.status === 'break') && r.phase_ends_at) {
      const endsMs = new Date(r.phase_ends_at).getTime()
      const estServerNow = nowTick.value + clockOffsetMs.value
      return Math.max(0, Math.ceil((endsMs - estServerNow) / 1000))
    }
    return 0
  })

  const formattedRemaining = computed(() => {
    const total = remainingSeconds.value
    const mins = Math.floor(total / 60)
    const secs = total % 60
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  })

  function applyRoomSnapshot(snapshot: FocusRoomState | null) {
    if (!snapshot) return
    if (activeRoom.value?.id === snapshot.id && snapshot.state_version < activeRoom.value.state_version) return
    onlineUserIds.value = snapshot.online_user_ids.filter(id => snapshot.members.some(member => member.user_id === id))
    const serverMs = new Date(snapshot.server_now).getTime()
    if (!Number.isNaN(serverMs)) {
      clockOffsetMs.value = serverMs - Date.now()
    }
    activeRoom.value = snapshot
    const idx = rooms.value.findIndex((item) => item.id === snapshot.id)
    if (snapshot.status === 'ended') {
      if (idx >= 0) rooms.value.splice(idx, 1)
    } else if (idx >= 0) {
      rooms.value[idx] = snapshot
    } else {
      rooms.value.unshift(snapshot)
    }
  }

  function startTicker() {
    if (tickTimer) return
    tickTimer = setInterval(() => {
      nowTick.value = Date.now()
    }, 500)
  }

  function stopTicker() {
    if (tickTimer) {
      clearInterval(tickTimer)
      tickTimer = undefined
    }
  }

  function unsubscribeRoom() {
    const old = channel
    channel = undefined
    if (old) void supabase.removeChannel(old)
    if (refreshTimer) clearTimeout(refreshTimer)
    if (pollTimer) clearInterval(pollTimer)
    refreshTimer = undefined
    pollTimer = undefined
    refreshPending = false
    onlineUserIds.value = []
  }

  function scheduleRoomRefresh() {
    if (refreshTimer) return
    const session = sessionGeneration
    const rev = roomGeneration
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined
      if (session !== sessionGeneration || rev !== roomGeneration) return
      if (refreshInFlight) { refreshPending = true; return }
      void refreshActiveRoom()
    }, 150)
  }

  function subscribeRoom(roomId: string) {
    unsubscribeRoom()
    const uid = auth.user?.id
    if (!uid) return
    startTicker()
    const session = sessionGeneration
    const rev = roomGeneration
    const ch = supabase.channel(`focus-user-v2:${uid}`, { config: { private: true } })
    channel = ch
    ch.on('broadcast', { event: 'changed' }, () => {
      if (channel !== ch || auth.user?.id !== uid || session !== sessionGeneration || rev !== roomGeneration || activeRoom.value?.id !== roomId) return
      scheduleRoomRefresh()
    }).subscribe(status => {
      if (channel !== ch || auth.user?.id !== uid || session !== sessionGeneration || rev !== roomGeneration) return
      if (status === 'SUBSCRIBED') scheduleRoomRefresh()
      else onlineUserIds.value = []
    })
    // Lease expiry and missed signals are resolved through an authorized snapshot.
    pollTimer = setInterval(() => {
      if (session !== sessionGeneration || rev !== roomGeneration || activeRoom.value?.id !== roomId) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') { onlineUserIds.value = []; return }
      scheduleRoomRefresh()
    }, 15_000)
  }

  async function callRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const uid = auth.user?.id
    const session = sessionGeneration
    const { data, error: rpcError } = await supabase.rpc(name, args)
    if (!uid || auth.user?.id !== uid || session !== sessionGeneration) throw new Error('SESSION_CHANGED')
    if (rpcError) throw rpcError
    return data as T
  }

  function extractCode(err: unknown): string {
    const raw = err as { code?: string; message?: string } | null
    if (raw?.code === 'PGRST202' || raw?.code === '42883') return 'FOCUS_ROOM_SETUP_REQUIRED'
    return String(raw?.message || 'SAVE_FAILED')
  }

  async function loadRooms() {
    const session = sessionGeneration
    const rev = roomGeneration
    if (!auth.user?.id) return
    busy.value = true
    error.value = ''
    try {
      const list = await callRpc<Array<Record<string, unknown>>>('list_my_focus_rooms')
      if (session !== sessionGeneration || rev !== roomGeneration) return
      rooms.value = (Array.isArray(list) ? list : [])
        .map((item) => normalizeRoom(item))
        .filter((item): item is FocusRoomState => Boolean(item))
      unavailable.value = false
    } catch (err) {
      if (session !== sessionGeneration || rev !== roomGeneration) return
      const code = extractCode(err)
      error.value = code
      if (code === 'FOCUS_ROOM_SETUP_REQUIRED') unavailable.value = true
    } finally {
      if (session === sessionGeneration && rev === roomGeneration) busy.value = false
    }
  }

  async function openRoom(roomId: string) {
    const session = sessionGeneration
    const rev = ++roomGeneration
    unsubscribeRoom()
    activeRoom.value = null
    busy.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('get_focus_room', { p_room_id: roomId })
      if (session !== sessionGeneration || rev !== roomGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const snap = normalizeRoom(raw)
      if (snap) {
        applyRoomSnapshot(snap)
        subscribeRoom(snap.id)
      }
      return { success: true }
    } catch (err) {
      if (session !== sessionGeneration || rev !== roomGeneration) return { success: false, code: 'SESSION_CHANGED' }
      error.value = extractCode(err)
      return { success: false, code: error.value }
    } finally {
      if (session === sessionGeneration && rev === roomGeneration) busy.value = false
    }
  }

  async function refreshActiveRoom() {
    const rid = activeRoom.value?.id
    const rev = roomGeneration
    const session = sessionGeneration
    if (!rid) return
    if (refreshInFlight) { refreshPending = true; return }
    refreshInFlight = true
    try {
      const raw = await callRpc<Record<string, unknown>>('get_focus_room', { p_room_id: rid })
      if (rev !== roomGeneration || session !== sessionGeneration || activeRoom.value?.id !== rid) return
      const snap = normalizeRoom(raw)
      if (!snap) return
      applyRoomSnapshot(snap)
      if (snap.status === 'ended') {
        activeRoom.value = null
        unsubscribeRoom()
        stopTicker()
      }
    } catch (err) {
      if (rev !== roomGeneration || session !== sessionGeneration) return
      onlineUserIds.value = []
      if ((err as { code?: string })?.code === '42501') {
        rooms.value = rooms.value.filter(item => item.id !== rid)
        activeRoom.value = null
        roomGeneration++
        unsubscribeRoom()
        stopTicker()
        error.value = extractCode(err)
      }
    } finally {
      if (session === sessionGeneration) {
        refreshInFlight = false
        if (refreshPending) { refreshPending = false; scheduleRoomRefresh() }
      }
    }
  }

  async function createRoom(title: string, focusMinutes = 25, breakMinutes = 5, visibility: 'invite_only' | 'link_only' = 'link_only') {
    const session = sessionGeneration
    const rev = ++roomGeneration
    unsubscribeRoom()
    activeRoom.value = null
    busy.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('create_focus_room', {
        p_title: title,
        p_focus_minutes: focusMinutes,
        p_break_minutes: breakMinutes,
        p_visibility: visibility,
      })
      if (session !== sessionGeneration || rev !== roomGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const snap = normalizeRoom(raw)
      if (snap) {
        applyRoomSnapshot(snap)
        subscribeRoom(snap.id)
      }
      return { success: true, room: snap }
    } catch (err) {
      if (session !== sessionGeneration || rev !== roomGeneration) return { success: false, code: 'SESSION_CHANGED' }
      error.value = extractCode(err)
      if (error.value === 'FOCUS_ROOM_SETUP_REQUIRED') unavailable.value = true
      return { success: false, code: error.value }
    } finally {
      if (session === sessionGeneration && rev === roomGeneration) busy.value = false
    }
  }

  async function joinByCode(code: string) {
    const session = sessionGeneration
    const rev = ++roomGeneration
    unsubscribeRoom()
    activeRoom.value = null
    busy.value = true
    error.value = ''
    try {
      const raw = await callRpc<Record<string, unknown>>('join_focus_room_by_code', { p_code: code })
      if (session !== sessionGeneration || rev !== roomGeneration) return { success: false, code: 'SESSION_CHANGED' }
      const snap = normalizeRoom(raw)
      if (snap) {
        applyRoomSnapshot(snap)
        subscribeRoom(snap.id)
      }
      return { success: true, room: snap }
    } catch (err) {
      if (session !== sessionGeneration || rev !== roomGeneration) return { success: false, code: 'SESSION_CHANGED' }
      error.value = extractCode(err)
      return { success: false, code: error.value }
    } finally {
      if (session === sessionGeneration && rev === roomGeneration) busy.value = false
    }
  }

  async function inviteUser(recipientId: string) {
    const session = sessionGeneration
    const rev = roomGeneration
    if (!activeRoom.value) return { success: false, code: 'ROOM_NOT_FOUND' }
    busy.value = true
    error.value = ''
    try {
      await callRpc('invite_user_to_focus_room', { p_room_id: activeRoom.value.id, p_recipient_id: recipientId })
      if (session !== sessionGeneration || rev !== roomGeneration) return { success: false, code: 'SESSION_CHANGED' }
      return { success: true, code: '' }
    } catch (err) {
      if (session !== sessionGeneration || rev !== roomGeneration) return { success: false, code: 'SESSION_CHANGED' }
      error.value = extractCode(err)
      return { success: false, code: error.value }
    } finally {
      if (session === sessionGeneration && rev === roomGeneration) busy.value = false
    }
  }

  async function control(action: 'start_focus' | 'start_break' | 'pause' | 'resume' | 'reset' | 'end') {
    const session = sessionGeneration
    const rev = roomGeneration
    if (!activeRoom.value) return { success: false }
    busy.value = true
    error.value = ''
    try {
      const rid = activeRoom.value.id
      const raw = await callRpc<Record<string, unknown>>('control_focus_room', {
        p_room_id: rid,
        p_action: action,
      })
      if (session !== sessionGeneration || rev !== roomGeneration || activeRoom.value?.id !== rid) return { success: false, code: 'SESSION_CHANGED' }
      const snap = normalizeRoom(raw)
      applyRoomSnapshot(snap)
      if (action === 'end') {
        unsubscribeRoom()
        stopTicker()
        activeRoom.value = null
      }
      return { success: true }
    } catch (err) {
      if (session !== sessionGeneration || rev !== roomGeneration) return { success: false, code: 'SESSION_CHANGED' }
      error.value = extractCode(err)
      return { success: false, code: error.value }
    } finally {
      if (session === sessionGeneration && rev === roomGeneration) busy.value = false
    }
  }

  async function updateLabel(label: string) {
    const session = sessionGeneration
    const rev = roomGeneration
    if (!activeRoom.value) return
    try {
      const rid = activeRoom.value.id
      const raw = await callRpc<Record<string, unknown>>('update_focus_room_label', {
        p_room_id: rid,
        p_label: label,
      })
      if (session !== sessionGeneration || rev !== roomGeneration || activeRoom.value?.id !== rid) return
      applyRoomSnapshot(normalizeRoom(raw))
    } catch {
      /* Ignore transient error. */
    }
  }

  async function leaveActiveRoom() {
    const session = sessionGeneration
    const rev = roomGeneration
    if (!activeRoom.value) return
    const rid = activeRoom.value.id
    busy.value = true
    try {
      await callRpc('leave_focus_room', { p_room_id: rid })
      if (session !== sessionGeneration || rev !== roomGeneration) return
      rooms.value = rooms.value.filter((item) => item.id !== rid)
      activeRoom.value = null
      unsubscribeRoom()
      stopTicker()
    } finally {
      if (session === sessionGeneration && rev === roomGeneration) busy.value = false
    }
  }

  function resetAll() {
    sessionGeneration++
    roomGeneration++
    refreshInFlight = false
    refreshPending = false
    busy.value = false
    unsubscribeRoom()
    stopTicker()
    rooms.value = []
    activeRoom.value = null
    dialogOpen.value = false
    unavailable.value = false
    error.value = ''
  }

  watch(
    () => auth.user?.id,
    (nextId, prevId) => {
      if (!nextId || nextId !== prevId) resetAll()
    },
    { flush: 'sync' },
  )

  return {
    dialogOpen,
    rooms,
    activeRoom,
    onlineUserIds,
    busy,
    unavailable,
    error,
    isHost,
    remainingSeconds,
    formattedRemaining,
    loadRooms,
    openRoom,
    refreshActiveRoom,
    createRoom,
    joinByCode,
    inviteUser,
    control,
    updateLabel,
    leaveActiveRoom,
    resetAll,
  }
})

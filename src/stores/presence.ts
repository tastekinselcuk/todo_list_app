import { ref } from 'vue'
import { defineStore } from 'pinia'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from './auth'

// Presence is a short-lived server lease, never client-broadcast identity.
export const usePresenceStore = defineStore('presence', () => {
  const auth = useAuthStore()
  const onlineUserIds = ref<Set<string>>(new Set())
  const connected = ref(false)
  let activeUserId = ''
  let leaseId = ''
  let generation = 0
  let targetGeneration = 0
  let timer: ReturnType<typeof setInterval> | undefined
  let refreshTimer: ReturnType<typeof setTimeout> | undefined
  let expiryTimer: ReturnType<typeof setTimeout> | undefined
  const targets = new Map<string, string[]>()

  const isVisible = () => typeof document === 'undefined' || document.visibilityState === 'visible'
  const isCurrent = (uid: string, gen: number) => auth.user?.id === uid && activeUserId === uid && generation === gen

  function clearStatus() {
    onlineUserIds.value = new Set()
    connected.value = false
    if (expiryTimer) clearTimeout(expiryTimer)
    expiryTimer = undefined
  }

  async function refresh() {
    const uid = activeUserId
    const gen = generation
    const tg = targetGeneration
    if (!uid || !isCurrent(uid, gen) || !isVisible()) return
    const ids = [...new Set([...targets.values()].flat())].filter(id => id && id !== uid).slice(0, 100)
    if (!ids.length) {
      onlineUserIds.value = new Set()
      return
    }
    try {
      const { data, error } = await supabase.rpc('visible_online_user_ids', { p_user_ids: ids })
      if (!isCurrent(uid, gen) || tg !== targetGeneration) return
      if (error) { clearStatus(); return }
      connected.value = true
      const allowed = new Set(ids)
      onlineUserIds.value = new Set((Array.isArray(data) ? data : []).filter((id): id is string => typeof id === 'string' && allowed.has(id)))
      if (expiryTimer) clearTimeout(expiryTimer)
      expiryTimer = setTimeout(() => { if (isCurrent(uid, gen)) clearStatus() }, 45_000)
    } catch {
      if (isCurrent(uid, gen)) clearStatus()
    }
  }

  function setTargets(source: string, ids: string[]) {
    const next = [...new Set(ids.filter(Boolean))].slice(0, 100)
    if ((targets.get(source) || []).join(',') === next.join(',')) return
    if (next.length) targets.set(source, next)
    else targets.delete(source)
    targetGeneration++
    // Remove old results immediately; no carryover across viewers or pages.
    onlineUserIds.value = new Set()
    if (refreshTimer) clearTimeout(refreshTimer)
    refreshTimer = setTimeout(() => { refreshTimer = undefined; void refresh() }, 150)
  }

  async function pulse() {
    const uid = activeUserId
    const gen = generation
    if (!uid || !leaseId || !isCurrent(uid, gen) || !isVisible()) return
    try {
      const { error } = await supabase.rpc('heartbeat_my_online_presence', { p_lease_id: leaseId })
      if (!isCurrent(uid, gen)) return
      if (error) { clearStatus(); return }
      connected.value = true
      await refresh()
    } catch {
      if (isCurrent(uid, gen)) clearStatus()
    }
  }

  function isOnline(userId?: string | null): boolean {
    return Boolean(userId && connected.value && (userId === activeUserId || onlineUserIds.value.has(userId)))
  }

  function onVisibility() {
    if (isVisible()) void pulse()
    else clearStatus()
  }

  function stop() {
    const previousUid = activeUserId
    const previousLease = leaseId
    generation++
    targetGeneration++
    activeUserId = ''
    leaseId = ''
    targets.clear()
    if (timer) clearInterval(timer)
    if (refreshTimer) clearTimeout(refreshTimer)
    timer = undefined
    refreshTimer = undefined
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    clearStatus()
    // A stale session must not use a new account's credential to touch its old lease.
    if (previousLease && auth.user?.id === previousUid) {
      void Promise.resolve(supabase.rpc('drop_my_online_presence', { p_lease_id: previousLease })).catch(() => {})
    }
  }

  function start(userId: string) {
    if (!userId || auth.user?.id !== userId || typeof supabase?.rpc !== 'function') return
    if (activeUserId === userId && leaseId) return
    stop()
    if (typeof crypto === 'undefined' || typeof crypto.randomUUID !== 'function') return
    activeUserId = userId
    leaseId = crypto.randomUUID()
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
    void pulse()
    timer = setInterval(() => { void pulse() }, 30_000)
  }

  return { onlineUserIds, connected, isOnline, setTargets, start, stop }
})

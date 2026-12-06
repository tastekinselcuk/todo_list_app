import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from './auth'

export const usePresenceStore = defineStore('presence', () => {
  const auth = useAuthStore()
  const onlineUserIds = ref<Set<string>>(new Set())
  const connected = ref(false)
  let channel: RealtimeChannel | null = null
  let activeUserId = ''

  function syncFromChannel() {
    if (!channel) return
    const next = new Set<string>()
    const state = channel.presenceState() as Record<string, Array<{ user_id?: string }>>
    for (const [key, entries] of Object.entries(state)) {
      if (key) next.add(key)
      if (Array.isArray(entries)) {
        for (const entry of entries) {
          if (typeof entry?.user_id === 'string' && entry.user_id) next.add(entry.user_id)
        }
      }
    }
    onlineUserIds.value = next
  }

  function isOnline(userId?: string | null): boolean {
    if (!userId) return false
    if (auth.user?.id && userId === auth.user.id) return true
    return onlineUserIds.value.has(userId)
  }

  function stop() {
    const old = channel
    channel = null
    activeUserId = ''
    connected.value = false
    onlineUserIds.value = new Set()
    if (old && typeof supabase?.removeChannel === 'function') {
      void old.untrack?.().catch(() => {})
      void supabase.removeChannel(old)
    }
  }

  function start(userId: string) {
    if (!userId || typeof supabase?.channel !== 'function') return
    if (channel && activeUserId === userId) return
    stop()
    activeUserId = userId

    const nextChannel = supabase.channel('app:online-presence', {
      config: { presence: { key: userId } },
    })

    nextChannel
      .on('presence', { event: 'sync' }, () => {
        if (channel === nextChannel) syncFromChannel()
      })
      .on('presence', { event: 'join' }, () => {
        if (channel === nextChannel) syncFromChannel()
      })
      .on('presence', { event: 'leave' }, () => {
        if (channel === nextChannel) syncFromChannel()
      })
      .subscribe(async (status) => {
        if (channel !== nextChannel) return
        if (status === 'SUBSCRIBED') {
          connected.value = true
          try {
            await nextChannel.track({ user_id: userId, online_at: new Date().toISOString() })
          } catch {
            // Presence tracking degrades gracefully if offline.
          }
          syncFromChannel()
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          connected.value = false
        }
      })

    channel = nextChannel
  }

  return {
    onlineUserIds,
    connected,
    isOnline,
    start,
    stop,
  }
})

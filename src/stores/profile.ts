import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from './auth'
import { isValidAvatarUrl, validAvatarTone, validAvatarUrl, type AvatarTone } from '@/lib/accountProfile'
import { normalizeUsername, profileErrorCode, validateUsername } from '@/lib/username'

export type Discoverability = 'everyone' | 'exact_only' | 'nobody'
export type InvitePolicy = 'everyone' | 'connections_only' | 'nobody'

export interface UserProfile {
  id: string
  username: string | null
  display_name: string
  avatar_tone: AvatarTone
  avatar_url: string
  bio: string
  username_changed_at: string | null
  can_change_username_at: string | null
  discoverability: Discoverability
  allow_invites_from: InvitePolicy
  show_focus_status: boolean
  updated_at: string | null
}

export interface ProfileSearchHit {
  id: string
  username: string
  display_name: string
  avatar_tone: AvatarTone
  avatar_url: string
}

export interface BlockedUserEntry {
  id: string
  username: string | null
  display_name: string
  avatar_tone: AvatarTone
  avatar_url: string
  blocked_at: string
}

export interface UsernameAvailabilityResult {
  available: boolean
  normalized: string
  reason: 'INVALID_FORMAT' | 'RESERVED' | 'TAKEN' | 'RECENTLY_RESERVED' | 'UNCHANGED' | 'RATE_LIMITED' | 'PROFILE_SETUP_REQUIRED' | 'PROFILE_SAVE_FAILED' | null
}

function normalizeProfile(raw: Record<string, unknown> | null | undefined): UserProfile | null {
  if (!raw || typeof raw.id !== 'string') return null
  const discoverability = (['everyone', 'exact_only', 'nobody'].includes(String(raw.discoverability))
    ? raw.discoverability
    : 'everyone') as Discoverability
  const allowInvitesFrom = (['everyone', 'connections_only', 'nobody'].includes(String(raw.allow_invites_from))
    ? raw.allow_invites_from
    : 'everyone') as InvitePolicy
  return {
    id: raw.id,
    username: typeof raw.username === 'string' && raw.username ? raw.username : null,
    display_name: typeof raw.display_name === 'string' ? raw.display_name : '',
    avatar_tone: validAvatarTone(raw.avatar_tone),
    avatar_url: validAvatarUrl(raw.avatar_url),
    bio: typeof raw.bio === 'string' ? raw.bio : '',
    username_changed_at: typeof raw.username_changed_at === 'string' ? raw.username_changed_at : null,
    can_change_username_at: typeof raw.can_change_username_at === 'string' ? raw.can_change_username_at : null,
    discoverability,
    allow_invites_from: allowInvitesFrom,
    show_focus_status: raw.show_focus_status !== false,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : null,
  }
}

export const useProfileStore = defineStore('profile', () => {
  const auth = useAuthStore()
  const profile = ref<UserProfile | null>(null)
  const blockedUsers = ref<BlockedUserEntry[]>([])
  const loaded = ref(false)
  const loading = ref(false)
  const saving = ref(false)
  const unavailable = ref(false)
  const error = ref('')
  let generation = 0

  const hasUsername = computed(() => Boolean(profile.value?.username))
  const isUsernameInCooldown = computed(() => {
    const nextAllowed = profile.value?.can_change_username_at
    if (!profile.value?.username || !nextAllowed) return false
    const ts = new Date(nextAllowed).getTime()
    return !Number.isNaN(ts) && ts > Date.now()
  })

  function reset() {
    generation++
    profile.value = null
    blockedUsers.value = []
    loaded.value = false
    loading.value = false
    saving.value = false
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
      return null
    }
    if (loading.value || (loaded.value && !force && profile.value?.id === uid)) {
      return profile.value
    }
    const reqGen = ++generation
    loading.value = true
    error.value = ''
    try {
      const data = await callRpc<Record<string, unknown>>('get_my_profile')
      if (reqGen !== generation || auth.user?.id !== uid) return null
      profile.value = normalizeProfile(data)
      unavailable.value = false
      loaded.value = true
      return profile.value
    } catch (err) {
      if (reqGen !== generation || auth.user?.id !== uid) return null
      const code = profileErrorCode(err)
      error.value = code
      if (code === 'PROFILE_SETUP_REQUIRED') unavailable.value = true
      loaded.value = true
      return null
    } finally {
      if (reqGen === generation) loading.value = false
    }
  }

  async function checkUsername(candidate: string): Promise<UsernameAvailabilityResult> {
    const local = validateUsername(candidate)
    if (!local.valid) {
      return { available: false, normalized: local.normalized, reason: 'INVALID_FORMAT' }
    }
    if (profile.value?.username === local.normalized) {
      return { available: false, normalized: local.normalized, reason: 'UNCHANGED' }
    }
    try {
      const result = await callRpc<UsernameAvailabilityResult>('check_username_availability', {
        candidate: local.normalized,
      })
      unavailable.value = false
      return {
        available: Boolean(result?.available),
        normalized: result?.normalized || local.normalized,
        reason: (result?.reason as UsernameAvailabilityResult['reason']) || null,
      }
    } catch (err) {
      const code = profileErrorCode(err)
      if (code === 'PROFILE_SETUP_REQUIRED') unavailable.value = true
      return {
        available: false,
        normalized: local.normalized,
        reason: code === 'RATE_LIMITED' || code === 'PROFILE_SETUP_REQUIRED' ? code : 'PROFILE_SAVE_FAILED',
      }
    }
  }

  async function claimUsername(candidate: string): Promise<{ success: boolean; code: string }> {
    const uid = auth.user?.id
    if (!uid || saving.value) return { success: false, code: 'PROFILE_ACCESS_DENIED' }
    const local = validateUsername(candidate)
    if (!local.valid) return { success: false, code: 'INVALID_USERNAME' }
    const reqGen = ++generation
    saving.value = true
    error.value = ''
    try {
      const data = await callRpc<Record<string, unknown>>('claim_or_update_username', {
        new_username: local.normalized,
      })
      if (reqGen !== generation || auth.user?.id !== uid) return { success: false, code: 'SESSION_CHANGED' }
      profile.value = normalizeProfile(data)
      unavailable.value = false
      loaded.value = true
      return { success: true, code: '' }
    } catch (err) {
      const code = profileErrorCode(err)
      if (reqGen === generation) {
        error.value = code
        if (code === 'PROFILE_SETUP_REQUIRED') unavailable.value = true
      }
      return { success: false, code }
    } finally {
      if (reqGen === generation) saving.value = false
    }
  }

  async function syncProfileMetadata(displayName: string, avatarTone: AvatarTone, bio?: string, avatarUrl?: string) {
    const uid = auth.user?.id
    if (!uid) return { success: false, code: 'PROFILE_ACCESS_DENIED' }
    if (unavailable.value) {
      await load(true)
      if (unavailable.value) return { success: false, code: 'PROFILE_SETUP_REQUIRED' }
    }
    if (avatarUrl !== undefined && !isValidAvatarUrl(avatarUrl)) {
      return { success: false, code: 'INVALID_AVATAR_URL' }
    }
    try {
      const data = await callRpc<Record<string, unknown>>('update_my_profile', {
        p_display_name: displayName.trim(),
        p_avatar_tone: validAvatarTone(avatarTone),
        p_bio: bio ?? null,
        ...(avatarUrl !== undefined ? { p_avatar_url: validAvatarUrl(avatarUrl) } : {}),
      })
      if (auth.user?.id === uid) {
        profile.value = normalizeProfile(data)
        loaded.value = true
      }
      return { success: true, code: '' }
    } catch (err) {
      const code = profileErrorCode(err)
      if (code === 'PROFILE_SETUP_REQUIRED') unavailable.value = true
      return { success: false, code }
    }
  }

  async function updateSocialSettings(settings: {
    discoverability: Discoverability
    allow_invites_from: InvitePolicy
    show_focus_status: boolean
  }): Promise<{ success: boolean; code: string }> {
    const uid = auth.user?.id
    if (!uid || saving.value) return { success: false, code: 'PROFILE_ACCESS_DENIED' }
    const reqGen = ++generation
    saving.value = true
    error.value = ''
    try {
      const data = await callRpc<Record<string, unknown>>('update_social_settings', {
        p_discoverability: settings.discoverability,
        p_allow_invites_from: settings.allow_invites_from,
        p_show_focus_status: settings.show_focus_status,
      })
      if (reqGen !== generation || auth.user?.id !== uid) return { success: false, code: 'SESSION_CHANGED' }
      profile.value = normalizeProfile(data)
      return { success: true, code: '' }
    } catch (err) {
      const code = profileErrorCode(err)
      if (reqGen === generation) {
        error.value = code
        if (code === 'PROFILE_SETUP_REQUIRED') unavailable.value = true
      }
      return { success: false, code }
    } finally {
      if (reqGen === generation) saving.value = false
    }
  }

  async function searchProfiles(query: string, limit = 8): Promise<{ hits: ProfileSearchHit[]; error: string }> {
    const norm = normalizeUsername(query)
    if (norm.length < 2) return { hits: [], error: '' }
    try {
      const rows = await callRpc<Array<Record<string, unknown>>>('search_profiles', {
        p_query: norm,
        p_limit: limit,
      })
      unavailable.value = false
      const hits: ProfileSearchHit[] = (Array.isArray(rows) ? rows : [])
        .filter((item) => typeof item.id === 'string' && typeof item.username === 'string')
        .map((item) => ({
          id: String(item.id),
          username: String(item.username),
          display_name: typeof item.display_name === 'string' ? item.display_name : '',
          avatar_tone: validAvatarTone(item.avatar_tone),
          avatar_url: validAvatarUrl(item.avatar_url),
        }))
      return { hits, error: '' }
    } catch (err) {
      const code = profileErrorCode(err)
      if (code === 'PROFILE_SETUP_REQUIRED') unavailable.value = true
      return { hits: [], error: code }
    }
  }

  async function loadBlockedUsers() {
    const uid = auth.user?.id
    if (!uid) {
      blockedUsers.value = []
      return []
    }
    try {
      const rows = await callRpc<Array<Record<string, unknown>>>('list_blocked_users')
      if (auth.user?.id !== uid) return []
      blockedUsers.value = (Array.isArray(rows) ? rows : [])
        .filter((item) => typeof item.id === 'string')
        .map((item) => ({
          id: String(item.id),
          username: typeof item.username === 'string' ? item.username : null,
          display_name: typeof item.display_name === 'string' ? item.display_name : '',
          avatar_tone: validAvatarTone(item.avatar_tone),
          avatar_url: validAvatarUrl(item.avatar_url),
          blocked_at: typeof item.blocked_at === 'string' ? item.blocked_at : '',
        }))
      return blockedUsers.value
    } catch (err) {
      const code = profileErrorCode(err)
      if (code === 'PROFILE_SETUP_REQUIRED') unavailable.value = true
      return []
    }
  }

  async function blockUser(targetId: string): Promise<{ success: boolean; code: string }> {
    try {
      await callRpc('block_user', { target_id: targetId })
      await loadBlockedUsers()
      return { success: true, code: '' }
    } catch (err) {
      return { success: false, code: profileErrorCode(err) }
    }
  }

  async function unblockUser(targetId: string): Promise<{ success: boolean; code: string }> {
    try {
      await callRpc('unblock_user', { target_id: targetId })
      blockedUsers.value = blockedUsers.value.filter((item) => item.id !== targetId)
      return { success: true, code: '' }
    } catch (err) {
      return { success: false, code: profileErrorCode(err) }
    }
  }

  watch(
    () => auth.user?.id,
    (nextId, prevId) => {
      if (!nextId) {
        reset()
      } else if (nextId !== prevId) {
        reset()
      }
    },
    { flush: 'sync' },
  )

  return {
    profile,
    blockedUsers,
    loaded,
    loading,
    saving,
    unavailable,
    error,
    hasUsername,
    isUsernameInCooldown,
    load,
    reset,
    checkUsername,
    claimUsername,
    syncProfileMetadata,
    updateSocialSettings,
    searchProfiles,
    loadBlockedUsers,
    blockUser,
    unblockUser,
  }
})

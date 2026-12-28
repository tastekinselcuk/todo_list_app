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
  username_is_custom: boolean
  display_name: string
  avatar_tone: AvatarTone
  avatar_url: string
  cover_url: string
  cover_focal_x: number
  cover_focal_y: number
  bio: string
  about: string
  username_changed_at: string | null
  can_change_username_at: string | null
  discoverability: Discoverability
  allow_invites_from: InvitePolicy
  show_focus_status: boolean
  show_online_status: boolean
  updated_at: string | null
}

export interface ProfileSearchHit {
  id: string
  username: string
  display_name: string
  avatar_tone: AvatarTone
  avatar_url: string
}

export interface ProfilePhoto {
  id: string
  url: string
  caption: string
  position: number
  focal_x: number
  focal_y: number
  created_at: string
}

export interface ProfileReference {
  id: string
  author_id: string
  body: string
  created_at: string
  updated_at: string
  author: {
    username: string | null
    display_name: string
    avatar_tone: AvatarTone
    avatar_url: string
  }
}

export interface ProfilePhotoComment {
  id: string
  photo_id: string
  author_id: string
  body: string
  created_at: string
  author: {
    username: string | null
    display_name: string
    avatar_tone: AvatarTone
    avatar_url: string
  }
}

export interface PublicProfile {
  id: string
  username: string | null
  display_name: string
  avatar_tone: AvatarTone
  avatar_url: string
  cover_url: string
  cover_focal_x: number
  cover_focal_y: number
  bio: string
  about: string
  is_owner: boolean
  star_count: number
  is_starred: boolean
  photos: ProfilePhoto[]
  references: ProfileReference[]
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

function avatarCacheKey(userId: string) {
  return `pomodolist:avatar:${userId}`
}

function writeCachedAvatar(userId: string, url: string) {
  try {
    if (typeof localStorage === 'undefined' || !userId) return
    if (url) localStorage.setItem(avatarCacheKey(userId), url)
    else localStorage.removeItem(avatarCacheKey(userId))
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

export function readCachedAvatar(userId?: string | null): string {
  try {
    if (typeof localStorage === 'undefined' || !userId) return ''
    return validAvatarUrl(localStorage.getItem(avatarCacheKey(userId)))
  } catch {
    return ''
  }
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
    username_is_custom: raw.username_is_custom !== false && Boolean(typeof raw.username === 'string' && raw.username),
    display_name: typeof raw.display_name === 'string' ? raw.display_name : '',
    avatar_tone: validAvatarTone(raw.avatar_tone),
    avatar_url: validAvatarUrl(raw.avatar_url),
    cover_url: validAvatarUrl(raw.cover_url),
    cover_focal_x: Number.isFinite(Number(raw.cover_focal_x)) ? Math.max(0, Math.min(100, Number(raw.cover_focal_x))) : 50,
    cover_focal_y: Number.isFinite(Number(raw.cover_focal_y)) ? Math.max(0, Math.min(100, Number(raw.cover_focal_y))) : 50,
    bio: typeof raw.bio === 'string' ? raw.bio : '',
    about: typeof raw.about === 'string' ? raw.about : '',
    username_changed_at: typeof raw.username_changed_at === 'string' ? raw.username_changed_at : null,
    can_change_username_at: typeof raw.can_change_username_at === 'string' ? raw.can_change_username_at : null,
    discoverability,
    allow_invites_from: allowInvitesFrom,
    show_focus_status: raw.show_focus_status !== false,
    show_online_status: raw.show_online_status !== false,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : null,
  }
}

function normalizePublicProfile(raw: Record<string, unknown> | null | undefined): PublicProfile | null {
  if (!raw || typeof raw.id !== 'string') return null
  const photos = Array.isArray(raw.photos) ? raw.photos : []
  const references = Array.isArray(raw.references) ? raw.references : []
  return {
    id: raw.id,
    username: typeof raw.username === 'string' && raw.username ? raw.username : null,
    display_name: typeof raw.display_name === 'string' ? raw.display_name : '',
    avatar_tone: validAvatarTone(raw.avatar_tone),
    avatar_url: validAvatarUrl(raw.avatar_url),
    cover_url: validAvatarUrl(raw.cover_url),
    cover_focal_x: Number.isFinite(Number(raw.cover_focal_x)) ? Math.max(0, Math.min(100, Number(raw.cover_focal_x))) : 50,
    cover_focal_y: Number.isFinite(Number(raw.cover_focal_y)) ? Math.max(0, Math.min(100, Number(raw.cover_focal_y))) : 50,
    bio: typeof raw.bio === 'string' ? raw.bio : '',
    about: typeof raw.about === 'string' ? raw.about : '',
    is_owner: raw.is_owner === true,
    star_count: Number.isFinite(Number(raw.star_count)) ? Math.max(0, Number(raw.star_count)) : 0,
    is_starred: raw.is_starred === true,
    photos: photos
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && typeof item.id === 'string'))
      .map((item) => ({
        id: String(item.id),
        url: validAvatarUrl(item.url),
        caption: typeof item.caption === 'string' ? item.caption : '',
        position: Number.isFinite(Number(item.position)) ? Number(item.position) : 0,
        focal_x: Number.isFinite(Number(item.focal_x)) ? Math.max(0, Math.min(100, Number(item.focal_x))) : 50,
        focal_y: Number.isFinite(Number(item.focal_y)) ? Math.max(0, Math.min(100, Number(item.focal_y))) : 50,
        created_at: typeof item.created_at === 'string' ? item.created_at : '',
      }))
      .filter((item) => Boolean(item.url)),
    references: references
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && typeof item.id === 'string'))
      .map((item) => {
        const author = item.author && typeof item.author === 'object' ? item.author as Record<string, unknown> : {}
        return {
          id: String(item.id),
          author_id: typeof item.author_id === 'string' ? item.author_id : '',
          body: typeof item.body === 'string' ? item.body : '',
          created_at: typeof item.created_at === 'string' ? item.created_at : '',
          updated_at: typeof item.updated_at === 'string' ? item.updated_at : '',
          author: {
            username: typeof author.username === 'string' && author.username ? author.username : null,
            display_name: typeof author.display_name === 'string' ? author.display_name : '',
            avatar_tone: validAvatarTone(author.avatar_tone),
            avatar_url: validAvatarUrl(author.avatar_url),
          },
        }
      }),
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
  const isAutoAssignedUsername = computed(() => Boolean(profile.value?.username && profile.value?.username_is_custom === false))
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
      const normalized = normalizeProfile(data)
      if (normalized) writeCachedAvatar(uid, normalized.avatar_url)
      profile.value = normalized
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
      const normalized = normalizeProfile(data)
      if (normalized) writeCachedAvatar(uid, normalized.avatar_url)
      profile.value = normalized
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

  async function syncProfileMetadata(
    displayName: string,
    avatarTone: AvatarTone,
    bio?: string,
    avatarUrl?: string,
    cover?: { url?: string; focalX?: number; focalY?: number },
    about?: string,
  ) {
    const uid = auth.user?.id
    if (!uid) return { success: false, code: 'PROFILE_ACCESS_DENIED' }
    if (unavailable.value) {
      await load(true)
      if (unavailable.value) return { success: false, code: 'PROFILE_SETUP_REQUIRED' }
    }
    if (avatarUrl !== undefined && !isValidAvatarUrl(avatarUrl)) {
      return { success: false, code: 'INVALID_AVATAR_URL' }
    }
    if (cover?.url !== undefined && !isValidAvatarUrl(cover.url)) {
      return { success: false, code: 'INVALID_AVATAR_URL' }
    }
    try {
      const data = await callRpc<Record<string, unknown>>('update_my_profile', {
        p_display_name: displayName.trim(),
        p_avatar_tone: validAvatarTone(avatarTone),
        p_bio: bio ?? null,
        ...(avatarUrl !== undefined ? { p_avatar_url: validAvatarUrl(avatarUrl) } : {}),
        ...(cover?.url !== undefined ? { p_cover_url: validAvatarUrl(cover.url) } : {}),
        ...(cover?.focalX !== undefined ? { p_cover_focal_x: Math.max(0, Math.min(100, Math.round(cover.focalX))) } : {}),
        ...(cover?.focalY !== undefined ? { p_cover_focal_y: Math.max(0, Math.min(100, Math.round(cover.focalY))) } : {}),
        ...(about !== undefined ? { p_about: about } : {}),
      })
      if (auth.user?.id === uid) {
        const normalized = normalizeProfile(data)
        if (normalized) writeCachedAvatar(uid, normalized.avatar_url)
        profile.value = normalized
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
    show_online_status?: boolean
  }): Promise<{ success: boolean; code: string }> {
    const uid = auth.user?.id
    if (!uid || saving.value) return { success: false, code: 'PROFILE_ACCESS_DENIED' }
    const reqGen = ++generation
    saving.value = true
    error.value = ''
    try {
      const data = await callRpc<Record<string, unknown>>('update_social_visibility', {
        p_discoverability: settings.discoverability,
        p_allow_invites_from: settings.allow_invites_from,
        p_show_focus_status: settings.show_focus_status,
        p_show_online_status: settings.show_online_status ?? profile.value?.show_online_status ?? true,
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

  async function getPublicProfile(targetId: string): Promise<{ profile: PublicProfile | null; error: string }> {
    if (!targetId) return { profile: null, error: 'PROFILE_NOT_FOUND' }
    try {
      const data = await callRpc<Record<string, unknown>>('get_public_profile', { target_id: targetId })
      return { profile: normalizePublicProfile(data), error: '' }
    } catch (err) {
      return { profile: null, error: profileErrorCode(err) }
    }
  }

  async function getPublicProfileByUsername(username: string): Promise<{ profile: PublicProfile | null; error: string }> {
    const normalized = normalizeUsername(username)
    if (!normalized) return { profile: null, error: 'PROFILE_NOT_FOUND' }
    try {
      const data = await callRpc<Record<string, unknown>>('get_public_profile_by_username', { p_username: normalized })
      return { profile: normalizePublicProfile(data), error: '' }
    } catch (err) {
      return { profile: null, error: profileErrorCode(err) }
    }
  }

  async function addProfilePhoto(photoUrl: string, caption = ''): Promise<{ photo: ProfilePhoto | null; error: string }> {
    try {
      const data = await callRpc<Record<string, unknown>>('add_profile_photo', {
        p_photo_url: photoUrl,
        p_caption: caption,
      })
      const normalized = normalizePublicProfile({ id: auth.user?.id || '', photos: [data], references: [] })
      return { photo: normalized?.photos[0] || null, error: '' }
    } catch (err) {
      return { photo: null, error: profileErrorCode(err) }
    }
  }

  async function deleteProfilePhoto(photoId: string): Promise<{ url: string; error: string }> {
    try {
      const data = await callRpc<Record<string, unknown>>('delete_profile_photo', { photo_id: photoId })
      return { url: validAvatarUrl(data?.url), error: '' }
    } catch (err) {
      return { url: '', error: profileErrorCode(err) }
    }
  }

  async function updateProfilePhotoFocalPoint(photoId: string, focalX: number, focalY: number): Promise<{ photo: ProfilePhoto | null; error: string }> {
    try {
      const data = await callRpc<Record<string, unknown>>('update_profile_photo_focal_point', {
        photo_id: photoId,
        p_focal_x: Math.round(focalX),
        p_focal_y: Math.round(focalY),
      })
      const normalized = normalizePublicProfile({ id: auth.user?.id || '', photos: [data], references: [] })
      return { photo: normalized?.photos[0] || null, error: '' }
    } catch (err) {
      return { photo: null, error: profileErrorCode(err) }
    }
  }

  async function saveProfileReference(targetId: string, body: string): Promise<{ success: boolean; error: string }> {
    try {
      await callRpc('save_profile_reference', { target_id: targetId, p_body: body.trim() })
      return { success: true, error: '' }
    } catch (err) {
      return { success: false, error: profileErrorCode(err) }
    }
  }

  async function deleteProfileReference(referenceId: string): Promise<{ success: boolean; error: string }> {
    try {
      await callRpc('delete_profile_reference', { reference_id: referenceId })
      return { success: true, error: '' }
    } catch (err) {
      return { success: false, error: profileErrorCode(err) }
    }
  }

  function normalizePhotoComment(raw: Record<string, unknown> | null | undefined): ProfilePhotoComment | null {
    if (!raw || typeof raw.id !== 'string') return null
    const author = raw.author && typeof raw.author === 'object' ? (raw.author as Record<string, unknown>) : {}
    return {
      id: String(raw.id),
      photo_id: typeof raw.photo_id === 'string' ? raw.photo_id : '',
      author_id: typeof raw.author_id === 'string' ? raw.author_id : '',
      body: typeof raw.body === 'string' ? raw.body : '',
      created_at: typeof raw.created_at === 'string' ? raw.created_at : '',
      author: {
        username: typeof author.username === 'string' && author.username ? author.username : null,
        display_name: typeof author.display_name === 'string' ? author.display_name : '',
        avatar_tone: validAvatarTone(author.avatar_tone),
        avatar_url: validAvatarUrl(author.avatar_url),
      },
    }
  }

  async function toggleProfileStar(targetId: string): Promise<{ success: boolean; is_starred: boolean; star_count: number; error: string }> {
    try {
      const data = await callRpc<Record<string, unknown>>('toggle_profile_star', { target_id: targetId })
      return {
        success: true,
        is_starred: data?.is_starred === true,
        star_count: Number.isFinite(Number(data?.star_count)) ? Math.max(0, Number(data?.star_count)) : 0,
        error: '',
      }
    } catch (err) {
      return { success: false, is_starred: false, star_count: 0, error: profileErrorCode(err) }
    }
  }

  async function listPhotoComments(photoId: string): Promise<{ comments: ProfilePhotoComment[]; error: string }> {
    if (!photoId) return { comments: [], error: 'PROFILE_PHOTO_NOT_FOUND' }
    try {
      const rows = await callRpc<Array<Record<string, unknown>>>('list_profile_photo_comments', { p_photo_id: photoId })
      const comments = (Array.isArray(rows) ? rows : [])
        .map((row) => normalizePhotoComment(row))
        .filter((item): item is ProfilePhotoComment => item !== null)
      return { comments, error: '' }
    } catch (err) {
      return { comments: [], error: profileErrorCode(err) }
    }
  }

  async function addPhotoComment(photoId: string, body: string): Promise<{ comment: ProfilePhotoComment | null; error: string }> {
    const cleaned = body.trim()
    if (!photoId || !cleaned) return { comment: null, error: 'INVALID_PHOTO_COMMENT' }
    try {
      const data = await callRpc<Record<string, unknown>>('add_profile_photo_comment', {
        p_photo_id: photoId,
        p_body: cleaned,
      })
      return { comment: normalizePhotoComment(data), error: '' }
    } catch (err) {
      return { comment: null, error: profileErrorCode(err) }
    }
  }

  async function deletePhotoComment(commentId: string): Promise<{ success: boolean; error: string }> {
    if (!commentId) return { success: false, error: 'PHOTO_COMMENT_NOT_FOUND' }
    try {
      await callRpc('delete_profile_photo_comment', { p_comment_id: commentId })
      return { success: true, error: '' }
    } catch (err) {
      return { success: false, error: profileErrorCode(err) }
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

  function cachedAvatarFor(userId?: string | null) {
    return readCachedAvatar(userId || auth.user?.id)
  }

  return {
    profile,
    blockedUsers,
    loaded,
    loading,
    saving,
    unavailable,
    error,
    hasUsername,
    isAutoAssignedUsername,
    isUsernameInCooldown,
    cachedAvatarFor,
    load,
    reset,
    checkUsername,
    claimUsername,
    syncProfileMetadata,
    updateSocialSettings,
    searchProfiles,
    getPublicProfile,
    getPublicProfileByUsername,
    addProfilePhoto,
    deleteProfilePhoto,
    updateProfilePhotoFocalPoint,
    saveProfileReference,
    deleteProfileReference,
    toggleProfileStar,
    listPhotoComments,
    addPhotoComment,
    deletePhotoComment,
    loadBlockedUsers,
    blockUser,
    unblockUser,
  }
})

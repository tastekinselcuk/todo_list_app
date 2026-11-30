import { supabase } from '@/lib/supabase'

export const profileAvatarBucket = 'profile-avatars'

function extensionFor(contentType: string) {
  return contentType === 'image/webp' ? 'webp' : 'jpg'
}

function ownedObjectPath(url: string, userId: string): string | null {
  if (!url || !userId) return null
  try {
    const parsed = new URL(url)
    const marker = `/storage/v1/object/public/${profileAvatarBucket}/`
    const markerIndex = parsed.pathname.indexOf(marker)
    if (markerIndex < 0) return null
    const path = decodeURIComponent(parsed.pathname.slice(markerIndex + marker.length))
    return path.startsWith(`${userId}/`) ? path : null
  } catch {
    return null
  }
}

export async function uploadProfileAvatar(dataUrl: string, userId: string) {
  if (!dataUrl.startsWith('data:image/') || !userId) throw new Error('INVALID_AVATAR_URL')
  const response = await fetch(dataUrl)
  const blob = await response.blob()
  if (!['image/webp', 'image/jpeg'].includes(blob.type) || !blob.size || blob.size > 1024 * 1024) {
    throw new Error('INVALID_AVATAR_URL')
  }

  const path = `${userId}/${Date.now()}-${crypto.randomUUID()}.${extensionFor(blob.type)}`
  const { error } = await supabase.storage.from(profileAvatarBucket).upload(path, blob, {
    contentType: blob.type,
    cacheControl: '31536000',
    upsert: false,
  })
  if (error) throw new Error('AVATAR_UPLOAD_FAILED')

  const { data } = supabase.storage.from(profileAvatarBucket).getPublicUrl(path)
  if (!data.publicUrl) {
    await supabase.storage.from(profileAvatarBucket).remove([path])
    throw new Error('AVATAR_UPLOAD_FAILED')
  }
  return { url: data.publicUrl, path }
}

export async function removeUploadedProfileAvatar(path: string) {
  if (!path) return
  await supabase.storage.from(profileAvatarBucket).remove([path])
}

export async function removeOwnedProfileAvatar(url: string, userId: string) {
  const path = ownedObjectPath(url, userId)
  if (!path) return
  await removeUploadedProfileAvatar(path)
}


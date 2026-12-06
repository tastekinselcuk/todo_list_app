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

async function compressGalleryPhoto(file: File): Promise<Blob> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024) {
    throw new Error('INVALID_PROFILE_PHOTO')
  }
  const objectUrl = URL.createObjectURL(file)
  const image = new Image()
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('INVALID_PROFILE_PHOTO'))
      image.src = objectUrl
    })
    const maxSide = 1600
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('INVALID_PROFILE_PHOTO')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)

    for (const type of ['image/webp', 'image/jpeg']) {
      for (const quality of [0.84, 0.72, 0.6, 0.48]) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
        if (blob && blob.size > 0 && blob.size <= 1024 * 1024) return blob
      }
    }
    throw new Error('PROFILE_PHOTO_TOO_LARGE')
  } finally {
    image.onload = null
    image.onerror = null
    URL.revokeObjectURL(objectUrl)
  }
}

async function uploadSizedProfilePhoto(file: File, userId: string, folder: 'gallery' | 'cover' | 'activities') {
  if (!userId) throw new Error('PROFILE_ACCESS_DENIED')
  const blob = await compressGalleryPhoto(file)
  const path = `${userId}/${folder}/${Date.now()}-${crypto.randomUUID()}.${extensionFor(blob.type)}`
  const { error } = await supabase.storage.from(profileAvatarBucket).upload(path, blob, {
    contentType: blob.type,
    cacheControl: '31536000',
    upsert: false,
  })
  if (error) throw new Error('PROFILE_PHOTO_UPLOAD_FAILED')
  const { data } = supabase.storage.from(profileAvatarBucket).getPublicUrl(path)
  if (!data.publicUrl) {
    await supabase.storage.from(profileAvatarBucket).remove([path])
    throw new Error('PROFILE_PHOTO_UPLOAD_FAILED')
  }
  return { url: data.publicUrl, path }
}

export function uploadProfileGalleryPhoto(file: File, userId: string) {
  return uploadSizedProfilePhoto(file, userId, 'gallery')
}

export function uploadProfileCoverPhoto(file: File, userId: string) {
  return uploadSizedProfilePhoto(file, userId, 'cover')
}

export function uploadActivityCoverPhoto(file: File, userId: string) {
  return uploadSizedProfilePhoto(file, userId, 'activities')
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


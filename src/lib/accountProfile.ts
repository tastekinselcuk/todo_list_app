export const avatarTones = ['slate', 'indigo', 'emerald', 'amber', 'rose'] as const
export type AvatarTone = typeof avatarTones[number]
export const avatarClasses: Record<AvatarTone, string> = {
  slate: 'bg-muted text-foreground',
  indigo: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-300',
  emerald: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  amber: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  rose: 'bg-rose-500/10 text-rose-600 dark:text-rose-300',
}
export function validAvatarTone(value: unknown): AvatarTone {
  return avatarTones.includes(value as AvatarTone) ? (value as AvatarTone) : 'slate'
}
export function isValidAvatarUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed) return true
  if (trimmed.length > 65536) return false
  if (/^https?:\/\/[^\s<>"]+$/i.test(trimmed)) return true
  return /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);(?:base64,[A-Za-z0-9+/=\s]+|utf8,[^\s<>"]+)$/i.test(trimmed)
}
export function validAvatarUrl(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  return isValidAvatarUrl(trimmed) ? trimmed : ''
}

export interface AvatarCropTransform {
  zoom: number
  offsetX: number
  offsetY: number
  rotation: number
  viewportSize: number
}

export function renderCroppedAvatarFromImage(
  img: HTMLImageElement,
  transform: AvatarCropTransform,
  outputSize = 360,
): string {
  const w = img.naturalWidth
  const h = img.naturalHeight
  if (!w || !h) throw new Error('INVALID_AVATAR_URL')

  const canvas = document.createElement('canvas')
  canvas.width = outputSize
  canvas.height = outputSize
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('INVALID_AVATAR_URL')

  const viewport = Math.max(1, transform.viewportSize || 224)
  const scaleFactor = outputSize / viewport
  const baseScale = viewport / Math.min(w, h)
  const totalScale = baseScale * Math.max(1, Math.min(4, transform.zoom || 1)) * scaleFactor
  const rad = ((transform.rotation || 0) * Math.PI) / 180

  ctx.save()
  ctx.translate(
    outputSize / 2 + (transform.offsetX || 0) * scaleFactor,
    outputSize / 2 + (transform.offsetY || 0) * scaleFactor,
  )
  ctx.rotate(rad)
  ctx.scale(totalScale, totalScale)
  ctx.drawImage(img, -w / 2, -h / 2, w, h)
  ctx.restore()

  for (const mime of ['image/webp', 'image/jpeg'] as const) {
    for (const quality of [0.86, 0.74, 0.62, 0.5]) {
      const dataUrl = canvas.toDataURL(mime, quality)
      if (dataUrl.startsWith(`data:${mime}`) && dataUrl.length <= 60000) {
        return dataUrl
      }
    }
  }
  throw new Error('INVALID_AVATAR_URL')
}

export async function compressAvatarImage(file: File, size = 320): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
    throw new Error('INVALID_AVATAR_URL')
  }
  if (!file.size || file.size > 5 * 1024 * 1024) {
    throw new Error('INVALID_AVATAR_URL')
  }
  const objectUrl = URL.createObjectURL(file)
  const img = new Image()
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('INVALID_AVATAR_URL'))
      img.src = objectUrl
    })
    return renderCroppedAvatarFromImage(
      img,
      { zoom: 1, offsetX: 0, offsetY: 0, rotation: 0, viewportSize: 224 },
      size,
    )
  } finally {
    img.onload = null
    img.onerror = null
    URL.revokeObjectURL(objectUrl)
  }
}

export interface ProfilePhotoPreviewPayload {
  url: string
  name: string
  subtitle?: string
  fit?: 'cover' | 'contain'
}

export const PROFILE_PHOTO_PREVIEW_EVENT = 'app-open-profile-photo'

export function openProfilePhotoPreview(payload: ProfilePhotoPreviewPayload) {
  const url = validAvatarUrl(payload.url)
  if (!url || typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent<ProfilePhotoPreviewPayload>(PROFILE_PHOTO_PREVIEW_EVENT, {
      detail: {
        url,
        name: payload.name || '',
        subtitle: payload.subtitle || '',
        fit: payload.fit === 'contain' ? 'contain' : 'cover',
      },
    }),
  )
}

export function accountName(user: { displayName?: string; email?: string } | null | undefined) {
  return user?.displayName?.trim() || user?.email?.split('@')[0] || ''
}
export function accountInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return (parts.length > 1 ? parts[0]![0]! + parts[parts.length - 1]![0]! : name.trim().slice(0, 2)).toLocaleUpperCase('tr') || '?'
}

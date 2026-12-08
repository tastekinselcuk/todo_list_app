export type UsernameValidationReason =
  | 'TOO_SHORT'
  | 'TOO_LONG'
  | 'INVALID_CHARS'
  | 'EDGE_PUNCTUATION'
  | 'DOUBLE_DOT'

export interface UsernameValidation {
  valid: boolean
  normalized: string
  reason: UsernameValidationReason | null
}

const TURKISH_MAP: Record<string, string> = {
  ç: 'c',
  Ç: 'c',
  ğ: 'g',
  Ğ: 'g',
  ı: 'i',
  İ: 'i',
  I: 'i',
  ö: 'o',
  Ö: 'o',
  ş: 's',
  Ş: 's',
  ü: 'u',
  Ü: 'u',
}

export function normalizeUsername(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
}

export function validateUsername(raw: string): UsernameValidation {
  const normalized = normalizeUsername(raw)
  if (normalized.length < 3) {
    return { valid: false, normalized, reason: 'TOO_SHORT' }
  }
  if (normalized.length > 24) {
    return { valid: false, normalized, reason: 'TOO_LONG' }
  }
  if (!/^[a-z0-9._]+$/.test(normalized)) {
    return { valid: false, normalized, reason: 'INVALID_CHARS' }
  }
  if (!/^[a-z0-9]/.test(normalized) || !/[a-z0-9]$/.test(normalized)) {
    return { valid: false, normalized, reason: 'EDGE_PUNCTUATION' }
  }
  if (normalized.includes('..')) {
    return { valid: false, normalized, reason: 'DOUBLE_DOT' }
  }
  return { valid: true, normalized, reason: null }
}

function toAsciiSlug(input: string): string {
  const mapped = String(input || '')
    .split('')
    .map((ch) => TURKISH_MAP[ch] ?? ch)
    .join('')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

  return mapped
    .replace(/[^a-z0-9._\s-]+/g, '')
    .replace(/[\s-]+/g, '.')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._]+|[._]+$/g, '')
}

export function suggestUsernames(displayName?: string | null, email?: string | null): string[] {
  const candidates: string[] = []
  const add = (value: string) => {
    const trimmed = value.slice(0, 24).replace(/[._]+$/g, '')
    if (validateUsername(trimmed).valid && !candidates.includes(trimmed)) {
      candidates.push(trimmed)
    }
  }

  const nameSlug = toAsciiSlug(displayName || '')
  if (nameSlug) {
    add(nameSlug)
    const compact = nameSlug.replace(/[._]+/g, '')
    if (compact !== nameSlug) add(compact)
    const underscored = nameSlug.replace(/\.+/g, '_')
    if (underscored !== nameSlug) add(underscored)
  }

  const emailLocal = toAsciiSlug((email || '').split('@')[0] || '')
  if (emailLocal) {
    add(emailLocal)
  }

  return candidates.slice(0, 3)
}

export function formatHandle(username?: string | null): string {
  const norm = normalizeUsername(username || '')
  return norm ? `@${norm}` : ''
}

const KNOWN_PROFILE_ERRORS = new Set([
  'PROFILE_ACCESS_DENIED',
  'RATE_LIMITED',
  'INVALID_USERNAME',
  'USERNAME_UNCHANGED',
  'USERNAME_COOLDOWN',
  'USERNAME_RESERVED',
  'USERNAME_TAKEN',
  'USERNAME_RECENTLY_RESERVED',
  'INVALID_NAME',
  'INVALID_AVATAR_TONE',
  'INVALID_BIO',
  'INVALID_SOCIAL_SETTINGS',
  'INVALID_BLOCK_TARGET',
  'USER_NOT_FOUND',
  'PROFILE_SETUP_REQUIRED',
  'PROFILE_NOT_AVAILABLE',
  'PROFILE_NOT_FOUND',
  'PROFILE_PHOTO_NOT_FOUND',
  'SELF_STAR_NOT_ALLOWED',
  'INVALID_PHOTO_COMMENT',
  'PHOTO_COMMENT_NOT_FOUND',
])

export function profileErrorCode(err: unknown): string {
  const raw = err as { code?: string; message?: string } | null
  const msg = String(raw?.message || '')
  if (raw?.code === 'PGRST202' || raw?.code === '42883' || msg.includes('Could not find the function')) {
    return 'PROFILE_SETUP_REQUIRED'
  }
  for (const code of KNOWN_PROFILE_ERRORS) {
    if (msg.includes(code)) return code
  }
  if (raw?.code === '23505') return 'USERNAME_TAKEN'
  return 'PROFILE_SAVE_FAILED'
}

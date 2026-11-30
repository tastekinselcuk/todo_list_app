export interface CommunityPresetCover {
  id: string
  label: string
  url: string
}

function encodeSvgDataUri(svg: string): string {
  if (typeof TextEncoder !== 'undefined' && typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(svg)
    let binary = ''
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]!)
    }
    return `data:image/svg+xml;base64,${btoa(binary)}`
  }
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

function buildPresetSvg(from: string, to: string, symbol: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0%" stop-color="${from}"/>` +
    `<stop offset="100%" stop-color="${to}"/>` +
    `</linearGradient></defs>` +
    `<rect width="120" height="120" rx="28" fill="url(#g)"/>` +
    `<text x="60" y="74" font-size="50" text-anchor="middle" font-family="sans-serif">${symbol}</text>` +
    `</svg>`
  return encodeSvgDataUri(svg)
}

export const COMMUNITY_PRESET_COVERS: readonly CommunityPresetCover[] = [
  { id: 'exam', label: 'Sınav / Matematik', url: buildPresetSvg('#4f46e5', '#7c3aed', '📐') },
  { id: 'code', label: 'Yazılım', url: buildPresetSvg('#059669', '#0d9488', '⚡') },
  { id: 'ai', label: 'Yapay Zeka', url: buildPresetSvg('#334155', '#4f46e5', '🤖') },
  { id: 'lang', label: 'Yabancı Dil', url: buildPresetSvg('#0284c7', '#2563eb', '🌍') },
  { id: 'med', label: 'Tıp / Bilim', url: buildPresetSvg('#e11d48', '#be123c', '🩺') },
  { id: 'design', label: 'Tasarım', url: buildPresetSvg('#db2777', '#9333ea', '🎨') },
  { id: 'academic', label: 'Akademik', url: buildPresetSvg('#475569', '#1e293b', '🎓') },
  { id: 'deep', label: 'Derin Odak', url: buildPresetSvg('#18181b', '#52525b', '🕯️') },
]

export function isValidGroupAvatarUrl(url: string): boolean {
  const trimmed = url.trim()
  if (!trimmed) return true
  if (trimmed.length > 65536) return false
  if (/^https?:\/\/[^\s<>"]+$/i.test(trimmed)) return true
  return /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)
}

export async function compressGroupAvatarImage(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
    throw new Error('INVALID_IMAGE_TYPE')
  }
  if (!file.size || file.size > 5 * 1024 * 1024) {
    throw new Error('IMAGE_TOO_LARGE')
  }

  const objectUrl = URL.createObjectURL(file)
  const img = new Image()
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('IMAGE_LOAD_FAILED'))
      img.src = objectUrl
    })

    const w = img.naturalWidth
    const h = img.naturalHeight
    if (!w || !h) throw new Error('IMAGE_LOAD_FAILED')

    // Center-crop square thumbnail at 160x160 so base64 easily stays under 20 KB
    const size = 160
    const side = Math.min(w, h)
    const sx = Math.floor((w - side) / 2)
    const sy = Math.floor((h - side) / 2)

    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('IMAGE_COMPRESS_FAILED')
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size)

    for (const mime of ['image/webp', 'image/jpeg'] as const) {
      for (const quality of [0.85, 0.7, 0.55]) {
        const dataUrl = canvas.toDataURL(mime, quality)
        if (dataUrl.startsWith(`data:${mime}`) && dataUrl.length <= 60000) {
          return dataUrl
        }
      }
    }
    throw new Error('IMAGE_TOO_LARGE')
  } finally {
    img.onload = null
    img.onerror = null
    URL.revokeObjectURL(objectUrl)
  }
}

import { Briefcase, Compass, Globe, Palette, Rocket, Triangle, Zap } from 'lucide-vue-next'
import type { GroupCategory } from '@/stores/teams'

interface PortraitPreset {
  bg1: string
  bg2: string
  skin: string
  hair: string
  shirt: string
  accessory?: 'headphones' | 'glasses' | 'hijab' | 'hat' | 'none'
}

const PORTRAIT_PRESETS: PortraitPreset[] = [
  { bg1: '#f97316', bg2: '#fde047', skin: '#e0ac69', hair: '#1e1b18', shirt: '#1e293b', accessory: 'none' },
  { bg1: '#cbd5e1', bg2: '#f8fafc', skin: '#f1c27d', hair: '#9a7b56', shirt: '#64748b', accessory: 'hijab' },
  { bg1: '#93c5fd', bg2: '#e0f2fe', skin: '#f1c27d', hair: '#27272a', shirt: '#0f172a', accessory: 'headphones' },
  { bg1: '#a855f7', bg2: '#fbcfe8', skin: '#f1c27d', hair: '#3f2e21', shirt: '#312e81', accessory: 'none' },
  { bg1: '#38bdf8', bg2: '#fef08a', skin: '#e0ac69', hair: '#18181b', shirt: '#0f172a', accessory: 'none' },
  { bg1: '#fb923c', bg2: '#fed7aa', skin: '#ffdbac', hair: '#292524', shirt: '#f8fafc', accessory: 'headphones' },
  { bg1: '#f59e0b', bg2: '#fef3c7', skin: '#e0ac69', hair: '#451a03', shirt: '#334155', accessory: 'none' },
  { bg1: '#64748b', bg2: '#e2e8f0', skin: '#e0ac69', hair: '#09090b', shirt: '#1e293b', accessory: 'none' },
  { bg1: '#fb7185', bg2: '#ffe4e6', skin: '#f1c27d', hair: '#3f2e21', shirt: '#4c1d95', accessory: 'none' },
  { bg1: '#4ade80', bg2: '#dcfce7', skin: '#f1c27d', hair: '#1c1917', shirt: '#14532d', accessory: 'glasses' },
  { bg1: '#fbbf24', bg2: '#fef9c3', skin: '#f1c27d', hair: '#78350f', shirt: '#713f12', accessory: 'hat' },
  { bg1: '#60a5fa', bg2: '#dbeafe', skin: '#e0ac69', hair: '#1e293b', shirt: '#0f172a', accessory: 'none' },
  { bg1: '#f472b6', bg2: '#fce7f3', skin: '#ffdbac', hair: '#451a03', shirt: '#831843', accessory: 'none' },
  { bg1: '#a3e635', bg2: '#ecfccb', skin: '#f1c27d', hair: '#292524', shirt: '#365314', accessory: 'none' },
]

export function buildPortraitAvatarSvg(name: string, indexHint = 0): string {
  let hash = indexHint
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) % 997
  }
  const p = PORTRAIT_PRESETS[Math.abs(hash) % PORTRAIT_PRESETS.length]
  const id = `g${Math.abs(hash)}`

  const extraAccessory =
    p.accessory === 'headphones'
      ? `<path d="M26 52 C26 30 74 30 74 52" fill="none" stroke="#1e293b" stroke-width="5.5" stroke-linecap="round"/><rect x="21" y="45" width="8" height="16" rx="4" fill="#334155"/><rect x="71" y="45" width="8" height="16" rx="4" fill="#334155"/>`
      : p.accessory === 'glasses'
        ? `<circle cx="42" cy="50" r="6" fill="none" stroke="#1e293b" stroke-width="2"/><circle cx="58" cy="50" r="6" fill="none" stroke="#1e293b" stroke-width="2"/><line x1="48" y1="50" x2="52" y2="50" stroke="#1e293b" stroke-width="2"/>`
        : p.accessory === 'hat'
          ? `<ellipse cx="50" cy="34" rx="28" ry="6" fill="#d97706"/><path d="M32 34 C32 20 68 20 68 34 Z" fill="#f59e0b"/>`
          : p.accessory === 'hijab'
            ? `<path d="M26 52 C26 26 74 26 74 52 C74 72 68 84 50 84 C32 84 26 72 26 52 Z" fill="${p.hair}"/><ellipse cx="50" cy="52" rx="15" ry="17" fill="${p.skin}"/>`
            : ''

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <defs>
      <linearGradient id="${id}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${p.bg1}"/>
        <stop offset="100%" stop-color="${p.bg2}"/>
      </linearGradient>
    </defs>
    <rect width="100" height="100" rx="50" fill="url(#${id})"/>
    <circle cx="76" cy="24" r="14" fill="#ffffff" fill-opacity="0.22"/>
    <path d="M18 100 C18 76 82 76 82 100 Z" fill="${p.shirt}"/>
    <rect x="44" y="62" width="12" height="14" rx="5" fill="${p.skin}"/>
    <ellipse cx="50" cy="50" rx="17" ry="20" fill="${p.skin}"/>
    ${p.accessory !== 'hijab' ? `<path d="M31 46 C31 26 69 26 69 46 C66 36 34 36 31 46 Z" fill="${p.hair}"/>` : ''}
    ${extraAccessory}
    <circle cx="43" cy="50" r="2.1" fill="#1e293b"/>
    <circle cx="57" cy="50" r="2.1" fill="#1e293b"/>
    <path d="M45 59 Q50 63 55 59" fill="none" stroke="#7c2d12" stroke-width="2" stroke-linecap="round"/>
  </svg>`

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

export function getCategoryConfig(cat: GroupCategory) {
  switch (cat) {
    case 'exam':
      return {
        label: 'Sınav',
        badgeClass: 'bg-sky-500/10 text-sky-700 dark:bg-sky-400/12 dark:text-sky-300 border border-sky-500/20',
        avatarClass: 'bg-sky-500/12 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300 border border-sky-500/20',
        icon: Triangle,
      }
    case 'coding':
      return {
        label: 'Yazılım',
        badgeClass: 'bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/12 dark:text-emerald-300 border border-emerald-500/20',
        avatarClass: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300 border border-emerald-500/20',
        icon: Zap,
      }
    case 'language':
      return {
        label: 'Dil',
        badgeClass: 'bg-blue-500/10 text-blue-700 dark:bg-blue-400/12 dark:text-blue-300 border border-blue-500/20',
        avatarClass: 'bg-blue-500/12 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300 border border-blue-500/20',
        icon: Globe,
      }
    case 'academic':
      return {
        label: 'Akademik',
        badgeClass: 'bg-violet-500/10 text-violet-700 dark:bg-violet-400/12 dark:text-violet-300 border border-violet-500/20',
        avatarClass: 'bg-violet-500/12 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300 border border-violet-500/20',
        icon: Rocket,
      }
    case 'business':
      return {
        label: 'İş & Girişim',
        badgeClass: 'bg-amber-500/10 text-amber-700 dark:bg-amber-400/12 dark:text-amber-300 border border-amber-500/20',
        avatarClass: 'bg-amber-500/12 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300 border border-amber-500/20',
        icon: Briefcase,
      }
    case 'design':
      return {
        label: 'Tasarım',
        badgeClass: 'bg-rose-500/10 text-rose-700 dark:bg-rose-400/12 dark:text-rose-300 border border-rose-500/20',
        avatarClass: 'bg-rose-500/12 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300 border border-rose-500/20',
        icon: Palette,
      }
    default:
      return {
        label: 'Genel',
        badgeClass: 'bg-muted/70 text-foreground/80 border border-border/60',
        avatarClass: 'bg-primary/10 text-primary border border-primary/20',
        icon: Compass,
      }
  }
}


import { normalizeUsername, validateUsername } from './username'

export type AppScreen = 'workspace' | 'voice' | 'chat' | 'analytics' | 'settings' | 'profile'
export type AnalyticsSection = 'activity' | 'finance'
export type SettingsSection = 'appearance' | 'security' | 'social' | 'workspaces' | 'modules' | 'teams'

export type AppRoute =
  | { view: 'workspace'; module: string; subView?: string; action?: 'search' | 'trash' }
  | { view: 'voice' }
  | { view: 'chat' }
  | { view: 'analytics'; section: AnalyticsSection }
  | { view: 'settings'; section: SettingsSection }
  | { view: 'profile'; self?: boolean; username?: string; userId?: string }

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const MODULE_PATH_TO_ID: Record<string, string> = {
  plans: 'plans',
  notes: 'detailed',
  vault: 'secure',
  code: 'code',
  tasks: 'tasks',
  calendar: 'tasks',
  routines: 'periodic',
  learning: 'learning',
  flashcards: 'flashcards',
  workout: 'workout',
  lists: 'activities',
  finance: 'finance',
}

const MODULE_ID_TO_PATH: Record<string, string> = {
  plans: 'plans',
  detailed: 'notes',
  secure: 'vault',
  code: 'code',
  tasks: 'tasks',
  periodic: 'routines',
  learning: 'learning',
  flashcards: 'flashcards',
  workout: 'workout',
  activities: 'lists',
  finance: 'finance',
}

const DEFAULT_MODULE_SUBVIEW: Record<string, string> = {
  plans: 'timeless',
  tasks: 'calendar',
  learning: 'topics',
  finance: 'transaction',
}

const PLAN_SUBVIEWS = new Set(['timeless', 'daily', 'weekly', 'monthly', 'yearly'])
const TASK_SUBVIEWS = new Set(['list', 'board', 'calendar'])
const SETTINGS_SECTIONS = new Set<SettingsSection>([
  'appearance',
  'security',
  'social',
  'workspaces',
  'modules',
  'teams',
])

const MODULE_TITLES: Record<string, string> = {
  plans: 'Planlar',
  detailed: 'Notlar',
  secure: 'Güvenli Kasa',
  code: 'Kod Parçacıkları',
  tasks: 'Görevler & Takvim',
  periodic: 'Rutinler',
  learning: 'Öğrenme',
  flashcards: 'Bilgi Kartları',
  workout: 'Antrenman',
  activities: 'Listelerim',
  finance: 'Finans',
}

export function normalizeSettingsSection(raw?: string | null): SettingsSection {
  const val = String(raw || '').trim().toLowerCase()
  if (val === 'general' || val === 'account' || val === 'profile' || val === 'appearance' || !val) {
    return 'appearance'
  }
  return SETTINGS_SECTIONS.has(val as SettingsSection) ? (val as SettingsSection) : 'appearance'
}

export function parseAppPath(pathname: string): AppRoute | null {
  let clean = String(pathname || '').trim()
  try {
    clean = decodeURIComponent(clean)
  } catch {
    // Keep raw path when percent-encoding is malformed.
  }
  clean = clean.replace(/\/+$/, '') || '/'
  if (clean === '/' || clean === '/index.html') return null

  const segments = clean.slice(1).split('/').filter(Boolean)
  if (!segments.length) return null

  const first = segments[0] ?? ''
  const firstLower = first.toLowerCase()
  const second = segments[1] ? segments[1].toLowerCase() : ''

  if (first.startsWith('@') && segments.length === 1) {
    const candidate = normalizeUsername(first)
    if (validateUsername(candidate).valid) {
      return { view: 'profile', username: candidate }
    }
    return null
  }

  if ((firstLower === 'myprofile' || firstLower === 'profile') && segments.length === 1) {
    return { view: 'profile', self: true }
  }

  if (firstLower === 'u' && segments.length === 2 && UUID_REGEX.test(segments[1] || '')) {
    return { view: 'profile', userId: segments[1]!.toLowerCase() }
  }

  if ((firstLower === 'community' || firstLower === 'voice-rooms') && segments.length === 1) return { view: 'voice' }
  if (firstLower === 'chat' && segments.length === 1) return { view: 'chat' }

  if (firstLower === 'analytics') {
    if (segments.length === 1) return { view: 'analytics', section: 'activity' }
    if (segments.length === 2 && second === 'finance') return { view: 'analytics', section: 'finance' }
    return null
  }

  if (firstLower === 'settings') {
    if (segments.length === 1) return { view: 'settings', section: 'appearance' }
    if (segments.length === 2) {
      if (second === 'general' || second === 'account' || second === 'profile') {
        return { view: 'settings', section: 'appearance' }
      }
      if (SETTINGS_SECTIONS.has(second as SettingsSection)) {
        return { view: 'settings', section: second as SettingsSection }
      }
    }
    return null
  }

  if (firstLower === 'search' && segments.length === 1) {
    return { view: 'workspace', module: 'plans', action: 'search' }
  }
  if (firstLower === 'trash' && segments.length === 1) {
    return { view: 'workspace', module: 'plans', action: 'trash' }
  }

  const moduleId = MODULE_PATH_TO_ID[firstLower]
  if (!moduleId) return null

  if (firstLower === 'calendar' && segments.length === 1) {
    return { view: 'workspace', module: 'tasks', subView: 'calendar' }
  }

  if (segments.length === 1) {
    return {
      view: 'workspace',
      module: moduleId,
      ...(DEFAULT_MODULE_SUBVIEW[moduleId] ? { subView: DEFAULT_MODULE_SUBVIEW[moduleId] } : {}),
    }
  }

  if (segments.length === 2) {
    if (moduleId === 'plans' && PLAN_SUBVIEWS.has(second)) {
      return { view: 'workspace', module: 'plans', subView: second }
    }
    if (moduleId === 'tasks' && TASK_SUBVIEWS.has(second)) {
      return { view: 'workspace', module: 'tasks', subView: second }
    }
    if (moduleId === 'learning' && (second === 'topics' || second === 'mistakes')) {
      return { view: 'workspace', module: 'learning', subView: second }
    }
    if (moduleId === 'finance' && (second === 'transaction' || second === 'transactions' || second === 'position' || second === 'positions')) {
      const subView = second.startsWith('position') ? 'position' : 'transaction'
      return { view: 'workspace', module: 'finance', subView }
    }
  }

  return null
}

export function buildAppPath(route: AppRoute): string {
  switch (route.view) {
    case 'voice':
      return '/voice-rooms'
    case 'chat':
      return '/chat'
    case 'analytics':
      return route.section === 'finance' ? '/analytics/finance' : '/analytics'
    case 'settings': {
      const section = normalizeSettingsSection(route.section)
      return section === 'appearance' ? '/settings' : `/settings/${section}`
    }
    case 'profile': {
      if (route.self) return '/myprofile'
      if (route.username) return `/@${normalizeUsername(route.username)}`
      if (route.userId) return `/u/${route.userId}`
      return '/myprofile'
    }
    case 'workspace': {
      if (route.action === 'trash') return '/trash'
      if (route.action === 'search') return '/search'
      const slug = MODULE_ID_TO_PATH[route.module] || 'plans'
      const subView = route.subView ? route.subView.toLowerCase() : ''
      if (route.module === 'finance' && subView === 'position') return '/finance/positions'
      if (route.module === 'learning' && subView === 'mistakes') return '/learning/mistakes'
      if (route.module === 'tasks' && (subView === 'list' || subView === 'board')) return `/tasks/${subView}`
      if (route.module === 'plans' && subView && subView !== 'timeless' && PLAN_SUBVIEWS.has(subView)) {
        return `/plans/${subView}`
      }
      return `/${slug}`
    }
  }
}

export function appRouteTitle(route: AppRoute, label?: string): string {
  const brand = 'Pomodolist'
  switch (route.view) {
    case 'voice':
      return `Sesli Odalar · ${brand}`
    case 'chat':
      return `Sohbet · ${brand}`
    case 'analytics':
      return route.section === 'finance' ? `Finans Analizi · ${brand}` : `Analizler · ${brand}`
    case 'settings':
      return `Ayarlar · ${brand}`
    case 'profile':
      if (label) return `${label} · ${brand}`
      if (route.self) return `Profilim · ${brand}`
      if (route.username) return `@${normalizeUsername(route.username)} · ${brand}`
      return `Profil · ${brand}`
    case 'workspace':
      if (route.action === 'trash') return `Çöp Kutusu · ${brand}`
      if (route.action === 'search') return `Arama · ${brand}`
      return `${MODULE_TITLES[route.module] || 'Çalışma Alanı'} · ${brand}`
  }
}

export function readBrowserPath(): string {
  if (typeof window === 'undefined' || !window.location?.pathname) return '/'
  return window.location.pathname
}

export function writeBrowserPath(path: string, mode: 'push' | 'replace' = 'push'): void {
  if (
    typeof window === 'undefined' ||
    !window.location ||
    !window.history ||
    typeof window.history.pushState !== 'function' ||
    typeof window.history.replaceState !== 'function'
  ) {
    return
  }
  const targetPath = path.startsWith('/') ? path : `/${path}`
  if (window.location.pathname === targetPath) return

  const hash = window.location.hash || ''
  const preserveHash = hash.startsWith('#access_token=') || hash.startsWith('#invite=') ? hash : ''
  const search = window.location.search || ''
  const targetUrl = `${targetPath}${search}${preserveHash}`

  if (mode === 'replace') {
    window.history.replaceState(window.history.state, '', targetUrl)
  } else {
    window.history.pushState(window.history.state, '', targetUrl)
  }
}

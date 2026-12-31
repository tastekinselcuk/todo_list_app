import { Capacitor } from '@capacitor/core'
import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications'

export const LOCAL_PERMISSION_EVENT = 'pomodolist:local-notification-permission'
export type LocalKind = 'timer' | 'routine'
export type LocalNotice = { key: string; at: number; title: string; body: string }
const MARKER = 'pomodolist-local-v1'
const MAX_ROUTINES = 32

export function nativeNotificationsAvailable() {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications')
}

export async function localNotificationPermission(request = false): Promise<NotificationPermission> {
  if (!nativeNotificationsAvailable()) return 'denied'
  try {
    const result = request ? await LocalNotifications.requestPermissions() : await LocalNotifications.checkPermissions()
    return result.display === 'granted' ? 'granted' : result.display === 'denied' ? 'denied' : 'default'
  } catch { return 'denied' }
}

export async function requestLocalNotificationPermission() {
  const permission = await localNotificationPermission(true)
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(LOCAL_PERMISSION_EVENT))
  return permission
}

// Deterministic positive 32-bit IDs, disjoint namespaces. Collisions are
// suppressed within the desired set and never overwrite a foreign pending ID.
export function noticeId(kind: LocalKind, key: string) {
  let n = 2166136261
  for (let i = 0; i < key.length; i++) n = Math.imul(n ^ key.charCodeAt(i), 16777619)
  return (kind === 'timer' ? 0x10000000 : 0x20000000) + (n >>> 0) % 0x10000000
}
export function futureNotices(kind: LocalKind, notices: LocalNotice[], now: number): LocalNotice[] {
  const ids = new Set<number>()
  return notices.filter(n => Number.isFinite(n.at) && n.at > now && n.at <= now + 24 * 60 * 60 * 1000)
    .sort((a, b) => a.at - b.at || a.key.localeCompare(b.key)).filter(n => {
      const id = noticeId(kind, n.key)
      if (ids.has(id)) return false
      ids.add(id); return true
    }).slice(0, kind === 'timer' ? 1 : MAX_ROUTINES)
}
type Metadata = { marker: string; kind: LocalKind; key: string; at: number }
const metadata = (n: { extra?: unknown }) => n.extra as Metadata | undefined
const isOwned = (n: { extra?: unknown }, kind: LocalKind) => metadata(n)?.marker === MARKER && metadata(n)?.kind === kind
export function notificationDiff(kind: LocalKind, notices: LocalNotice[], pending: { id: number; extra?: unknown; title: string; body: string }[], now: number, granted: boolean) {
  const desired = granted ? futureNotices(kind, notices, now) : []
  const byId = new Map(desired.map(n => [noticeId(kind, n.key), n]))
  const cancel = pending.filter(n => {
    if (!isOwned(n, kind)) return false
    const wanted = byId.get(n.id), extra = metadata(n)
    return !wanted || wanted.key !== extra?.key || wanted.at !== extra.at || wanted.title !== n.title || wanted.body !== n.body
  }).map(n => ({ id: n.id }))
  const blocked = new Set(pending.filter(n => !cancel.some(c => c.id === n.id)).map(n => n.id))
  const schedule: LocalNotificationSchema[] = desired.filter(n => !blocked.has(noticeId(kind, n.key))).map(n => ({
    id: noticeId(kind, n.key), title: n.title, body: n.body,
    // Explicitly opt out of Android exact-alarm permission prompts. OS delivery
    // is best effort; no background JavaScript dependency or claim of delivery.
    schedule: { at: new Date(n.at), repeats: false, allowWhileIdle: true },
    isExactNotification: false,
    extra: { marker: MARKER, kind, key: n.key, at: n.at },
  }))
  return { cancel, schedule }
}

const revisions: Record<LocalKind, number> = { timer: 0, routine: 0 }
let queue = Promise.resolve()
export function reconcileLocalNotices(kind: LocalKind, notices: LocalNotice[]) {
  if (!nativeNotificationsAvailable()) return Promise.resolve()
  const revision = ++revisions[kind]
  queue = queue.catch(() => {}).then(async () => {
    if (revision !== revisions[kind]) return
    const granted = await localNotificationPermission() === 'granted'
    const { notifications } = await LocalNotifications.getPending()
    if (revision !== revisions[kind]) return
    const diff = notificationDiff(kind, notices, notifications, Date.now(), granted)
    if (diff.cancel.length) await LocalNotifications.cancel({ notifications: diff.cancel })
    if (revision !== revisions[kind]) return
    const fresh = diff.schedule.filter(n => n.schedule?.at && n.schedule.at.getTime() > Date.now())
    // This plugin version may itself request permission on schedule() if
    // permission has changed. Recheck immediately before invoking it, after
    // any asynchronous pending/cancel work, and never request in this path.
    if (fresh.length && await localNotificationPermission()==='granted' && revision===revisions[kind]) {
      const stillFuture=fresh.filter(n=>n.schedule?.at&&n.schedule.at.getTime()>Date.now())
      if(stillFuture.length)await LocalNotifications.schedule({ notifications: stillFuture })
    }
    // An account/scope change while a plugin call is in flight queues a new
    // reconciliation and cancels only this adapter's tagged pending records.
  }).catch(() => { /* No delivery acknowledgement or server write on scheduling failure. */ })
  return queue
}

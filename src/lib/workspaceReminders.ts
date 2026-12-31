import { supabase } from './supabase'
import { useWorkspacesStore } from '@/stores/workspaces'
import { useAuthStore } from '@/stores/auth'
import { checkAndFireReminders } from '@/features/PeriodicTasks/lib/reminders'
import { isCompletedForPeriod, isTaskDueOn, type PeriodicTask } from '@/features/PeriodicTasks/stores/periodicTasks'
import { nativeNotificationsAvailable, reconcileLocalNotices, LOCAL_PERMISSION_EVENT, type LocalNotice } from '@/features/mobile/localNotifications'

// Browser/email reminders run across active workspaces while the app is open.
export function startWorkspaceReminders(t: (key: string, params?: Record<string, string>) => string) {
  const workspaces = useWorkspacesStore()
  const auth = useAuthStore()
  let stopped = false
  let running = false
  let refreshPending = false
  const native = nativeNotificationsAvailable()
  async function check() {
    if (stopped || running || !auth.user || !workspaces.loaded) return
    const owner = auth.user.id
    const email = auth.user.email
    const candidates = workspaces.available.filter(item => item.active_modules.includes('periodic'))
    if (!candidates.length) { if (native) await reconcileLocalNotices('routine', []); return }
    running = true
    try {
      const shared = workspaces.sharingAvailable && Boolean(workspaces.binding('periodic'))
      const result = shared ? await supabase.rpc('personal_workspace_reminders') : await supabase.from('periodic_tasks').select('*')
        .eq('user_id', owner).in('workspace_id', candidates.map(item => item.id))
      if (result.error || stopped || auth.user?.id !== owner) { if (native && !stopped && auth.user?.id === owner) await reconcileLocalNotices('routine', []); return }
      if (native) {
        // Only today's confirmed, opted-in future routine times. Avoid a
        // long-lived repeating OS notification for remotely editable records.
        const now = new Date(), notices: LocalNotice[] = []
        for (const task of (result.data || []) as PeriodicTask[]) {
          if (!candidates.some(workspace => workspace.id === task.workspace_id) || !task.notify_browser ||
              !task.reminder_time || !isTaskDueOn(task, now) || isCompletedForPeriod(task, now) ||
              (task.last_notified_at && new Date(task.last_notified_at).toDateString() === now.toDateString())) continue
          if (!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(task.reminder_time)) continue
          const [hour, minute] = task.reminder_time.split(':').map(Number)
          const at = new Date(now); at.setHours(hour, minute, 0, 0)
          if (at.getTime() <= now.getTime()) continue
          // Generic lock-screen content; don't disclose private names or notes.
          notices.push({ key: owner + ':' + task.workspace_id + ':' + task.id + ':' + at.getTime(),
            at: at.getTime(), title: 'Pomodolist', body: t('periodicTasks.reminderBody', { title: 'Pomodolist' }) })
        }
        if (!stopped && auth.user?.id === owner) await reconcileLocalNotices('routine', notices)
      }
      for (const workspace of candidates) {
        await checkAndFireReminders({
          tasks: ((result.data || []).filter((task: PeriodicTask) => task.workspace_id === workspace.id) as PeriodicTask[]).map(task => native ? { ...task, notify_browser: false } : task),
          userEmail: email, workspaceName: workspace.name, t,
          isCurrent: () => !stopped && auth.user?.id === owner && workspaces.available.some(item => item.id === workspace.id),
          onNotified: async id => {
            if (stopped || auth.user?.id !== owner) return
            if (shared) { await supabase.rpc('mark_member_reminder', { task_id: id }); return }
            await supabase.from('periodic_tasks').update({ last_notified_at: new Date().toISOString() })
              .eq('id', id).eq('user_id', owner).eq('workspace_id', workspace.id)
          },
        })
      }
    } finally { running = false; if(refreshPending) { refreshPending = false; void check().catch(() => {}) } }
  }
  const refresh = () => { if(running) refreshPending = true; else void check().catch(() => {}) }
  if(native) {
    window.addEventListener(LOCAL_PERMISSION_EVENT, refresh)
    window.addEventListener('pomodolist:mobile-resume', refresh)
    window.addEventListener('pomodolist:routine-changed', refresh)
  }
  const timer = setInterval(() => { void check().catch(() => {}) }, 30_000)
  void check().catch(() => {})
  return () => {
    stopped = true; clearInterval(timer)
    if(native) {
      window.removeEventListener(LOCAL_PERMISSION_EVENT, refresh)
      window.removeEventListener('pomodolist:mobile-resume', refresh)
      window.removeEventListener('pomodolist:routine-changed', refresh)
      void reconcileLocalNotices('routine', [])
    }
  }
}

import { supabase } from './supabase'
import { useWorkspacesStore } from '@/stores/workspaces'
import { useAuthStore } from '@/stores/auth'
import { checkAndFireReminders } from '@/features/PeriodicTasks/lib/reminders'
import { isCompletedForPeriod, isTaskDueOn, type PeriodicTask } from '@/features/PeriodicTasks/stores/periodicTasks'
import { nativeNotificationsAvailable, reconcileLocalNotices, LOCAL_PERMISSION_EVENT, type LocalNotice } from '@/features/mobile/localNotifications'

/** One next, server-confirmed occurrence within 24 hours. This handles a
 * routine tomorrow morning while the app is closed overnight, without keeping
 * an indefinite OS repeating schedule for a remotely editable record. */
export function nextRoutineNoticeAt(task: PeriodicTask, now: Date):number|null {
  if(!task.notify_browser||!task.reminder_time||
     !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(task.reminder_time))return null
  const [hour,minute]=task.reminder_time.split(':').map(Number)
  for(let offset=0;offset<2;offset++){
    const date=new Date(now)
    date.setDate(date.getDate()+offset);date.setHours(hour,minute,0,0)
    const time=date.getTime()
    if(!Number.isFinite(time)||time<=now.getTime()||time>now.getTime()+86400000||
       date.getHours()!==hour||date.getMinutes()!==minute||
       !isTaskDueOn(task,date)||isCompletedForPeriod(task,date)||
       (task.last_notified_at&&new Date(task.last_notified_at).toDateString()===date.toDateString()))continue
    return time
  }
  return null
}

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
      if (result.error || stopped || auth.user?.id !== owner) {
        // An existing generic schedule is limited to the next 24 hours. Keep
        // it through a transient network failure, but clear on actual server
        // access/setup errors. Logout always clears via the stop hook.
        const failure=result.error
        const temporary=!failure?.code&&/network|fetch|offline|connection/i.test(failure?.message||'')
        if (native && !stopped && auth.user?.id === owner && !temporary) await reconcileLocalNotices('routine', [])
        return
      }
      if (native) {
        const now = new Date(), notices: LocalNotice[] = []
        for (const task of (result.data || []) as PeriodicTask[]) {
          // Re-read current membership at the end of a suspended/slow request.
          if (!workspaces.available.some(workspace => workspace.id === task.workspace_id && workspace.active_modules.includes('periodic'))) continue
          const at=nextRoutineNoticeAt(task,now)
          if(at===null)continue
          // Generic lock-screen content; don't disclose private names or notes.
          notices.push({ key: owner + ':' + task.workspace_id + ':' + task.id + ':' + at,
            at, title: 'Pomodolist', body: t('periodicTasks.reminderBody', { title: 'Pomodolist' }) })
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

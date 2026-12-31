<template>
  <div ref="root" class="notification-center relative" :data-mobile-bell="mobile ? '' : undefined" @keydown.esc.stop.prevent="dismiss">
    <button
      type="button"
      class="inline-flex h-10 w-10 items-center justify-center rounded-full border border-border/60 bg-card/80 text-muted-foreground shadow-sm backdrop-blur-xl transition-colors hover:bg-muted/80 hover:text-foreground"
      :aria-label="t('social.notificationsTitle')"
      :aria-expanded="open"
      @click="toggle"
    >
      <Bell class="h-4 w-4" />
      <span
        v-if="social.unreadCount > 0"
        class="absolute -right-0.5 -top-0.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-[18px] text-primary-foreground shadow-sm"
      >
        {{ social.unreadCount > 9 ? '9+' : social.unreadCount }}
      </span>
    </button>

    <Transition name="notif-popover">
      <div
        v-if="open"
        role="dialog"
        :aria-label="t('social.notificationsTitle')"
        class="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-border/60 bg-card shadow-[0_12px_36px_rgb(0,0,0,0.14)]"
      >
        <header class="flex items-center justify-between gap-2 border-b border-border/40 px-3.5 py-2.5">
          <div class="flex items-center gap-1 rounded-lg bg-muted/50 p-0.5 text-[11px] font-medium">
            <button
              type="button"
              class="rounded-md px-2 py-1 transition-colors"
              :class="tab === 'inbox' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'"
              @click="tab = 'inbox'"
            >
              {{ t('social.inboxTab') }}
              <span v-if="social.incoming.length" class="ml-1 text-[10px] text-primary">({{ social.incoming.length }})</span>
            </button>
            <button
              type="button"
              class="rounded-md px-2 py-1 transition-colors"
              :class="tab === 'connections' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'"
              @click="tab = 'connections'"
            >
              {{ t('social.connectionsTab') }}
            </button>
          </div>
          <button
            v-if="tab === 'inbox' && hasUnreadNotifications"
            type="button"
            class="text-[11px] text-muted-foreground hover:text-foreground"
            @click="social.markNotificationsRead()"
          >
            {{ t('social.markAllRead') }}
          </button>
        </header>

        <div class="max-h-96 overflow-y-auto p-2.5">
          <NativePushPreferences v-if="mobile && tab === 'inbox'" />
          <p v-if="social.unavailable" class="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            {{ t('social.errors.SOCIAL_SETUP_REQUIRED') }}
          </p>

          <template v-else-if="tab === 'inbox'">
            <!-- Pending incoming invitations -->
            <div v-if="social.incoming.length" class="mb-3 space-y-2">
              <p class="px-1 text-[11px] font-medium text-muted-foreground">{{ t('social.pendingIncoming') }}</p>
              <div
                v-for="inv in social.incoming"
                :key="inv.id"
                class="space-y-2 rounded-xl border border-primary/20 bg-primary/[0.04] p-2.5"
              >
                <div class="flex items-start gap-2">
                  <span
                    class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
                    :class="avatarClasses[inv.sender.avatar_tone]"
                  >
                    {{ accountInitials(inv.sender.display_name || inv.sender.username || '?') }}
                  </span>
                  <div class="min-w-0 flex-1 text-xs">
                    <p class="font-medium leading-snug text-foreground">
                      <span class="font-mono">{{ inv.sender.username ? '@' + inv.sender.username : inv.sender.display_name }}</span>
                      {{ ' ' }}
                      <span class="font-normal text-muted-foreground">{{ invitationSummary(inv) }}</span>
                    </p>
                  </div>
                </div>
                <div v-if="(inv.kind === 'collection' || inv.kind === 'task_assignment') && workspaces.available.length > 1" class="pt-0.5">
                  <select
                    v-model="targetWorkspaceByInvite[inv.id]"
                    class="h-8 w-full rounded-lg border border-border/50 bg-background/60 px-2 text-[11px] outline-none"
                    :aria-label="t('sharing.targetWorkspace')"
                  >
                    <option v-for="ws in workspaces.available" :key="ws.id" :value="ws.id">{{ ws.name }}</option>
                  </select>
                </div>
                <div class="flex justify-end gap-1.5">
                  <button
                    type="button"
                    class="rounded-lg border border-border/60 px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    :disabled="social.busy"
                    @click="respond(inv.id, 'decline')"
                  >
                    {{ t('social.decline') }}
                  </button>
                  <button
                    type="button"
                    class="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                    :disabled="social.busy"
                    @click="respond(inv.id, 'accept')"
                  >
                    {{ t('social.accept') }}
                  </button>
                </div>
              </div>
            </div>

            <!-- Notifications list -->
            <div v-if="social.notifications.length" class="space-y-1">
              <p class="px-1 text-[11px] font-medium text-muted-foreground">{{ t('social.recentActivity') }}</p>
              <component
                :is="isActionableTaskNotification(notif) ? 'button' : 'div'"
                v-for="notif in social.notifications"
                :key="notif.id"
                :type="isActionableTaskNotification(notif) ? 'button' : undefined"
                class="flex w-full items-start gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors"
                :class="[
                  notif.read_at ? 'text-muted-foreground' : 'bg-muted/40 text-foreground',
                  isActionableTaskNotification(notif) ? 'cursor-pointer hover:bg-primary/10 hover:text-foreground' : '',
                ]"
                @click="isActionableTaskNotification(notif) && openNotification(notif)"
              >
                <span class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" :class="notif.read_at ? 'bg-transparent' : 'bg-primary'" />
                <div class="min-w-0 flex-1">
                  <p class="leading-snug">{{ formatNotification(notif) }}</p>
                  <p class="mt-0.5 text-[10px] text-muted-foreground">{{ formatTime(notif.created_at) }}</p>
                </div>
              </component>
            </div>
            <p v-else-if="!social.incoming.length" class="px-2 py-6 text-center text-xs text-muted-foreground">
              {{ t('social.emptyInbox') }}
            </p>
          </template>

          <template v-else>
            <div class="space-y-3">
              <UserSearchPicker
                :placeholder="t('social.connectSearchPlaceholder')"
                :action-label="t('social.connectAction')"
                :exclude-ids="social.connections.map((c) => c.id)"
                :disabled="social.busy"
                @select="sendConnection"
              />
              <div v-if="social.connections.length" class="divide-y divide-border/40 rounded-xl border border-border/50 bg-background/30">
                <div
                  v-for="conn in social.connections"
                  :key="conn.id"
                  class="flex items-center justify-between gap-2 px-2.5 py-2"
                >
                  <div class="flex min-w-0 items-center gap-2">
                    <span
                      class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
                      :class="avatarClasses[conn.avatar_tone]"
                    >
                      {{ accountInitials(conn.display_name || conn.username || '?') }}
                    </span>
                    <div class="min-w-0">
                      <p class="truncate text-xs font-medium">{{ conn.display_name || (conn.username ? '@' + conn.username : conn.id) }}</p>
                      <p v-if="conn.username" class="truncate font-mono text-[10px] text-muted-foreground">@{{ conn.username }}</p>
                    </div>
                  </div>
                  <div class="flex items-center gap-1">
                    <button
                      type="button"
                      class="rounded-md p-1 text-muted-foreground hover:bg-muted/60 hover:text-primary"
                      :title="t('chat.startChatAction')"
                      :aria-label="t('chat.startChatAction')"
                      @click="openConnectionChat(conn.id)"
                    >
                      <MessageSquare class="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      class="rounded-md p-1 text-muted-foreground hover:bg-muted/60 hover:text-destructive"
                      :title="t('social.removeConnection')"
                      :aria-label="t('social.removeConnection')"
                      :disabled="social.busy"
                      @click="social.removeConnection(conn.id)"
                    >
                      <UserMinus class="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
              <p v-else class="py-4 text-center text-xs text-muted-foreground">{{ t('social.emptyConnections') }}</p>
            </div>
          </template>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
const props=defineProps<{ mobile?: boolean }>()
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { Bell, MessageSquare, UserMinus } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useSocialStore, type AppNotification, type IncomingInvitation } from '@/stores/social'
import { useFocusRoomsStore } from '@/stores/focusRooms'
import { useWorkspacesStore } from '@/stores/workspaces'
import { useUIStore } from '@/stores/ui'
import { accountInitials, avatarClasses } from '@/lib/accountProfile'
import UserSearchPicker from '@/components/ui/UserSearchPicker.vue'
import type { ProfileSearchHit } from '@/stores/profile'

const NativePushPreferences=defineAsyncComponent(()=>import('@/features/mobile/components/NativePushPreferences.vue'))
const { t, locale } = useI18n()
const social = useSocialStore()
const focusRooms = useFocusRoomsStore()
const workspaces = useWorkspacesStore()
const ui = useUIStore()

const root = ref<HTMLElement>()
const open = ref(false)
const tab = ref<'inbox' | 'connections'>('inbox')
const targetWorkspaceByInvite = reactive<Record<string, string>>({})

const hasUnreadNotifications = computed(() => social.notifications.some((n) => !n.read_at))

watch(
  () => social.incoming,
  (items) => {
    for (const inv of items) {
      if ((inv.kind === 'collection' || inv.kind === 'task_assignment') && !targetWorkspaceByInvite[inv.id]) {
        targetWorkspaceByInvite[inv.id] = workspaces.activeId || workspaces.available[0]?.id || ''
      }
    }
  },
  { immediate: true },
)

function dismiss() {
  if (!open.value) return
  open.value = false
  root.value?.querySelector('button')?.focus()
}
function toggle() {
  open.value = !open.value
  if (open.value) void social.load(true)
}

function invitationSummary(inv: IncomingInvitation) {
  if (inv.kind === 'collection' && inv.module) {
    const modName = inv.module === 'quick' ? t('planFocus.legacySharing') : t(`workspace.modules.${inv.module}Name`)
    return t('social.inviteCollectionSummary', {
      module: modName,
      role: t(`sharing.${inv.role || 'viewer'}`),
    })
  }
  if (inv.kind === 'task_assignment') {
    return t('social.inviteTaskAssignmentSummary', {
      title: String(inv.metadata?.task_title || ''),
    })
  }
  if (inv.kind === 'focus_room') return t('social.inviteFocusRoomSummary')
  if (inv.kind === 'team') return t('social.inviteTeamSummary')
  return t('social.inviteConnectionSummary')
}

function formatNotification(notif: AppNotification) {
  const actor = notif.payload?.actor_username ? `@${notif.payload.actor_username}` : String(notif.payload?.actor_name || '')
  if (notif.kind === 'invitation_accepted') {
    if (notif.payload?.invitation_kind === 'task_assignment') {
      return t('social.notifTaskAccepted', {
        actor: actor || t('social.someone'),
        title: String(notif.payload?.title || ''),
      })
    }
    return t('social.notifAccepted', { actor: actor || t('social.someone') })
  }
  if (notif.kind === 'invitation_received') {
    const invKind = String(notif.payload?.invitation_kind || 'connection')
    if (invKind === 'collection' && notif.payload?.module) {
      const modName = t(`workspace.modules.${String(notif.payload.module)}Name`)
      return t('social.notifCollectionInvite', { actor: actor || t('social.someone'), module: modName })
    }
    return t('social.notifConnectionInvite', { actor: actor || t('social.someone') })
  }
  if (notif.kind === 'task_assigned') {
    return t('social.notifTaskAssigned', { actor: actor || t('social.someone'), title: String(notif.payload?.title || '') })
  }
  if (notif.kind === 'task_status_changed') {
    return t('social.notifTaskCompleted', { actor: actor || t('social.someone'), title: String(notif.payload?.title || '') })
  }
  if (notif.kind === 'focus_room_invite') {
    return t('social.notifFocusRoom', { actor: actor || t('social.someone') })
  }
  if (notif.kind === 'team_join_request') {
    return t('community.notifJoinRequest', {
      actor: actor || t('social.someone'),
      group: String(notif.payload?.team_name || ''),
    })
  }
  if (notif.kind === 'team_join_approved') {
    return t('community.notifJoinApproved', {
      group: String(notif.payload?.team_name || ''),
    })
  }
  if (notif.kind === 'team_announcement') {
    return t('community.notifAnnouncement', {
      group: String(notif.payload?.team_name || ''),
    })
  }
  if ((notif.kind === 'chat_message' || notif.kind === 'chat_mention') && notif.payload?.unavailable === true) return t('chat.notifUnavailable')
  if (notif.kind === 'chat_message') {
    if (notif.payload?.conversation_kind === 'team') {
      return t('chat.notifGroupChatMessage', {
        actor: actor || t('social.someone'),
        group: String(notif.payload?.conversation_title || ''),
        preview: String(notif.payload?.preview || ''),
      })
    }
    return t('chat.notifChatMessage', {
      actor: actor || t('social.someone'),
      preview: String(notif.payload?.preview || ''),
    })
  }
  if (notif.kind === 'chat_mention') {
    return t('chat.notifChatMention', {
      actor: actor || t('social.someone'),
      group: String(notif.payload?.conversation_title || ''),
      preview: String(notif.payload?.preview || ''),
    })
  }
  return String(notif.payload?.message || '')
}

function isActionableTaskNotification(notif: AppNotification) {
  if (notif.kind === 'task_assigned' && !notif.payload?.requires_approval) return true
  if (notif.kind === 'task_status_changed') return true
  if (notif.kind === 'invitation_accepted' && notif.payload?.invitation_kind === 'task_assignment') return true
  if (notif.kind === 'team_join_request' || notif.kind === 'team_join_approved' || notif.kind === 'team_announcement') return true
  if (notif.kind === 'chat_message' || notif.kind === 'chat_mention') return notif.payload?.unavailable !== true
  return false
}

function openConnectionChat(userId: string) {
  open.value = false
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workspace-open-chat', { detail: { userId } }))
  }
}

function openNotification(notif: AppNotification) {
  if (!notif.read_at) void social.markNotificationsRead([notif.id])
  if (notif.kind === 'chat_message' || notif.kind === 'chat_mention') {
    if (notif.payload?.unavailable === true) return
    const conversationId = String(notif.payload?.conversation_id || notif.entity_id || '')
    const teamId = notif.payload?.team_id ? String(notif.payload.team_id) : undefined
    open.value = false
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('workspace-open-chat', {
          detail: {
            conversationId: conversationId || undefined,
            teamId,
          },
        }),
      )
    }
    return
  }
  if (notif.kind === 'team_join_request' || notif.kind === 'team_join_approved' || notif.kind === 'team_announcement') {
    const teamId = String(notif.payload?.team_id || notif.entity_id || '')
    open.value = false
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('workspace-open-chat', {
          detail: { teamId: teamId || undefined },
        }),
      )
    }
    return
  }
  const taskId = String(notif.payload?.task_id || (notif.entity_type === 'work_task' ? notif.entity_id : '') || '')
  open.value = false
  if (typeof window !== 'undefined' && taskId) {
    window.dispatchEvent(
      new CustomEvent('workspace-open-item', {
        detail: { module: 'tasks', record_id: taskId },
      }),
    )
  }
}

function formatTime(value: string) {
  if (!value || Number.isNaN(new Date(value).getTime())) return ''
  return new Date(value).toLocaleString(locale.value === 'tr' ? 'tr-TR' : 'en-US', { dateStyle: 'short', timeStyle: 'short' })
}

async function respond(invitationId: string, decision: 'accept' | 'decline') {
  const chosenWid = targetWorkspaceByInvite[invitationId]
  const res = await social.respondInvitation(invitationId, decision, chosenWid)
  if (res.success) {
    ui.addToast(t(decision === 'accept' ? 'social.inviteAcceptedToast' : 'social.inviteDeclinedToast'), 'success')
    const accepted = res.result as { kind?: string; target_id?: string; workspace_id?: string | null } | undefined
    if (decision === 'accept' && accepted?.kind === 'focus_room' && accepted.target_id) {
      open.value = false
      focusRooms.dialogOpen = true
      void focusRooms.openRoom(accepted.target_id)
    } else if (decision === 'accept' && accepted?.kind === 'task_assignment' && accepted.target_id) {
      open.value = false
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('workspace-open-item', {
            detail: {
              module: 'tasks',
              record_id: accepted.target_id,
              workspace_id: accepted.workspace_id || chosenWid || undefined,
            },
          }),
        )
      }
    }
  } else {
    ui.addToast(t(`social.errors.${res.code}`, t('sharing.errors.SAVE_FAILED')), 'error')
  }
}

async function sendConnection(user: ProfileSearchHit) {
  const res = await social.sendConnectionRequest(user.id)
  if (res.success) {
    ui.addToast(t('social.connectionRequestSent', { handle: `@${user.username}` }), 'success')
  } else {
    ui.addToast(t(`social.errors.${res.code}`, t('sharing.errors.SAVE_FAILED')), 'error')
  }
}

function onOutsideClick(event: MouseEvent) {
  if (open.value && root.value && !root.value.contains(event.target as Node)) {
    open.value = false
  }
}

function onNativePushOpen(){open.value=true;tab.value='inbox';void social.load(true)}
function onNativePushRefresh(){void social.load(true)}
onMounted(() => {
  if(props.mobile){window.addEventListener('pomodolist:native-push-open',onNativePushOpen);window.addEventListener('pomodolist:native-push-refresh',onNativePushRefresh)}
  document.addEventListener('mousedown', onOutsideClick)
  void social.load()
})
onBeforeUnmount(() => {document.removeEventListener('mousedown', onOutsideClick);if(props.mobile){window.removeEventListener('pomodolist:native-push-open',onNativePushOpen);window.removeEventListener('pomodolist:native-push-refresh',onNativePushRefresh)}})
</script>

<style scoped>
.notification-center [role=dialog] { max-height:calc(100dvh - 8rem); overflow-y:auto; }
@media(max-width:460px) {
  .notification-center [role=dialog] { right:-52px; max-width:calc(100vw - 64px); }
}
.notif-popover-enter-active { transition: opacity 150ms ease, transform 180ms cubic-bezier(.22,1,.36,1); }
.notif-popover-leave-active { transition: opacity 110ms ease, transform 110ms ease; }
.notif-popover-enter-from, .notif-popover-leave-to { opacity: 0; transform: translateY(-4px) scale(.98); }
</style>

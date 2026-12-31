<template>
  <dialog
    ref="dialog"
    class="focus-room-dialog fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-lg max-h-[85dvh] overflow-y-auto rounded-2xl border border-border/60 bg-card p-0 text-foreground shadow-2xl"
    aria-labelledby="focus-room-title"
    @close="focusRooms.dialogOpen = false"
    @click="backdropClose"
  >
    <header class="flex items-start justify-between gap-3 border-b border-border/40 px-5 py-4">
      <div class="min-w-0">
        <h2 id="focus-room-title" class="flex items-center gap-2 text-sm font-semibold">
          <Users class="h-4 w-4 text-primary" />
          {{ focusRooms.activeRoom ? focusRooms.activeRoom.title : t('focusRooms.title') }}
        </h2>
        <p class="mt-0.5 text-xs text-muted-foreground">
          {{ focusRooms.activeRoom ? t('focusRooms.participantsCount', { count: focusRooms.activeRoom.members.length }) : t('focusRooms.subtitle') }}
        </p>
      </div>
      <div class="flex items-center gap-1">
        <button
          v-if="focusRooms.activeRoom"
          type="button"
          class="rounded-lg px-2 py-1 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          @click="focusRooms.activeRoom = null"
        >
          {{ t('focusRooms.allRooms') }}
        </button>
        <button
          type="button"
          class="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted/60 hover:text-foreground"
          :aria-label="t('common.close')"
          @click="focusRooms.dialogOpen = false"
        >
          <X class="h-4 w-4" />
        </button>
      </div>
    </header>

    <div class="space-y-4 p-5">
      <p v-if="focusRooms.unavailable" class="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-300">
        {{ t('focusRooms.setupPending') }}
      </p>

      <!-- Active Focus Room View -->
      <template v-else-if="focusRooms.activeRoom">
        <div class="rounded-2xl border border-border/50 bg-muted/30 p-5 text-center">
          <span class="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary">
            {{ t(`focusRooms.status.${focusRooms.activeRoom.status}`) }}
          </span>
          <div class="mt-2 font-mono text-4xl font-bold tracking-tight tabular-nums text-foreground">
            {{ focusRooms.formattedRemaining }}
          </div>
          <p class="mt-1 text-[11px] text-muted-foreground">
            {{ t('focusRooms.presetSummary', { focus: focusRooms.activeRoom.focus_minutes, brk: focusRooms.activeRoom.break_minutes }) }}
          </p>

          <div v-if="focusRooms.isHost" class="mt-4 flex flex-wrap justify-center gap-2">
            <button
              v-if="focusRooms.activeRoom.status === 'idle' || focusRooms.activeRoom.status === 'break'"
              type="button"
              class="room-primary"
              :disabled="focusRooms.busy"
              @click="focusRooms.control('start_focus')"
            >
              <Play class="h-3.5 w-3.5" />
              {{ t('focusRooms.startFocus') }}
            </button>
            <button
              v-if="focusRooms.activeRoom.status === 'focus'"
              type="button"
              class="room-secondary"
              :disabled="focusRooms.busy"
              @click="focusRooms.control('start_break')"
            >
              {{ t('focusRooms.startBreak') }}
            </button>
            <button
              v-if="focusRooms.activeRoom.status === 'focus' || focusRooms.activeRoom.status === 'break'"
              type="button"
              class="room-secondary"
              :disabled="focusRooms.busy"
              @click="focusRooms.control('pause')"
            >
              <Pause class="h-3.5 w-3.5" />
              {{ t('pomodoro.pause') }}
            </button>
            <button
              v-if="focusRooms.activeRoom.status === 'paused'"
              type="button"
              class="room-primary"
              :disabled="focusRooms.busy"
              @click="focusRooms.control('resume')"
            >
              <Play class="h-3.5 w-3.5" />
              {{ t('focusRooms.resume') }}
            </button>
            <button
              v-if="focusRooms.activeRoom.status !== 'idle'"
              type="button"
              class="room-secondary"
              :disabled="focusRooms.busy"
              @click="focusRooms.control('reset')"
            >
              {{ t('pomodoro.reset') }}
            </button>
          </div>
          <p v-else class="mt-3 text-[11px] text-muted-foreground">{{ t('focusRooms.hostControlsHint') }}</p>
        </div>

        <!-- My focus label -->
        <form class="flex gap-2" @submit.prevent="saveFocusLabel">
          <input
            v-model="myLabel"
            type="text"
            maxlength="120"
            class="h-9 min-w-0 flex-1 rounded-xl border border-border/50 bg-background/50 px-3 text-xs outline-none focus:border-primary/40"
            :placeholder="t('focusRooms.myLabelPlaceholder')"
          />
          <button type="submit" class="room-secondary shrink-0" :disabled="focusRooms.busy">
            {{ t('common.save') }}
          </button>
        </form>

        <!-- Invite by @username + room code -->
        <div class="space-y-2 rounded-xl border border-border/50 bg-background/30 p-3">
          <p class="text-xs font-medium">{{ t('focusRooms.inviteFriends') }}</p>
          <UserSearchPicker
            :placeholder="t('social.inviteSearchPlaceholder')"
            :action-label="t('social.sendInvite')"
            :exclude-ids="focusRooms.activeRoom.members.map((m) => m.user_id)"
            :disabled="focusRooms.busy"
            @select="inviteMember"
          />
          <div v-if="focusRooms.activeRoom.visibility === 'link_only' && focusRooms.activeRoom.invite_code" class="flex items-center justify-between gap-2 pt-1 text-xs">
            <span class="text-muted-foreground">{{ t('focusRooms.roomCode') }}: <code class="font-mono text-foreground">{{ focusRooms.activeRoom.invite_code }}</code></span>
            <button type="button" class="text-xs text-primary hover:underline" @click="copyCode">
              {{ codeCopied ? t('sharing.copied') : t('common.copy') }}
            </button>
          </div>
        </div>

        <!-- Participants -->
        <section class="space-y-2">
          <p class="text-xs font-medium">{{ t('focusRooms.participants') }}</p>
          <ul class="divide-y divide-border/40 rounded-xl border border-border/50 bg-background/30">
            <li
              v-for="member in focusRooms.activeRoom.members"
              :key="member.user_id"
              class="flex items-center gap-2.5 px-3 py-2 text-xs"
            >
              <span
                class="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
                :class="avatarClasses[member.avatar_tone]"
              >
                {{ accountInitials(member.display_name || member.username || '?') }}
                <span
                  v-if="focusRooms.onlineUserIds.includes(member.user_id)"
                  class="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-emerald-500"
                />
              </span>
              <div class="min-w-0 flex-1">
                <p class="truncate font-medium">
                  {{ member.display_name || (member.username ? '@' + member.username : 'Member') }}
                  <span v-if="member.role === 'host'" class="ml-1 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">{{ t('focusRooms.hostBadge') }}</span>
                </p>
                <p class="truncate text-[11px] text-muted-foreground">
                  <span v-if="member.username" class="font-mono">@{{ member.username }}</span>
                  <span v-if="member.focus_label"> · {{ member.focus_label }}</span>
                </p>
              </div>
            </li>
          </ul>
        </section>

        <footer class="flex items-center justify-between gap-2 border-t border-border/40 pt-3">
          <button type="button" class="text-xs text-muted-foreground hover:text-destructive" :disabled="focusRooms.busy" @click="focusRooms.leaveActiveRoom()">
            {{ t('focusRooms.leaveRoom') }}
          </button>
          <button v-if="focusRooms.isHost" type="button" class="text-xs text-destructive hover:underline" :disabled="focusRooms.busy" @click="focusRooms.control('end')">
            {{ t('focusRooms.endRoom') }}
          </button>
        </footer>
      </template>

      <!-- Lobby: Create / Join / Existing rooms -->
      <template v-else>
        <form class="space-y-3 rounded-xl border border-border/50 bg-background/30 p-3.5" @submit.prevent="createNewRoom">
          <p class="text-xs font-medium">{{ t('focusRooms.createTitle') }}</p>
          <input
            v-model="newTitle"
            type="text"
            maxlength="80"
            required
            class="h-9 w-full rounded-xl border border-border/50 bg-background/60 px-3 text-xs outline-none focus:border-primary/40"
            :placeholder="t('focusRooms.titlePlaceholder')"
          />
          <div class="grid grid-cols-2 gap-2">
            <label class="space-y-1 text-[11px] text-muted-foreground">
              <span>{{ t('focusRooms.focusDuration') }}</span>
              <input v-model.number="newFocusMinutes" type="number" min="5" max="120" class="h-9 w-full rounded-xl border border-border/50 bg-background/60 px-2.5 text-xs text-foreground outline-none" />
            </label>
            <label class="space-y-1 text-[11px] text-muted-foreground">
              <span>{{ t('focusRooms.breakDuration') }}</span>
              <input v-model.number="newBreakMinutes" type="number" min="1" max="45" class="h-9 w-full rounded-xl border border-border/50 bg-background/60 px-2.5 text-xs text-foreground outline-none" />
            </label>
          </div>
          <button type="submit" class="room-primary w-full" :disabled="focusRooms.busy || !newTitle.trim()">
            <Plus class="h-3.5 w-3.5" />
            {{ t('focusRooms.createButton') }}
          </button>
        </form>

        <form class="flex gap-2" @submit.prevent="joinRoom">
          <input
            v-model="joinCode"
            type="text"
            class="h-9 min-w-0 flex-1 rounded-xl border border-border/50 bg-background/50 px-3 font-mono text-xs outline-none focus:border-primary/40"
            :placeholder="t('focusRooms.joinCodePlaceholder')"
          />
          <button type="submit" class="room-secondary shrink-0" :disabled="focusRooms.busy || !joinCode.trim()">
            {{ t('focusRooms.joinButton') }}
          </button>
        </form>

        <div v-if="focusRooms.rooms.length" class="space-y-2">
          <p class="text-xs font-medium">{{ t('focusRooms.myActiveRooms') }}</p>
          <button
            v-for="room in focusRooms.rooms"
            :key="room.id"
            type="button"
            class="flex w-full items-center justify-between gap-2 rounded-xl border border-border/50 bg-background/40 px-3 py-2.5 text-left transition-colors hover:bg-muted/50"
            @click="focusRooms.openRoom(room.id)"
          >
            <div class="min-w-0">
              <p class="truncate text-xs font-medium text-foreground">{{ room.title }}</p>
              <p class="mt-0.5 text-[11px] text-muted-foreground">
                {{ t(`focusRooms.status.${room.status}`) }} · {{ t('focusRooms.participantsCount', { count: room.members.length }) }}
              </p>
            </div>
            <ArrowRight class="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        </div>
      </template>

      <p v-if="focusRooms.error && !focusRooms.unavailable" role="alert" class="rounded-xl border border-destructive/20 bg-destructive/5 px-3 py-2 text-xs text-destructive">
        {{ focusRooms.error }}
      </p>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { ArrowRight, Pause, Play, Plus, Users, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useFocusRoomsStore } from '@/stores/focusRooms'
import { useUIStore } from '@/stores/ui'
import { accountInitials, avatarClasses } from '@/lib/accountProfile'
import UserSearchPicker from '@/components/ui/UserSearchPicker.vue'
import type { ProfileSearchHit } from '@/stores/profile'

const { t } = useI18n()
const focusRooms = useFocusRoomsStore()
const ui = useUIStore()

const dialog = ref<HTMLDialogElement>()
const newTitle = ref('')
const newFocusMinutes = ref(25)
const newBreakMinutes = ref(5)
const joinCode = ref('')
const myLabel = ref('')
const codeCopied = ref(false)

watch(
  () => focusRooms.dialogOpen,
  async (visible) => {
    await nextTick()
    if (visible) {
      dialog.value?.showModal()
      void focusRooms.loadRooms()
    } else {
      dialog.value?.close()
    }
  },
)

function backdropClose(event: MouseEvent) {
  if (event.target !== dialog.value) return
  const rect = dialog.value!.getBoundingClientRect()
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
    focusRooms.dialogOpen = false
  }
}

async function createNewRoom() {
  if (!newTitle.value.trim()) return
  const res = await focusRooms.createRoom(newTitle.value.trim(), newFocusMinutes.value, newBreakMinutes.value, 'link_only')
  if (res.success) newTitle.value = ''
}

async function joinRoom() {
  if (!joinCode.value.trim()) return
  const res = await focusRooms.joinByCode(joinCode.value.trim())
  if (res.success) joinCode.value = ''
}

async function inviteMember(user: ProfileSearchHit) {
  const res = await focusRooms.inviteUser(user.id)
  if (res.success) ui.addToast(t('social.inviteSentTo', { handle: `@${user.username}` }), 'success')
  else ui.addToast(t(`social.errors.${res.code}`, t('sharing.errors.SAVE_FAILED')), 'error')
}

async function saveFocusLabel() {
  await focusRooms.updateLabel(myLabel.value)
}

async function copyCode() {
  if (!focusRooms.activeRoom?.invite_code) return
  try {
    await (typeof window!=='undefined'&&(window as Window&{Capacitor?:{isNativePlatform?:()=>boolean}}).Capacitor?.isNativePlatform?.()===true?(await import('@/lib/mobileTransfer')).copyText(focusRooms.activeRoom.invite_code):navigator.clipboard.writeText(focusRooms.activeRoom.invite_code))
    codeCopied.value = true
    setTimeout(() => { codeCopied.value = false }, 1800)
  } catch {
    ui.addToast(t('sharing.copyFailed'), 'error')
  }
}
</script>

<style scoped>
.focus-room-dialog::backdrop { background: rgb(2 6 23 / .45); backdrop-filter: blur(5px); }
.room-primary, .room-secondary { display: inline-flex; min-height: 2.25rem; align-items: center; justify-content: center; gap: .4rem; border-radius: .7rem; padding: .4rem .85rem; font-size: .75rem; font-weight: 500; transition: opacity 150ms, background-color 150ms; }
.room-primary { background: hsl(var(--primary)); color: hsl(var(--primary-foreground)); }
.room-secondary { border: 1px solid hsl(var(--border) / .6); background: hsl(var(--background) / .5); color: hsl(var(--foreground)); }
.room-secondary:hover { background: hsl(var(--muted) / .6); }
button:disabled { opacity: .45; cursor: default; }
</style>

<template>
  <section id="teams-manager" class="teams-card space-y-4" aria-labelledby="teams-heading">
    <header class="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 px-4 py-3">
      <div class="flex items-center gap-2">
        <Users class="h-4 w-4 text-primary" />
        <div>
          <h2 id="teams-heading" class="text-sm font-semibold">{{ t('teams.title') }}</h2>
          <p class="text-[11px] text-muted-foreground">{{ t('teams.subtitle') }}</p>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/15"
          @click="openCommunityHub"
        >
          <Users class="h-3.5 w-3.5" />
          {{ t('community.openHub') }}
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-xl border border-border/60 bg-background/60 px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
          @click="openTasksWorkspace"
        >
          <CalendarCheck2 class="h-3.5 w-3.5 text-primary" />
          {{ t('teams.openTasksModule') }}
        </button>
      </div>
    </header>

    <div class="space-y-4 px-4 pb-4">
      <p v-if="teamsStore.unavailable" class="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-300">
        {{ t('teams.setupPending') }}
      </p>

      <template v-else>
        <form class="flex flex-col gap-2 sm:flex-row" @submit.prevent="createNewTeam">
          <input
            v-model="newTeamName"
            type="text"
            maxlength="80"
            class="h-9 min-w-0 flex-1 rounded-xl border border-border/50 bg-background/50 px-3 text-xs outline-none focus:border-primary/40"
            :placeholder="t('teams.createPlaceholder')"
          />
          <button type="submit" class="team-primary shrink-0" :disabled="teamsStore.busy || !newTeamName.trim()">
            <Plus class="h-3.5 w-3.5" />
            {{ t('teams.createButton') }}
          </button>
        </form>

        <div v-if="teamsStore.teams.length" class="space-y-4">
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="team in teamsStore.teams"
              :key="team.id"
              type="button"
              class="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors"
              :class="teamsStore.selectedTeamId === team.id ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border/50 bg-background/40 text-muted-foreground hover:text-foreground'"
              @click="selectTeam(team.id)"
            >
              <span>{{ team.name }}</span>
              <span class="text-[10px] opacity-75">({{ team.members.length }})</span>
            </button>
          </div>

          <div v-if="selectedTeam" class="space-y-4 border-t border-border/40 pt-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2 text-xs">
                <span class="font-semibold text-foreground">{{ selectedTeam.name }}</span>
                <span class="rounded-md bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                  {{ t(`teams.roles.${selectedTeam.my_role}`) }}
                </span>
              </div>
              <span class="text-xs text-muted-foreground">
                {{ t('teams.members') }} ({{ selectedTeam.members.length }})
              </span>
            </div>

            <UserSearchPicker
              v-if="selectedTeam.my_role === 'owner' || selectedTeam.my_role === 'admin'"
              :placeholder="t('teams.inviteMemberPlaceholder')"
              :action-label="t('social.sendInvite')"
              :exclude-ids="selectedTeam.members.map((m) => m.user_id)"
              :disabled="teamsStore.busy"
              @select="inviteTeamMember"
            />

            <ul class="divide-y divide-border/40 rounded-xl border border-border/50 bg-background/35 px-3">
              <li
                v-for="member in selectedTeam.members"
                :key="member.user_id"
                class="flex items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div class="flex min-w-0 items-center gap-2.5">
                  <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">
                    {{ accountInitials(member.display_name || member.username || '?') }}
                  </span>
                  <div class="min-w-0">
                    <p class="truncate font-medium">{{ member.display_name || (member.username ? '@' + member.username : 'Member') }}</p>
                    <p v-if="member.username" class="truncate font-mono text-[10px] text-muted-foreground">@{{ member.username }}</p>
                  </div>
                </div>
                <div class="flex items-center gap-1.5">
                  <span class="rounded bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">{{ t(`teams.roles.${member.role}`) }}</span>
                  <button
                    v-if="member.role !== 'owner' && (selectedTeam.my_role === 'owner' || selectedTeam.my_role === 'admin')"
                    type="button"
                    class="rounded p-1 text-muted-foreground hover:text-destructive"
                    :aria-label="t('sharing.removeMember')"
                    @click="teamsStore.removeMember(selectedTeam.id, member.user_id)"
                  >
                    <UserMinus class="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            </ul>

            <p class="rounded-xl border border-border/50 bg-muted/20 px-3.5 py-2.5 text-[11px] leading-5 text-muted-foreground">
              {{ t('teams.workflowHint') }}
            </p>
          </div>
        </div>
        <p v-else class="py-3 text-center text-xs text-muted-foreground">{{ t('teams.emptyTeams') }}</p>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { CalendarCheck2, Plus, UserMinus, Users } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useTeamsStore } from '@/stores/teams'
import { useUIStore } from '@/stores/ui'
import { accountInitials } from '@/lib/accountProfile'
import UserSearchPicker from '@/components/ui/UserSearchPicker.vue'
import type { ProfileSearchHit } from '@/stores/profile'

const { t } = useI18n()
const teamsStore = useTeamsStore()
const ui = useUIStore()

const newTeamName = ref('')

const selectedTeam = computed(() => teamsStore.teams.find((item) => item.id === teamsStore.selectedTeamId) || null)

function selectTeam(teamId: string) {
  teamsStore.selectedTeamId = teamId
}

function openTasksWorkspace() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workspace-open-item', { detail: { module: 'tasks', view: 'board' } }))
  }
}

function openCommunityHub() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workspace-open-community', { detail: { teamId: selectedTeam.value?.id } }))
  }
}

async function createNewTeam() {
  if (!newTeamName.value.trim()) return
  const res = await teamsStore.createTeam(newTeamName.value.trim())
  if (res.success) newTeamName.value = ''
}

async function inviteTeamMember(user: ProfileSearchHit) {
  if (!selectedTeam.value) return
  const res = await teamsStore.inviteMember(selectedTeam.value.id, user.id, 'member')
  if (res.success) ui.addToast(t('social.inviteSentTo', { handle: `@${user.username}` }), 'success')
  else ui.addToast(t(`social.errors.${res.code}`, t('sharing.errors.SAVE_FAILED')), 'error')
}

onMounted(async () => {
  await teamsStore.loadTeams()
})
</script>

<style scoped>
.teams-card { overflow: hidden; min-width: 0; border: 1px solid hsl(var(--border) / .6); border-radius: 1rem; background: hsl(var(--card) / .6); box-shadow: 0 1px 2px rgb(0 0 0 / .02); }
.team-primary { display: inline-flex; min-height: 2.25rem; align-items: center; justify-content: center; gap: .4rem; border-radius: .7rem; background: hsl(var(--primary)); color: hsl(var(--primary-foreground)); padding: .4rem .85rem; font-size: .75rem; font-weight: 500; transition: opacity 150ms; }
.team-primary:disabled { opacity: .45; cursor: default; }
</style>

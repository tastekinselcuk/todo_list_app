<template>
  <div
    class="mx-auto w-full min-w-0 space-y-3" :class="embedded ? 'px-4 pb-5 pt-3 sm:px-5' : 'page-width-transition max-w-[98%] pb-10'"
  >
    <VoiceRoomLobby v-if="!embedded" v-model:search="searchInput" />
    <template v-else-if="teamId">
      <div v-if="teamsStore.detailBusy && !detail" role="status" class="px-4 py-6 text-xs text-muted-foreground">{{ t('app.loading') }}</div>
      <div v-else-if="!detail" role="alert" class="flex items-center justify-between gap-3 px-4 py-6 text-xs text-muted-foreground">
        <span>{{ t('community.detailLoadFailed') }}</span>
        <button type="button" class="text-primary underline" @click="teamsStore.loadGroupDetail(teamId)">{{ t('common.retry') }}</button>
        <button type="button" class="text-primary" @click="exitGroupWindow">{{ t('community.backToGroups') }}</button>
      </div>
      <section v-else class="min-w-0">
        <div class="flex items-center justify-between gap-2 pb-3">
          <button type="button" data-back-to-groups class="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground lg:hidden" @click="exitGroupWindow">
            <ArrowLeft class="h-4 w-4" />{{ t('community.backToGroups') }}
          </button>
          <button v-if="detail.is_member && detail.group_code && detail.visibility !== 'private'" type="button" class="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-mono text-[11px] text-muted-foreground hover:text-foreground" :title="t('community.copyCode')" @click="copyGroupCode(detail.group_code)">#{{ detail.group_code }} <Copy class="h-3 w-3" /></button>
        </div>

        <!-- Single community identity and actions -->
        <div class="pb-3">
          <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex min-w-0 items-center gap-4">
              <GroupAvatar :name="detail.name" :tone="detail.avatar_tone" :url="detail.avatar_url" size="md" class="shrink-0" />
              <div class="min-w-0 space-y-1.5">
                <div class="flex flex-wrap items-center gap-2">
                  <h1 class="truncate text-lg font-bold tracking-tight text-foreground sm:text-xl">{{ detail.name }}</h1>
                  <span class="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary">
                    {{ t(`community.categories.${detail.category}`) }}
                  </span>
                </div>
                <p v-if="detail.description" class="line-clamp-2 max-w-2xl text-xs leading-relaxed text-muted-foreground">
                  {{ detail.description }}
                </p>
                <div class="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-muted-foreground">
                  <span class="inline-flex items-center gap-1.5">
                    <Users class="h-3.5 w-3.5 text-primary/70" />
                    <strong class="font-semibold text-foreground">{{ detail.member_count }}/{{ detail.max_members }}</strong>
                    <span>{{ t('teams.members').toLowerCase() }}</span>
                  </span>
                  <span>{{ t(`community.visibility.${detail.visibility}`) }} · {{ t(`community.joinPolicy.${detail.join_policy}`) }}</span>
                </div>
                <div v-if="detail.tags.length" class="flex flex-wrap items-center gap-1 pt-1">
                  <span
                    v-for="tag in detail.tags"
                    :key="tag"
                    class="rounded-md bg-muted/50 px-2 py-0.5 text-[10px] text-muted-foreground"
                  >
                    #{{ tag }}
                  </span>
                </div>
              </div>
            </div>

            <!-- Primary Group Actions -->
            <div class="flex shrink-0 flex-wrap items-center gap-2.5">
              <button
                v-if="detail.is_member"
                type="button"
                data-open-group-focus-room
                class="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-90 disabled:opacity-45"
                :disabled="teamsStore.busy || focusRooms.busy || focusOpening"
                :aria-busy="focusOpening"
                @click="launchGroupFocusRoom(detail.id)"
              >
                <Flame class="h-4 w-4" />
                {{ focusOpening ? t('app.loading') : t('community.focusTogether') }}
              </button>
              <button
                v-if="detail.is_member"
                type="button"
                data-open-group-chat
                :disabled="teamsStore.busy"
                class="inline-flex h-10 items-center gap-2 rounded-xl border border-border/70 bg-card px-4 text-xs font-medium text-foreground transition-all hover:border-primary/40 hover:bg-muted/40 hover:text-primary"
                @click="openGroupChat(detail.id)"
              >
                <MessageSquare class="h-4 w-4" />
                {{ t('chat.openGroupChat') }}
              </button>
              <span
                v-else-if="detail.has_pending_request"
                class="inline-flex h-10 items-center rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 text-xs font-medium text-amber-600 dark:text-amber-300"
              >
                {{ t('community.pendingApproval') }}
              </span>
              <button
                v-else-if="detail.join_policy === 'open'"
                type="button"
                class="inline-flex h-10 items-center rounded-xl bg-primary px-4.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
                :disabled="teamsStore.busy"
                @click="handleJoinAndEnter(detail.id)"
              >
                {{ t('community.joinOpen') }}
              </button>
              <button
                v-else-if="detail.join_policy === 'approval'"
                type="button"
                class="inline-flex h-10 items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-4 text-xs font-medium text-primary transition-opacity hover:opacity-90"
                :disabled="teamsStore.busy"
                @click="openRequestModal(detail.id, detail.name)"
              >
                <Lock class="h-3.5 w-3.5" />
                {{ t('community.requestJoin') }}
              </button>
              <span v-else class="text-xs text-muted-foreground">{{ t('community.joinPolicy.invite_only') }}</span>
            </div>
          </div>
        </div>

        <!-- Group Internal Tabs Navigation -->
        <nav class="flex items-center gap-1 overflow-x-auto border-b border-border/60" role="tablist">
          <button
            v-for="tab in visibleGroupTabs"
            :key="tab.id"
            type="button"
            role="tab"
            :data-community-tab="tab.id"
            :aria-selected="activeTab === tab.id"
            class="relative inline-flex shrink-0 items-center gap-2 px-3.5 py-2.5 text-xs font-medium whitespace-nowrap transition-colors"
            :class="activeTab === tab.id ? 'text-primary font-semibold' : 'text-muted-foreground hover:text-foreground'"
            @click="activeTab = tab.id"
          >
            <component :is="tab.icon" class="h-3.5 w-3.5" />
            <span>{{ tab.label }}</span>
            <span
              v-if="tab.id === 'manage' && isAdmin && detail.pending_requests_count > 0"
              class="rounded-full bg-amber-500/20 px-1.5 py-0.2 text-[10px] font-semibold text-amber-600 dark:text-amber-300"
            >
              {{ detail.pending_requests_count }}
            </span>
            <span
              v-if="activeTab === tab.id"
              class="absolute inset-x-0 bottom-0 h-0.5 rounded-t-full bg-primary"
            />
          </button>
        </nav>

        <!-- TAB CONTENT -->
        <div class="pt-4">
          <!-- Overview: actual shared timer entry, useful activity and honest period metrics. -->
          <div v-if="activeTab === 'leaderboard'" class="space-y-4">
            <p v-if="detail.is_member" class="text-xs leading-relaxed text-muted-foreground">{{ t('community.focusTogetherHint') }}</p>
            <div v-if="detail.is_member && detail.pinned_announcement.trim()" class="rounded-xl border border-primary/20 bg-primary/[0.035] px-3 py-3">
              <h3 class="flex items-center gap-1.5 text-xs font-semibold text-primary"><Pin class="h-3.5 w-3.5" />{{ t('community.pinnedAnnouncement') }}</h3>
              <p class="mt-2 whitespace-pre-line break-words text-xs leading-relaxed">{{ detail.pinned_announcement }}</p>
            </div>

            <template v-if="detail.is_member">
              <div class="rounded-xl border border-border/50 p-3" data-community-focus-summary>
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h3 class="text-xs font-semibold">{{ t('community.memberFocusSummary') }}</h3>
                  <span class="text-[11px] text-muted-foreground">{{ detail.weekly_focus_goal_minutes > 0 ? t('community.weeklyGoalProgress', { current: formatHoursRaw(detail.weekly_team_focus_seconds), goal: formatHoursRaw(detail.weekly_focus_goal_minutes * 60) }) : formatHours(detail.weekly_team_focus_seconds) }}</span>
                </div>
                <p class="mt-1 text-[11px] text-muted-foreground">{{ t('community.memberFocusHint') }}</p>
                <div v-if="detail.weekly_focus_goal_minutes > 0" class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" :aria-valuenow="weeklyGoalPercent" :aria-label="t('community.weeklyGoalTitle')">
                  <div class="h-full rounded-full bg-primary" :style="{ width: `${weeklyGoalPercent}%` }" />
                </div>
                <details class="mt-3 border-t border-border/40 pt-2">
                  <summary class="cursor-pointer text-xs font-medium">{{ t('community.tabs.leaderboard') }}</summary>
                  <div class="mt-3 flex flex-wrap items-center gap-1">
                    <button v-for="period in leaderboardPeriods" :key="period" type="button" class="rounded-lg px-2.5 py-1 text-xs" :class="teamsStore.leaderboardPeriod === period ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted'" :aria-pressed="teamsStore.leaderboardPeriod === period" @click="teamsStore.loadGroupDetail(detail.id, period)">{{ t(`community.leaderboard.${period}`) }}</button>
                  </div>
                  <ul v-if="rankedMembers.length" class="mt-2 divide-y divide-border/40">
                    <li v-for="(entry, idx) in rankedMembers" :key="entry.user_id" class="flex items-center justify-between gap-2 py-2 text-xs">
                      <span class="min-w-0 truncate"><span class="mr-2 text-muted-foreground">{{ idx + 1 }}</span>{{ entry.display_name || entry.username || t('social.someone') }}</span>
                      <span class="shrink-0 tabular-nums">{{ formatHours(entry.focus_seconds) }}</span>
                    </li>
                  </ul>
                  <p v-else class="py-3 text-xs text-muted-foreground">{{ t('community.leaderboard.empty') }}</p>
                </details>
              </div>
              <details v-if="overviewActivity.length" class="rounded-xl border border-border/50 p-3">
                <summary class="cursor-pointer text-xs font-medium">{{ t('community.tabs.activity') }}</summary>
                <div class="mt-2 divide-y divide-border/40">
                  <div v-for="event in overviewActivity" :key="event.id" class="flex flex-wrap items-start justify-between gap-2 py-2 text-xs">
                    <p class="min-w-0">{{ formatActivityEvent(event) }}</p>
                    <time class="text-[10px] text-muted-foreground" :datetime="event.created_at">{{ formatDateTime(event.created_at) }}</time>
                  </div>
                </div>
              </details>
            </template>
          </div>

          <!-- TAB 2: SHARED WORKSPACE -->
          <div v-else-if="activeTab === 'workspace'" class="space-y-6">
            <!-- Shared Projects -->
            <div class="space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 class="text-xs font-semibold text-foreground">{{ t('community.workspace.projectsTitle') }}</h3>
                  <p class="text-[11px] text-muted-foreground">{{ t('community.workspace.projectsHint') }}</p>
                </div>
                <button
                  v-if="canContribute"
                  type="button"
                  class="inline-flex h-8 items-center gap-1 rounded-xl border border-border/60 bg-background/60 px-2.5 text-[11px] font-medium text-foreground hover:border-primary/40 hover:text-primary"
                  @click="showNewProjectForm = !showNewProjectForm"
                >
                  <Plus class="h-3.5 w-3.5" />
                  {{ t('community.workspace.newProjectButton') }}
                </button>
              </div>

              <form v-if="canContribute && showNewProjectForm" class="flex gap-2" @submit.prevent="createSharedProject">
                <input
                  v-model="newProjectName"
                  type="text"
                  maxlength="100"
                  class="h-8 min-w-0 flex-1 rounded-xl border border-border/60 bg-background/60 px-3 text-xs outline-none focus:border-primary/50"
                  :placeholder="t('community.workspace.newProjectPlaceholder')"
                />
                <button
                  type="submit"
                  class="inline-flex h-8 shrink-0 items-center rounded-xl bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-45"
                  :disabled="projectBusy || !newProjectName.trim()"
                >
                  {{ t('common.add') }}
                </button>
              </form>

              <div v-if="detail.projects.length" class="divide-y divide-border/40 rounded-xl border border-border/50 bg-background/35">
                <div
                  v-for="proj in detail.projects"
                  :key="proj.id"
                  class="flex items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <div class="min-w-0">
                    <p class="truncate text-xs font-medium text-foreground">{{ proj.name }}</p>
                    <p class="mt-0.5 text-[10px] text-muted-foreground">
                      {{ t('community.workspace.projectStats', { todo: proj.todo_count, doing: proj.doing_count, done: proj.done_count }) }}
                    </p>
                  </div>
                  <button
                    type="button"
                    class="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-border/60 bg-background/70 px-2.5 text-[11px] font-medium text-foreground hover:border-primary/40 hover:text-primary"
                    @click="openModuleWorkspace('tasks', 'board')"
                  >
                    {{ t('community.workspace.goToTasks') }}
                    <ArrowUpRight class="h-3 w-3" />
                  </button>
                </div>
              </div>
              <p v-else class="py-3 text-xs text-muted-foreground">{{ t('community.workspace.noProjects') }}</p>
            </div>

            <!-- Existing linked resources remain visible. The old title-only form did not share any real collection. -->
            <div v-if="visibleResources.length" class="space-y-2 border-t border-border/40 pt-3">
              <h3 class="text-xs font-semibold">{{ t('community.workspace.resourcesTitle') }}</h3>
              <div class="divide-y divide-border/40 rounded-xl border border-border/50">
                <div v-for="res in visibleResources" :key="res.id" class="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-xs font-medium">{{ res.title }}</p>
                    <p class="text-[11px] text-muted-foreground">{{ t(`workspace.modules.${res.module}Name`) }}<template v-if="res.description"> · {{ res.description }}</template></p>
                  </div>
                  <button v-if="res.collection_id || res.project_id" type="button" class="rounded-lg px-2 py-1 text-xs text-primary hover:bg-muted" @click="openModuleWorkspace(res.module)">{{ t('community.workspace.openModule') }} <ArrowUpRight class="inline h-3 w-3" /></button>
                  <span v-else class="text-[10px] text-muted-foreground">{{ t('community.workspace.referenceOnly') }}</span>
                  <button v-if="isAdmin || res.shared_by === auth.user?.id" type="button" class="rounded-lg p-1 text-muted-foreground hover:text-destructive" :aria-label="t('community.workspace.removeResource')" @click="removeResource(res.id)"><Trash2 class="h-3.5 w-3.5" /></button>
                </div>
              </div>
            </div>
          </div>

          <!-- TAB 4: MEMBERS (AND ADMIN SETTINGS ONLY FOR FOUNDER/ADMIN) -->
          <div v-else-if="activeTab === 'manage' && detail.is_member" class="space-y-4">
            <div v-if="isAdmin && scopedJoinRequests.length" class="space-y-2.5">
              <h3 class="text-xs font-semibold text-foreground">
                {{ t('community.manage.pendingRequests') }} ({{ scopedJoinRequests.length }})
              </h3>
              <div class="space-y-2">
                <div
                  v-for="req in scopedJoinRequests"
                  :key="req.id"
                  class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.05] p-3 text-xs"
                >
                  <div class="flex min-w-0 items-start gap-2.5">
                    <span
                      class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold overflow-hidden"
                      :class="[avatarClasses[req.avatar_tone], req.avatar_url ? 'cursor-zoom-in' : '']"
                      @click.stop="req.avatar_url && openProfilePhotoPreview({ url: req.avatar_url, name: req.display_name || (req.username ? '@' + req.username : 'Member'), subtitle: req.username ? '@' + req.username : '' })"
                    >
                      <img v-if="req.avatar_url" :src="req.avatar_url" :alt="req.display_name || req.username || ''" class="h-full w-full object-cover" />
                      <template v-else>{{ accountInitials(req.display_name || req.username || '?') }}</template>
                    </span>
                    <div class="min-w-0">
                      <p class="font-medium text-foreground">
                        {{ req.display_name || (req.username ? '@' + req.username : 'Member') }}
                        <span v-if="req.username" class="ml-1 font-mono text-[10px] text-muted-foreground">@{{ req.username }}</span>
                      </p>
                      <p v-if="req.note" class="mt-0.5 text-[11px] text-muted-foreground">“{{ req.note }}”</p>
                    </div>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      class="rounded-lg border border-border/60 px-2.5 py-1 text-[11px] text-muted-foreground hover:text-destructive"
                      :disabled="teamsStore.busy"
                      @click="handleRequestDecision(req.id, 'declined')"
                    >
                      {{ t('community.manage.decline') }}
                    </button>
                    <button
                      type="button"
                      :data-approve-request="req.id"
                      class="rounded-lg bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                      :disabled="teamsStore.busy"
                      @click="handleRequestDecision(req.id, 'approved')"
                    >
                      {{ t('community.manage.approve') }}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Member Roster -->
            <div class="space-y-3">
              <h3 class="text-xs font-semibold text-foreground">{{ t('teams.members') }} ({{ detail.members.length }})</h3>

              <UserSearchPicker
                v-if="isAdmin"
                :placeholder="t('teams.inviteMemberPlaceholder')"
                :action-label="t('social.sendInvite')"
                :exclude-ids="detail.members.map((m) => m.user_id)"
                :disabled="teamsStore.busy"
                @select="inviteMemberByPicker"
              />

              <ul class="divide-y divide-border/40 rounded-xl border border-border/50 bg-background/35 px-3">
                <li
                  v-for="member in detail.members"
                  :key="member.user_id"
                  class="flex items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div class="flex min-w-0 items-center gap-2.5">
                    <span
                      class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold overflow-hidden"
                      :class="[avatarClasses[member.avatar_tone], member.avatar_url ? 'cursor-zoom-in' : '']"
                      @click.stop="member.avatar_url && openProfilePhotoPreview({ url: member.avatar_url, name: member.display_name || (member.username ? '@' + member.username : 'Member'), subtitle: member.username ? '@' + member.username : '' })"
                    >
                      <img v-if="member.avatar_url" :src="member.avatar_url" :alt="member.display_name || member.username || ''" class="h-full w-full object-cover" />
                      <template v-else>{{ accountInitials(member.display_name || member.username || '?') }}</template>
                    </span>
                    <div class="min-w-0">
                      <p class="truncate font-medium">
                        {{ member.display_name || (member.username ? '@' + member.username : 'Member') }}
                      </p>
                      <p v-if="member.username" class="truncate font-mono text-[10px] text-muted-foreground">@{{ member.username }}</p>
                    </div>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <span class="rounded bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                      {{ t(`teams.roles.${member.role}`) }}
                    </span>
                    <button
                      v-if="isAdmin && member.role !== 'owner' && member.user_id !== auth.user?.id && (detail.my_role === 'owner' || member.role !== 'admin')"
                      type="button"
                      class="rounded p-1 text-muted-foreground hover:text-destructive"
                      :aria-label="t('sharing.removeMember')"
                      @click="removeMember(member.user_id)"
                    >
                      <UserMinus class="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              </ul>
            </div>

            <!-- Admin-Only Group Settings & Image Editor -->
            <details v-if="isAdmin" class="border-t border-border/40 pt-3">
              <summary class="cursor-pointer text-xs font-semibold">{{ t('community.manage.settingsTitle') }}</summary>
              <form class="mt-4 space-y-4" @submit.prevent="saveGroupSettings">

              <div class="space-y-1.5">
                <span class="block text-[11px] text-muted-foreground">{{ t('community.imageLabel') }}</span>
                <GroupImagePicker
                  v-model="settingsForm.avatarUrl"
                  v-model:tone="settingsForm.avatarTone"
                  :preview-name="settingsForm.name"
                />
              </div>

              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label class="space-y-1 text-xs">
                  <span class="text-[11px] text-muted-foreground">{{ t('community.manage.nameLabel') }}</span>
                  <input v-model="settingsForm.name" type="text" maxlength="80" required class="h-8 w-full rounded-xl border border-border/60 bg-background/60 px-3 text-xs outline-none focus:border-primary/50" />
                </label>
                <div class="space-y-1 text-xs">
                  <span class="block text-[11px] text-muted-foreground">{{ t('community.manage.categoryLabel') }}</span>
                  <CustomSelect v-model="settingsForm.category" :options="categorySelectOptions" size="sm" />
                </div>
                <div class="space-y-1 text-xs">
                  <span class="block text-[11px] text-muted-foreground">{{ t('community.manage.visibilityLabel') }}</span>
                  <CustomSelect v-model="settingsForm.visibility" :options="visibilityOptions" size="sm" />
                </div>
                <div class="space-y-1 text-xs">
                  <span class="block text-[11px] text-muted-foreground">{{ t('community.manage.joinPolicyLabel') }}</span>
                  <CustomSelect
                    v-model="settingsForm.joinPolicy"
                    :options="joinPolicyOptions"
                    size="sm"
                    :disabled="settingsForm.visibility === 'private'"
                  />
                </div>
                <label class="space-y-1 text-xs">
                  <span class="text-[11px] text-muted-foreground">{{ t('community.manage.maxMembersLabel') }}</span>
                  <input v-model.number="settingsForm.maxMembers" type="number" min="2" max="500" class="h-8 w-full rounded-xl border border-border/60 bg-background/60 px-3 text-xs outline-none" />
                </label>
                <label class="space-y-1 text-xs">
                  <span class="text-[11px] text-muted-foreground">{{ t('community.manage.weeklyGoalLabel') }}</span>
                  <input v-model.number="settingsForm.weeklyFocusGoalMinutes" type="number" min="0" max="100000" step="30" class="h-8 w-full rounded-xl border border-border/60 bg-background/60 px-3 text-xs outline-none" />
                </label>
              </div>
              <label class="block space-y-1 text-xs">
                <span class="text-[11px] text-muted-foreground">{{ t('community.manage.descLabel') }}</span>
                <input v-model="settingsForm.description" type="text" maxlength="240" class="h-8 w-full rounded-xl border border-border/60 bg-background/60 px-3 text-xs outline-none focus:border-primary/50" />
              </label>
              <label class="block space-y-1 text-xs">
                <span class="text-[11px] text-muted-foreground">{{ t('community.manage.tagsLabel') }}</span>
                <input v-model="settingsForm.tagsText" type="text" maxlength="140" class="h-8 w-full rounded-xl border border-border/60 bg-background/60 px-3 text-xs outline-none focus:border-primary/50" />
              </label>
              <label class="block space-y-1 text-xs">
                <span class="text-[11px] text-muted-foreground">{{ t('community.manage.announcementLabel') }}</span>
                <textarea v-model="settingsForm.pinnedAnnouncement" rows="3" maxlength="2000" class="w-full rounded-xl border border-border/60 bg-background/60 p-3 text-xs outline-none focus:border-primary/50" />
              </label>
              <div class="flex justify-end">
                <button
                  type="submit"
                  class="inline-flex h-8 items-center rounded-xl bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-45"
                  :disabled="teamsStore.busy || !settingsForm.name.trim()"
                >
                  {{ t('community.manage.saveSettings') }}
                </button>
              </div>
              </form>
            </details>

            <!-- Membership / Leave Footer -->
            <div v-if="detail.is_member" class="flex flex-wrap items-center justify-between gap-3 border-t border-border/40 pt-4 text-xs">
              <div class="min-w-0">
                <p class="font-medium text-foreground">{{ t('community.dangerZoneTitle') }}</p>
                <p class="mt-0.5 text-[11px] text-muted-foreground">
                  {{
                    detail.my_role === 'owner'
                      ? t('community.ownerDeleteHint')
                      : t('community.leaveConfirm')
                  }}
                </p>
              </div>
              <button
                v-if="detail.my_role === 'owner'"
                type="button"
                class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-destructive/30 px-3 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-45"
                :disabled="teamsStore.busy"
                @click="confirmDeleteGroup(detail.id)"
              >
                <Trash2 class="h-3.5 w-3.5" />
                {{ t('community.deleteGroup') }}
              </button>
              <button
                v-else
                type="button"
                class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border border-destructive/30 px-3 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-45"
                :disabled="teamsStore.busy"
                @click="confirmLeaveGroup(detail.id)"
              >
                <LogOut class="h-3.5 w-3.5" />
                {{ t('community.leaveGroup') }}
              </button>
            </div>
          </div>
        </div>
      </section>
    </template>

    <div
      v-if="requestModalTarget"
      class="fixed inset-0 z-[90] flex items-center justify-center bg-foreground/25 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      :aria-label="t('community.requestNotePromptTitle')"
      @click.self="requestModalTarget = null"
    >
      <form
        class="w-full max-w-md space-y-3 rounded-2xl border border-border/70 bg-card p-5 shadow-2xl"
        @submit.prevent="submitJoinRequest"
      >
        <header class="flex items-center justify-between border-b border-border/45 pb-3">
          <div>
            <h2 class="text-sm font-semibold text-foreground">{{ t('community.requestNotePromptTitle') }}</h2>
            <p class="text-[11px] text-muted-foreground">{{ requestModalTarget.name }}</p>
          </div>
          <button type="button" class="rounded-lg p-1 text-muted-foreground hover:text-foreground" :aria-label="t('common.close')" @click="requestModalTarget = null">
            <X class="h-4 w-4" />
          </button>
        </header>

        <textarea
          v-model="requestNote"
          rows="3"
          maxlength="280"
          class="w-full rounded-xl border border-border/60 bg-background/60 p-3 text-xs outline-none focus:border-primary/50"
          :placeholder="t('community.requestNotePlaceholder')"
        />

        <footer class="flex justify-end gap-2 pt-1">
          <button type="button" class="h-8 rounded-xl border border-border/60 px-3.5 text-xs text-muted-foreground hover:text-foreground" @click="requestModalTarget = null">
            {{ t('common.cancel') }}
          </button>
          <button type="submit" class="h-8 rounded-xl bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-45" :disabled="teamsStore.busy">
            {{ t('community.sendRequest') }}
          </button>
        </footer>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import {
  ArrowLeft,
  ArrowUpRight,
  Copy,
  Flame,
  Info,
  FolderKanban,
  Lock,
  LogOut,
  MessageSquare,
  Pin,
  Plus,
  Trash2,
  UserMinus,
  Users,
  X,
} from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/auth'
import { useFocusRoomsStore } from '@/stores/focusRooms'
import VoiceRoomLobby from '@/components/ui/VoiceRoomLobby.vue'
import {
  useTeamsStore,
  type GroupActivityEvent,
  type GroupCategory,
  type GroupJoinPolicy,
  type GroupVisibility,
  type LeaderboardPeriod,
} from '@/stores/teams'
import { useUIStore } from '@/stores/ui'
import { useWorkspacesStore } from '@/stores/workspaces'
import { accountInitials, avatarClasses, openProfilePhotoPreview, type AvatarTone } from '@/lib/accountProfile'
import { isValidGroupAvatarUrl } from '@/lib/communityCovers'
import CustomSelect from '@/components/ui/CustomSelect.vue'
import GroupAvatar from '@/components/ui/GroupAvatar.vue'
import GroupImagePicker from '@/components/ui/GroupImagePicker.vue'
import UserSearchPicker from '@/components/ui/UserSearchPicker.vue'
import type { ProfileSearchHit } from '@/stores/profile'

const props = withDefaults(defineProps<{ embedded?: boolean; teamId?: string | null }>(), { embedded: false, teamId: null })
const emit = defineEmits<{ 'enter-workspace': [module: string]; close: []; 'open-chat': [teamId: string] }>()

const { t, locale } = useI18n()
const auth = useAuthStore()
const teamsStore = useTeamsStore()
const focusRooms = useFocusRoomsStore()
const workspaces = useWorkspacesStore()
const ui = useUIStore()

const groupCategories: GroupCategory[] = ['general', 'exam', 'coding', 'language', 'academic', 'business', 'design']
const leaderboardPeriods: LeaderboardPeriod[] = ['day', 'week', 'all']
const categorySelectOptions = computed(() =>
  groupCategories.map((c) => ({ value: c, label: t(`community.categories.${c}`) })),
)
const visibilityOptions = computed(() =>
  (['public', 'unlisted', 'private'] as GroupVisibility[]).map((v) => ({
    value: v,
    label: t(`community.visibility.${v}`),
  })),
)
const joinPolicyOptions = computed(() =>
  (['open', 'approval', 'invite_only'] as GroupJoinPolicy[]).map((p) => ({
    value: p,
    label: t(`community.joinPolicy.${p}`),
  })),
)
const activeTab = ref<'leaderboard' | 'workspace' | 'manage'>('leaderboard')
const searchInput = ref('')
const showNewProjectForm = ref(false)
const newProjectName = ref('')
const projectBusy = ref(false)
const focusOpening = ref(false)
let disposed = false
onBeforeUnmount(() => { disposed = true })

const requestModalTarget = ref<{ id: string; name: string } | null>(null)
const requestNote = ref('')

const settingsForm = reactive({
  name: '',
  description: '',
  avatarTone: 'indigo' as AvatarTone,
  avatarUrl: '',
  category: 'general' as GroupCategory,
  visibility: 'public' as GroupVisibility,
  joinPolicy: 'open' as GroupJoinPolicy,
  maxMembers: 50,
  weeklyFocusGoalMinutes: 600,
  tagsText: '',
  pinnedAnnouncement: '',
})

const detail = computed(() => teamsStore.selectedGroupDetail?.id === props.teamId ? teamsStore.selectedGroupDetail : null)
const isAdmin = computed(() => Boolean(detail.value?.is_member && (detail.value.my_role === 'owner' || detail.value.my_role === 'admin')))
const canContribute = computed(() => Boolean(detail.value?.is_member && ['owner', 'admin', 'member'].includes(detail.value.my_role || '')))
const scopedJoinRequests = computed(() => teamsStore.joinRequests.filter(request => request.team_id === props.teamId))
const rankedMembers = computed(() => (detail.value?.leaderboard || []).filter(entry => entry.focus_seconds > 0))
// Join events already have an authoritative system-message timeline in the group chat.
const overviewActivity = computed(() => (detail.value?.activity_events || []).filter(event => event.event_type !== 'member_joined'))
const visibleResources = computed(() => (detail.value?.shared_resources || []).filter(resource => !resource.project_id || !detail.value?.projects.some(project => project.id === resource.project_id)))
const weeklyGoalPercent = computed(() => {
  const goal = (detail.value?.weekly_focus_goal_minutes || 0) * 60
  return goal > 0 ? Math.min(100, Math.round((detail.value?.weekly_team_focus_seconds || 0) / goal * 100)) : 0
})
const visibleGroupTabs = computed(() => [
  { id: 'leaderboard' as const, label: t('community.tabs.overview'), icon: Info },
  ...(detail.value?.is_member ? [
    { id: 'workspace' as const, label: t('community.tabs.shared'), icon: FolderKanban },
    { id: 'manage' as const, label: t('teams.members'), icon: Users },
  ] : []),
])
watch(() => props.teamId, () => {
  activeTab.value = 'leaderboard'
  showNewProjectForm.value = false
  newProjectName.value = ''
  requestModalTarget.value = null
})
watch(() => detail.value?.is_member, member => {
  if (!member) activeTab.value = 'leaderboard'
})

watch(
  detail,
  (val) => {
    if (!val) return
    settingsForm.name = val.name
    settingsForm.description = val.description
    settingsForm.avatarTone = val.avatar_tone
    settingsForm.avatarUrl = val.avatar_url
    settingsForm.category = val.category
    settingsForm.visibility = val.visibility
    settingsForm.joinPolicy = val.join_policy
    settingsForm.maxMembers = val.max_members
    settingsForm.weeklyFocusGoalMinutes = val.weekly_focus_goal_minutes
    settingsForm.tagsText = val.tags.join(', ')
    settingsForm.pinnedAnnouncement = val.pinned_announcement
  },
  { immediate: true },
)

watch(
  () => settingsForm.visibility,
  (vis) => {
    if (vis === 'private') settingsForm.joinPolicy = 'invite_only'
  },
)

function parseTags(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim().replace(/^#+/, ''))
    .filter(Boolean)
    .slice(0, 8)
}

function formatHoursRaw(seconds: number): string {
  return (Math.max(0, seconds) / 3600).toFixed(1)
}

function formatHours(seconds: number): string {
  return t('community.focusHoursBadge', { hours: formatHoursRaw(seconds) })
}

function formatDateTime(value: string): string {
  if (!value || Number.isNaN(new Date(value).getTime())) return ''
  return new Date(value).toLocaleString(locale.value === 'tr' ? 'tr-TR' : 'en-US', {
    dateStyle: 'short',
    timeStyle: 'short',
  })
}

function formatActivityEvent(ev: GroupActivityEvent): string {
  const actor = ev.actor_username ? `@${ev.actor_username}` : ev.actor_name || t('social.someone')
  const title = String(ev.payload?.title || '')
  const hours = Number(ev.payload?.total_hours || 0)
  return t(`community.activity.${ev.event_type}`, { actor, title, hours })
}

function showErrorToast(code?: string) {
  if (!code) return
  ui.addToast(t(`community.errors.${code}`, t('sharing.errors.SAVE_FAILED')), 'error')
}

function exitGroupWindow() {
  emit('close')
}

async function copyGroupCode(code: string | null) {
  if (!code || typeof navigator === 'undefined' || !navigator.clipboard) return
  try {
    await navigator.clipboard.writeText(code)
    ui.addToast(t('community.codeCopied'), 'success')
  } catch {
    /* ignore clipboard permission errors */
  }
}

async function handleJoinAndEnter(teamId: string) {
  const res = await teamsStore.joinOrRequestGroup({ teamId })
  if (res.success) {
    ui.addToast(t(res.status === 'pending' ? 'community.requestSentToast' : 'community.joinedToast'), 'success')
  } else {
    showErrorToast(res.code)
  }
}

function openRequestModal(id: string, name: string) {
  requestNote.value = ''
  requestModalTarget.value = { id, name }
}

async function submitJoinRequest() {
  if (!requestModalTarget.value) return
  const target = requestModalTarget.value
  const res = await teamsStore.joinOrRequestGroup({ teamId: target.id, note: requestNote.value.trim() })
  requestModalTarget.value = null
  if (res.success) {
    ui.addToast(t('community.requestSentToast'), 'success')
  } else {
    showErrorToast(res.code)
  }
}

async function confirmLeaveGroup(teamId: string) {
  const ok = await ui.showConfirm(
    t('community.leaveGroup'),
    t('community.leaveConfirm'),
    t('community.leaveGroup'),
    t('common.cancel'),
  )
  if (!ok || disposed || props.teamId !== teamId) return
  const res = await teamsStore.leaveGroup(teamId)
  if (res.success) {
    if (!disposed) emit('close')
    ui.addToast(t('community.leftToast'), 'info')
  } else {
    showErrorToast(res.code)
  }
}

async function confirmDeleteGroup(teamId: string) {
  const ok = await ui.showConfirm(
    t('community.deleteGroup'),
    t('community.deleteGroupConfirm'),
    t('community.deleteGroup'),
    t('common.cancel'),
  )
  if (!ok || disposed || props.teamId !== teamId) return
  const res = await teamsStore.deleteGroup(teamId)
  if (res.success) {
    if (!disposed) emit('close')
    ui.addToast(t('community.deleteGroupToast'), 'info')
  } else {
    showErrorToast(res.code)
  }
}

async function launchGroupFocusRoom(teamId: string) {
  if (!detail.value?.is_member || focusOpening.value || focusRooms.busy) return
  if (focusRooms.activeRoom?.id && focusRooms.activeRoom.id === detail.value.default_focus_room_id && focusRooms.activeRoom.status !== 'ended') {
    focusRooms.dialogOpen = true
    return
  }
  // This opens the actual server-backed shared countdown; it never writes a cosmetic global focus status.
  // Starting/resuming the timer remains the room host's explicit action in FocusRoomDialog.
  focusOpening.value = true
  try {
    const res = await teamsStore.openGroupFocusRoom(teamId)
    if (disposed || props.teamId !== teamId) return
    if (!res.success || !res.room || typeof res.room.id !== 'string') {
      showErrorToast(res.code || 'SAVE_FAILED')
      return
    }
    const opened = await focusRooms.openRoom(res.room.id)
    if (disposed || props.teamId !== teamId) return
    if (!opened.success || focusRooms.activeRoom?.id !== res.room.id) {
      showErrorToast(opened.code || 'SAVE_FAILED')
      return
    }
    focusRooms.dialogOpen = true
  } finally {
    focusOpening.value = false
  }
}

function openGroupChat(teamId: string) {
  if (detail.value?.is_member) emit('open-chat', teamId)
}

async function createSharedProject() {
  const teamId = detail.value?.id
  if (!teamId || !canContribute.value || !newProjectName.value.trim() || !workspaces.activeId || projectBusy.value) return
  projectBusy.value = true
  try {
    // A team-owned work project is already returned by get_community_group_detail;
    // a second title-only share row was redundant and could fail after creation.
    const { error } = await supabase.rpc('work_mutate', {
      wid: workspaces.activeId,
      entity: 'project',
      operation: 'create',
      rid: crypto.randomUUID(),
      payload: { name: newProjectName.value.trim(), team_id: teamId },
      expected_version: null,
    })
    if (error) throw error
    if (!disposed && props.teamId === teamId) {
      newProjectName.value = ''
      showNewProjectForm.value = false
      await teamsStore.loadGroupDetail(teamId)
    }
    ui.addToast(t('community.workspace.projectCreatedToast'), 'success')
  } catch {
    ui.addToast(t('sharing.errors.SAVE_FAILED'), 'error')
  } finally {
    projectBusy.value = false
  }
}

async function removeResource(id: string) {
  const ok = await ui.showConfirm(t('community.workspace.removeResource'), t('community.workspace.removeResource'), t('community.workspace.removeResource'), t('common.cancel'))
  if (!ok || disposed) return
  const res = await teamsStore.removeSharedResource(id)
  if (!res.success) showErrorToast(res.code)
}

async function removeMember(userId: string) {
  const teamId = detail.value?.id
  if (!teamId || !isAdmin.value) return
  const ok = await ui.showConfirm(t('sharing.removeMember'), t('community.removeMemberConfirm'), t('sharing.removeMember'), t('common.cancel'))
  if (!ok || disposed || props.teamId !== teamId) return
  const res = await teamsStore.removeMember(teamId, userId)
  if (!res.success) showErrorToast(res.code)
}

function openModuleWorkspace(module: string, view?: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workspace-open-item', { detail: { module, view } }))
  } else {
    emit('enter-workspace', module)
  }
}

async function handleRequestDecision(requestId: string, decision: 'approved' | 'declined') {
  const res = await teamsStore.respondJoinRequest(requestId, decision)
  if (res.success) {
    ui.addToast(
      t(decision === 'approved' ? 'community.manage.approvedToast' : 'community.manage.declinedToast'),
      'success',
    )
  } else {
    showErrorToast(res.code)
  }
}

async function inviteMemberByPicker(user: ProfileSearchHit) {
  if (!detail.value) return
  const res = await teamsStore.inviteMember(detail.value.id, user.id, 'member')
  if (res.success) ui.addToast(t('social.inviteSentTo', { handle: `@${user.username}` }), 'success')
  else ui.addToast(t(`social.errors.${res.code}`, t('sharing.errors.SAVE_FAILED')), 'error')
}

async function saveGroupSettings() {
  if (!detail.value || !settingsForm.name.trim()) return
  if (!isValidGroupAvatarUrl(settingsForm.avatarUrl)) {
    showErrorToast('INVALID_AVATAR_URL')
    return
  }
  const res = await teamsStore.updateGroupSettings(detail.value.id, {
    name: settingsForm.name.trim(),
    description: settingsForm.description.trim(),
    avatarTone: settingsForm.avatarTone,
    avatarUrl: settingsForm.avatarUrl.trim(),
    category: settingsForm.category,
    visibility: settingsForm.visibility,
    joinPolicy: settingsForm.joinPolicy,
    maxMembers: settingsForm.maxMembers,
    weeklyFocusGoalMinutes: settingsForm.weeklyFocusGoalMinutes,
    tags: parseTags(settingsForm.tagsText),
    pinnedAnnouncement: settingsForm.pinnedAnnouncement.trim(),
  })
  if (res.success) ui.addToast(t('community.manage.savedToast'), 'success')
  else showErrorToast(res.code)
}

</script>

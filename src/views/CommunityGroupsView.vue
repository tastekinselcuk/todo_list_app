<template>
  <div
    :class="[
      'page-width-transition mx-auto w-full min-w-0 space-y-4 pb-10',
      settings.isFullScreen ? 'max-w-[98%]' : 'max-w-[1380px]',
    ]"
  >
    <p v-if="teamsStore.unavailable" class="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300">
      {{ t('teams.setupPending') }}
    </p>

    <!-- =================================================================== -->
    <!-- LEVEL 1: VOICE ROOMS DISCOVERY & LOBBY                              -->
    <!-- =================================================================== -->
    <template v-else-if="!insideGroupWindow || !detail">
      <VoiceRoomLobby v-model:search="searchInput" />
    </template>

    <!-- =================================================================== -->
    <!-- LEVEL 2: DEDICATED GROUP WINDOW (FULL WORKSPACE INSIDE THE GROUP)    -->
    <!-- =================================================================== -->
    <template v-else>
      <!-- Top Back Navigation Bar -->
      <div class="flex items-center justify-between gap-3">
        <button
          type="button"
          data-back-to-groups
          class="group inline-flex h-9 items-center gap-2 rounded-xl border border-border/60 bg-card/70 px-3.5 text-xs font-medium text-foreground transition-all hover:border-border hover:bg-card hover:shadow-xs"
          @click="exitGroupWindow"
        >
          <ArrowLeft class="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
          <span>{{ t('community.backToGroups') }}</span>
        </button>

        <button
          v-if="detail.group_code"
          type="button"
          class="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border/60 bg-card/60 px-3 font-mono text-xs text-muted-foreground transition-all hover:border-primary/40 hover:bg-card hover:text-foreground"
          :title="t('community.copyCode')"
          @click="copyGroupCode(detail.group_code)"
        >
          <span class="text-primary/70">#</span>
          <span class="font-semibold">{{ detail.group_code }}</span>
          <Copy class="ml-1 h-3.5 w-3.5 opacity-60" />
        </button>
      </div>

      <!-- Unified Group Workspace Card -->
      <section class="overflow-hidden rounded-2xl border border-border/60 bg-card/70 shadow-sm backdrop-blur-md">
        <!-- Compact & Premium Hero Header -->
        <div class="border-b border-border/40 p-4.5 sm:p-6">
          <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex min-w-0 items-center gap-4">
              <GroupAvatar :name="detail.name" :tone="detail.avatar_tone" :url="detail.avatar_url" size="lg" class="shadow-sm shrink-0" />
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
                  <span class="text-border/60">•</span>
                  <span
                    class="inline-flex items-center gap-1.5"
                    :class="liveMembers.length > 0 ? 'text-emerald-600 dark:text-emerald-400 font-medium' : ''"
                  >
                    <span
                      class="h-2 w-2 rounded-full"
                      :class="liveMembers.length > 0 ? 'bg-emerald-500 animate-pulse motion-reduce:animate-none' : 'bg-muted-foreground/40'"
                    />
                    <strong class="font-semibold">{{ liveMembers.length }}</strong>
                    <span>{{ uiCopy.liveNowSuffix }}</span>
                  </span>
                  <span class="text-border/60">•</span>
                  <span class="inline-flex items-center gap-1.5">
                    <Clock class="h-3.5 w-3.5 text-primary/70" />
                    <strong class="font-semibold text-foreground">{{ formatHours(detail.total_focus_seconds) }}</strong>
                  </span>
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
                :disabled="teamsStore.busy"
                @click="launchGroupFocusRoom(detail.id)"
              >
                <Flame class="h-4 w-4" />
                {{ t('community.openFocusRoom') }}
              </button>
              <button
                v-if="detail.is_member"
                type="button"
                data-open-group-chat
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
            </div>
          </div>
        </div>

        <!-- Group Internal Tabs Navigation -->
        <nav class="flex items-center gap-1 border-b border-border/40 px-4 pt-1 sm:px-6" role="tablist">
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
        <div class="p-4 sm:p-6">
          <!-- TAB 1: LIVE STUDY DESK & LEADERBOARD (2-COLUMN PREMIUM WORKSPACE) -->
          <div v-if="activeTab === 'leaderboard'" class="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <!-- LEFT MAIN COLUMN: Live Desk & Leaderboard -->
            <div class="space-y-6 lg:col-span-8">
              <!-- Live Study Desk Card -->
              <div class="space-y-4 rounded-2xl border border-border/60 bg-muted/[0.12] p-4.5 sm:p-5">
                <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div class="flex items-center gap-2.5">
                    <span
                      class="flex h-7 w-7 items-center justify-center rounded-xl"
                      :class="liveMembers.length ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' : 'bg-muted text-muted-foreground'"
                    >
                      <span class="h-2 w-2 rounded-full" :class="liveMembers.length ? 'bg-emerald-500 animate-pulse' : 'bg-muted-foreground/40'" />
                    </span>
                    <h2 class="text-xs font-bold uppercase tracking-wider text-foreground">
                      {{ t('community.liveDeskTitle') }}
                    </h2>
                    <span
                      v-if="liveMembers.length"
                      class="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400"
                    >
                      {{ liveMembers.length }} aktif
                    </span>
                  </div>

                  <!-- Member Study Desk Control -->
                  <form v-if="detail.is_member" class="flex items-center gap-2" @submit.prevent="toggleDeskPresence">
                    <input
                      v-if="!amIFocusing"
                      v-model="myDeskTopic"
                      type="text"
                      maxlength="120"
                      class="h-10 w-52 sm:w-64 rounded-xl border border-border/70 bg-background/80 px-3.5 text-xs outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-primary/60 focus:ring-1 focus:ring-primary/40"
                      :placeholder="t('community.myStudyTopicPlaceholder')"
                    />
                    <button
                      type="submit"
                      class="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-xs font-medium shadow-xs transition-all"
                      :class="
                        amIFocusing
                          ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'
                          : 'bg-primary text-primary-foreground hover:opacity-90'
                      "
                    >
                      <Flame v-if="!amIFocusing" class="h-4 w-4" />
                      <span>{{ amIFocusing ? t('community.leaveDesk') : t('community.sitAtDesk') }}</span>
                    </button>
                  </form>
                </div>

                <!-- Active Members Grid or Inviting Empty State -->
                <div v-if="liveMembers.length" class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div
                    v-for="member in liveMembers"
                    :key="member.user_id"
                    class="group flex items-center gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-3 text-xs transition-all hover:border-emerald-500/40 hover:bg-emerald-500/[0.08]"
                  >
                    <span
                      class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-semibold shadow-xs overflow-hidden"
                      :class="[avatarClasses[member.avatar_tone], member.avatar_url ? 'cursor-zoom-in' : '']"
                      @click.stop="member.avatar_url && openProfilePhotoPreview({ url: member.avatar_url, name: member.display_name || (member.username ? '@' + member.username : 'Member'), subtitle: member.focus_label })"
                    >
                      <img v-if="member.avatar_url" :src="member.avatar_url" :alt="member.display_name || member.username || ''" class="h-full w-full object-cover" />
                      <template v-else>{{ accountInitials(member.display_name || member.username || '?') }}</template>
                    </span>
                    <div class="min-w-0 flex-1">
                      <div class="flex items-center gap-1.5">
                        <p class="truncate font-semibold text-foreground">
                          {{ member.display_name || (member.username ? '@' + member.username : 'Member') }}
                        </p>
                        <span class="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      </div>
                      <p class="truncate text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                        {{ member.focus_label || t('community.leaderboard.liveNowTitle') }}
                      </p>
                    </div>
                  </div>
                </div>

                <div v-else class="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/60 bg-background/30 py-6 text-center">
                  <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-muted/60 text-muted-foreground">
                    <Flame class="h-4 w-4 opacity-60" />
                  </div>
                  <p class="mt-2 text-xs font-medium text-foreground">Masa şu an boş</p>
                  <p class="mt-0.5 text-[11px] text-muted-foreground">İlk oturan sen ol ve grup çalışmasını başlat.</p>
                </div>
              </div>

              <!-- Ranked Leaderboard Card -->
              <div class="space-y-4 rounded-2xl border border-border/60 bg-muted/[0.12] p-4.5 sm:p-5">
                <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 pb-3.5">
                  <div class="flex items-center gap-2">
                    <Trophy class="h-4 w-4 text-amber-500" />
                    <h3 class="text-xs font-bold uppercase tracking-wider text-foreground">
                      Sıralama
                    </h3>
                  </div>

                  <!-- Period Filter Pills -->
                  <div class="flex items-center gap-1 rounded-xl bg-muted/60 p-1 text-xs">
                    <button
                      v-for="p in leaderboardPeriods"
                      :key="p"
                      type="button"
                      class="rounded-lg px-3 py-1.5 text-xs font-medium transition-all"
                      :class="
                        teamsStore.leaderboardPeriod === p
                          ? 'bg-background text-foreground shadow-xs font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      "
                      @click="teamsStore.loadGroupDetail(detail.id, p)"
                    >
                      {{ t(`community.leaderboard.${p}`) }}
                    </button>
                  </div>
                </div>

                <!-- Leaderboard Rows -->
                <ul v-if="detail.leaderboard.length" class="divide-y divide-border/30">
                  <li
                    v-for="(entry, idx) in detail.leaderboard"
                    :key="entry.user_id"
                    class="flex items-center justify-between gap-3 py-3 text-xs transition-colors rounded-xl px-2.5 hover:bg-background/40"
                    :class="entry.user_id === auth.user?.id ? 'bg-primary/[0.04] border border-primary/20' : ''"
                  >
                    <div class="flex min-w-0 items-center gap-3">
                      <!-- Podium Rank Indicator -->
                      <span
                        class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
                        :class="
                          idx === 0
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                            : idx === 1
                              ? 'bg-slate-300/25 text-slate-700 dark:text-slate-300 border border-slate-400/30'
                              : idx === 2
                                ? 'bg-amber-700/15 text-amber-700 dark:text-amber-500 border border-amber-700/30'
                                : 'bg-muted/50 text-muted-foreground'
                        "
                      >
                        {{ idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : idx + 1 }}
                      </span>

                      <!-- Avatar -->
                      <span
                        class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold overflow-hidden"
                        :class="[avatarClasses[entry.avatar_tone], entry.avatar_url ? 'cursor-zoom-in' : '']"
                        @click.stop="entry.avatar_url && openProfilePhotoPreview({ url: entry.avatar_url, name: entry.display_name || (entry.username ? '@' + entry.username : 'Member'), subtitle: entry.username ? '@' + entry.username : '' })"
                      >
                        <img v-if="entry.avatar_url" :src="entry.avatar_url" :alt="entry.display_name || entry.username || ''" class="h-full w-full object-cover" />
                        <template v-else>{{ accountInitials(entry.display_name || entry.username || '?') }}</template>
                      </span>

                      <!-- User Info -->
                      <div class="min-w-0">
                        <div class="flex items-center gap-2">
                          <p class="truncate font-medium text-foreground">
                            {{ entry.display_name || (entry.username ? '@' + entry.username : 'Member') }}
                          </p>
                          <span
                            v-if="entry.user_id === auth.user?.id"
                            class="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary"
                          >
                            Sen
                          </span>
                          <span v-if="entry.is_focusing" class="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" title="Şu an odaklanıyor" />
                        </div>
                        <p v-if="entry.username" class="truncate font-mono text-[10px] text-muted-foreground">@{{ entry.username }}</p>
                      </div>
                    </div>

                    <!-- Focus Time -->
                    <span class="shrink-0 font-mono text-xs font-semibold text-foreground">
                      {{ formatHours(entry.focus_seconds) }}
                    </span>
                  </li>
                </ul>

                <p v-else class="py-8 text-center text-xs text-muted-foreground">
                  {{ t('community.leaderboard.empty') }}
                </p>
              </div>
            </div>

            <!-- RIGHT MOTIVATION & INSIGHTS COLUMN -->
            <div class="space-y-6 lg:col-span-4">
              <!-- Weekly Focus Goal Card -->
              <div
                v-if="detail.weekly_focus_goal_minutes > 0"
                class="space-y-3.5 rounded-2xl border border-border/60 bg-muted/[0.12] p-4.5 sm:p-5"
              >
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-2">
                    <Target class="h-4 w-4 text-primary" />
                    <h3 class="text-xs font-bold uppercase tracking-wider text-foreground">
                      {{ t('community.weeklyGoalTitle') }}
                    </h3>
                  </div>
                  <span class="font-mono text-sm font-bold text-primary">{{ weeklyGoalPercent }}%</span>
                </div>

                <div class="space-y-1.5">
                  <div class="h-2 w-full overflow-hidden rounded-full bg-muted/80">
                    <div
                      class="h-full rounded-full bg-primary transition-all duration-500"
                      :style="{ width: `${weeklyGoalPercent}%` }"
                    />
                  </div>
                  <div class="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>{{ formatHoursRaw(detail.weekly_team_focus_seconds) }} sa</span>
                    <span>{{ (detail.weekly_focus_goal_minutes / 60).toFixed(1) }} sa hedef</span>
                  </div>
                </div>

                <p class="text-[11px] leading-relaxed text-muted-foreground">
                  <span v-if="weeklyGoalPercent >= 100">🎉 Tebrikler! Grubunuz bu haftaki ortak odak hedefine ulaştı!</span>
                  <span v-else-if="weeklyGoalPercent >= 50">🔥 Hedefin yarısından fazlası tamamlandı, harika gidiyorsunuz!</span>
                  <span v-else>💪 Her odaklanma oturumu grubun ortak hedefine katkı sağlar.</span>
                </p>
              </div>

              <!-- Pinned Announcement Card -->
              <div
                v-if="detail.pinned_announcement.trim()"
                class="space-y-2.5 rounded-2xl border border-primary/25 bg-primary/[0.035] p-4.5 sm:p-5"
              >
                <div class="flex items-center gap-2 text-primary">
                  <Pin class="h-4 w-4" />
                  <h3 class="text-xs font-bold uppercase tracking-wider">
                    Grup Duyurusu
                  </h3>
                </div>
                <p class="whitespace-pre-line text-xs leading-relaxed text-foreground/90">
                  {{ detail.pinned_announcement }}
                </p>
              </div>
            </div>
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
                  v-if="detail.is_member"
                  type="button"
                  class="inline-flex h-8 items-center gap-1 rounded-xl border border-border/60 bg-background/60 px-2.5 text-[11px] font-medium text-foreground hover:border-primary/40 hover:text-primary"
                  @click="showNewProjectForm = !showNewProjectForm"
                >
                  <Plus class="h-3.5 w-3.5" />
                  {{ t('community.workspace.newProjectButton') }}
                </button>
              </div>

              <form v-if="detail.is_member && showNewProjectForm" class="flex gap-2" @submit.prevent="createSharedProject">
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
                    {{ t('community.workspace.openInTasks') }}
                    <ArrowUpRight class="h-3 w-3" />
                  </button>
                </div>
              </div>
              <p v-else class="py-3 text-xs text-muted-foreground">{{ t('community.workspace.noProjects') }}</p>
            </div>

            <!-- Shared Resources -->
            <div class="space-y-3 border-t border-border/40 pt-5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 class="text-xs font-semibold text-foreground">{{ t('community.workspace.resourcesTitle') }}</h3>
                  <p class="text-[11px] text-muted-foreground">{{ t('community.workspace.resourcesHint') }}</p>
                </div>
                <button
                  v-if="detail.is_member"
                  type="button"
                  class="inline-flex h-8 items-center gap-1 rounded-xl border border-border/60 bg-background/60 px-2.5 text-[11px] font-medium text-foreground hover:border-primary/40 hover:text-primary"
                  @click="showShareResourceForm = !showShareResourceForm"
                >
                  <Plus class="h-3.5 w-3.5" />
                  {{ t('community.workspace.newResourceButton') }}
                </button>
              </div>

              <form
                v-if="detail.is_member && showShareResourceForm"
                class="grid grid-cols-1 gap-2 rounded-xl border border-border/50 bg-muted/20 p-3 sm:grid-cols-12"
                @submit.prevent="shareResource"
              >
                <div class="sm:col-span-4">
                  <CustomSelect
                    v-model="resourceModule"
                    :options="resourceModuleOptions"
                    size="sm"
                    :aria-label="t('community.workspace.resourceModule')"
                  />
                </div>
                <input
                  v-model="resourceTitle"
                  type="text"
                  maxlength="120"
                  required
                  class="h-8 rounded-xl border border-border/60 bg-background/70 px-3 text-xs outline-none focus:border-primary/50 sm:col-span-4"
                  :placeholder="t('community.workspace.resourceTitlePlaceholder')"
                />
                <input
                  v-model="resourceDesc"
                  type="text"
                  maxlength="300"
                  class="h-8 rounded-xl border border-border/60 bg-background/70 px-3 text-xs outline-none focus:border-primary/50 sm:col-span-2"
                  :placeholder="t('community.workspace.resourceDescPlaceholder')"
                />
                <button
                  type="submit"
                  class="h-8 rounded-xl bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-45 sm:col-span-2"
                  :disabled="teamsStore.busy || !resourceTitle.trim()"
                >
                  {{ t('common.add') }}
                </button>
              </form>

              <div v-if="detail.shared_resources.length" class="divide-y divide-border/40 rounded-xl border border-border/50 bg-background/35">
                <div
                  v-for="res in detail.shared_resources"
                  :key="res.id"
                  class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                >
                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2">
                      <span class="rounded-md bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                        {{ t(`workspace.modules.${res.module}Name`) }}
                      </span>
                      <p class="truncate text-xs font-medium text-foreground">{{ res.title }}</p>
                    </div>
                    <p v-if="res.description" class="mt-0.5 text-[11px] text-muted-foreground">{{ res.description }}</p>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      class="inline-flex h-7 items-center gap-1 rounded-lg border border-border/60 bg-background/70 px-2.5 text-[11px] font-medium text-foreground hover:border-primary/40 hover:text-primary"
                      @click="openModuleWorkspace(res.module)"
                    >
                      {{ t('community.workspace.openModule') }}
                      <ArrowUpRight class="h-3 w-3" />
                    </button>
                    <button
                      v-if="isAdmin || res.shared_by === auth.user?.id"
                      type="button"
                      class="rounded-lg p-1 text-muted-foreground hover:text-destructive"
                      :title="t('community.workspace.removeResource')"
                      :aria-label="t('community.workspace.removeResource')"
                      @click="teamsStore.removeSharedResource(res.id)"
                    >
                      <Trash2 class="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
              <p v-else class="py-3 text-xs text-muted-foreground">{{ t('community.workspace.noResources') }}</p>
            </div>
          </div>

          <!-- TAB 3: STRUCTURED ACTIVITY STREAM (NON-CHAT) -->
          <div v-else-if="activeTab === 'activity'">
            <div v-if="detail.activity_events.length" class="divide-y divide-border/40">
              <div
                v-for="ev in detail.activity_events"
                :key="ev.id"
                class="flex items-start justify-between gap-3 py-2.5 text-xs"
              >
                <div class="flex min-w-0 items-start gap-2.5">
                  <span class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary/70" />
                  <div class="min-w-0">
                    <p class="leading-snug text-foreground">{{ formatActivityEvent(ev) }}</p>
                    <p v-if="ev.event_type === 'announcement_updated' && ev.payload?.preview" class="mt-1 text-[11px] text-muted-foreground">
                      “{{ ev.payload.preview }}”
                    </p>
                  </div>
                </div>
                <span class="shrink-0 text-[10px] text-muted-foreground">{{ formatDateTime(ev.created_at) }}</span>
              </div>
            </div>
            <p v-else class="py-6 text-center text-xs text-muted-foreground">{{ t('community.activity.empty') }}</p>
          </div>

          <!-- TAB 4: MEMBERS (AND ADMIN SETTINGS ONLY FOR FOUNDER/ADMIN) -->
          <div v-else class="space-y-5">
            <div v-if="isAdmin && teamsStore.joinRequests.length" class="space-y-2.5">
              <h3 class="text-xs font-semibold text-foreground">
                {{ t('community.manage.pendingRequests') }} ({{ teamsStore.joinRequests.length }})
              </h3>
              <div class="space-y-2">
                <div
                  v-for="req in teamsStore.joinRequests"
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
                      v-if="isAdmin && member.role !== 'owner'"
                      type="button"
                      class="rounded p-1 text-muted-foreground hover:text-destructive"
                      :aria-label="t('sharing.removeMember')"
                      @click="teamsStore.removeMember(detail.id, member.user_id)"
                    >
                      <UserMinus class="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              </ul>
            </div>

            <!-- Admin-Only Group Settings & Image Editor -->
            <form v-if="isAdmin" class="space-y-4 border-t border-border/40 pt-4" @submit.prevent="saveGroupSettings">
              <h3 class="text-xs font-semibold text-foreground">{{ t('community.manage.settingsTitle') }}</h3>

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

    <!-- CREATE GROUP MODAL (With Image Upload / Preset / URL Picker) -->
    <div
      v-if="createModalOpen"
      class="fixed inset-0 z-[90] flex items-center justify-center bg-foreground/25 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      :aria-label="t('community.createModal.title')"
      @click.self="createModalOpen = false"
    >
      <form
        class="max-h-[90dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-border/70 bg-card p-5 shadow-2xl"
        @submit.prevent="submitCreateGroup"
      >
        <header class="flex items-center justify-between border-b border-border/45 pb-3">
          <h2 class="text-sm font-semibold text-foreground">{{ t('community.createModal.title') }}</h2>
          <button type="button" class="rounded-lg p-1 text-muted-foreground hover:text-foreground" :aria-label="t('common.close')" @click="createModalOpen = false">
            <X class="h-4 w-4" />
          </button>
        </header>

        <div class="space-y-1.5">
          <span class="block text-[11px] text-muted-foreground">{{ t('community.imageLabel') }}</span>
          <GroupImagePicker
            v-model="createForm.avatarUrl"
            v-model:tone="createForm.avatarTone"
            :preview-name="createForm.name"
          />
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="space-y-1 text-xs sm:col-span-2">
            <span class="text-[11px] text-muted-foreground">{{ t('community.manage.nameLabel') }}</span>
            <input v-model="createForm.name" type="text" maxlength="80" required class="h-8 w-full rounded-xl border border-border/60 bg-background/60 px-3 text-xs outline-none focus:border-primary/50" />
          </label>
          <div class="space-y-1 text-xs">
            <span class="block text-[11px] text-muted-foreground">{{ t('community.manage.categoryLabel') }}</span>
            <CustomSelect v-model="createForm.category" :options="categorySelectOptions" size="sm" />
          </div>
          <div class="space-y-1 text-xs">
            <span class="block text-[11px] text-muted-foreground">{{ t('community.manage.visibilityLabel') }}</span>
            <CustomSelect v-model="createForm.visibility" :options="visibilityOptions" size="sm" />
          </div>
          <div class="space-y-1 text-xs">
            <span class="block text-[11px] text-muted-foreground">{{ t('community.manage.joinPolicyLabel') }}</span>
            <CustomSelect
              v-model="createForm.joinPolicy"
              :options="joinPolicyOptions"
              size="sm"
              :disabled="createForm.visibility === 'private'"
            />
          </div>
          <label class="space-y-1 text-xs">
            <span class="text-[11px] text-muted-foreground">{{ t('community.manage.maxMembersLabel') }}</span>
            <input v-model.number="createForm.maxMembers" type="number" min="2" max="500" class="h-8 w-full rounded-xl border border-border/60 bg-background/60 px-3 text-xs outline-none" />
          </label>
          <label class="space-y-1 text-xs sm:col-span-2">
            <span class="text-[11px] text-muted-foreground">{{ t('community.manage.descLabel') }}</span>
            <input v-model="createForm.description" type="text" maxlength="240" class="h-8 w-full rounded-xl border border-border/60 bg-background/60 px-3 text-xs outline-none focus:border-primary/50" />
          </label>
          <label class="space-y-1 text-xs sm:col-span-2">
            <span class="text-[11px] text-muted-foreground">{{ t('community.manage.tagsLabel') }}</span>
            <input v-model="createForm.tagsText" type="text" maxlength="140" class="h-8 w-full rounded-xl border border-border/60 bg-background/60 px-3 text-xs outline-none focus:border-primary/50" />
          </label>
        </div>

        <footer class="flex justify-end gap-2 border-t border-border/45 pt-3">
          <button type="button" class="h-8 rounded-xl border border-border/60 px-3.5 text-xs text-muted-foreground hover:text-foreground" @click="createModalOpen = false">
            {{ t('common.cancel') }}
          </button>
          <button type="submit" class="h-8 rounded-xl bg-primary px-4 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-45" :disabled="teamsStore.busy || !createForm.name.trim()">
            {{ t('community.createModal.submit') }}
          </button>
        </footer>
      </form>
    </div>

    <!-- REQUEST JOIN MODAL -->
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
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Clock,
  Copy,
  Flame,
  FolderKanban,
  Lock,
  LogOut,
  MessageSquare,
  Pin,
  Plus,
  Settings2,
  Target,
  Trash2,
  Trophy,
  UserMinus,
  Users,
  X,
} from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/auth'
import { useFocusRoomsStore } from '@/stores/focusRooms'
import VoiceRoomLobby from '@/components/ui/VoiceRoomLobby.vue'
import { useSettingsStore } from '@/stores/settings'
import {
  useTeamsStore,
  type GroupActivityEvent,
  type GroupCategory,
  type GroupJoinPolicy,
  type GroupResourceModule,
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

const emit = defineEmits<{ 'enter-workspace': [module: string] }>()

const { t, locale } = useI18n()
const auth = useAuthStore()
const settings = useSettingsStore()
const teamsStore = useTeamsStore()
const focusRooms = useFocusRoomsStore()
const workspaces = useWorkspacesStore()
const ui = useUIStore()

const groupCategories: GroupCategory[] = ['general', 'exam', 'coding', 'language', 'academic', 'business', 'design']
const leaderboardPeriods: LeaderboardPeriod[] = ['day', 'week', 'all']
const resourceModules: GroupResourceModule[] = [
  'plans',
  'detailed',
  'code',
  'learning',
  'flashcards',
  'periodic',
  'workout',
  'activities',
]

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
const resourceModuleOptions = computed(() =>
  resourceModules.map((m) => ({ value: m, label: t(`workspace.modules.${m}Name`) })),
)

const insideGroupWindow = ref(false)
const activeTab = ref<'leaderboard' | 'workspace' | 'activity' | 'manage'>('leaderboard')
const searchInput = ref('')
const myDeskTopic = ref('')
const showNewProjectForm = ref(false)
const newProjectName = ref('')
const projectBusy = ref(false)
const showShareResourceForm = ref(false)
const resourceModule = ref<GroupResourceModule>('flashcards')
const resourceTitle = ref('')
const resourceDesc = ref('')

const createModalOpen = ref(false)
const createForm = reactive({
  name: '',
  description: '',
  avatarTone: 'indigo' as AvatarTone,
  avatarUrl: '',
  category: 'exam' as GroupCategory,
  visibility: 'public' as GroupVisibility,
  joinPolicy: 'open' as GroupJoinPolicy,
  maxMembers: 100,
  tagsText: '',
})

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

const detail = computed(() => teamsStore.selectedGroupDetail)
const isAdmin = computed(() => detail.value?.my_role === 'owner' || detail.value?.my_role === 'admin')
const liveMembers = computed(() => (detail.value?.members || []).filter((m) => m.is_focusing))
const amIFocusing = computed(() =>
  Boolean(auth.user?.id && liveMembers.value.some((m) => m.user_id === auth.user?.id)),
)
const weeklyGoalPercent = computed(() => {
  if (!detail.value || !detail.value.weekly_focus_goal_minutes) return 0
  const goalSec = detail.value.weekly_focus_goal_minutes * 60
  return Math.min(100, Math.round((detail.value.weekly_team_focus_seconds / goalSec) * 100))
})

const uiCopy = computed(() =>
  locale.value === 'tr'
    ? {
        discoveredStat: (n: number) => `${n} grup`,
        liveStat: (n: number) => (n > 0 ? `${n} kişi şu an odaklanıyor` : 'Canlı oda hazır'),
        hoursStat: (h: string) => `Toplam ${h} sa ortak odak`,
        showAll: (n: number) => `Tümünü göster (${n})`,
        showLess: 'Daha az göster',
        quickAll: 'Tümü',
        quickLive: 'Şu an çalışanlar',
        quickOpen: 'Doğrudan katılım',
        quickUnjoined: 'Katılmadıklarım',
        memberBadge: 'Üye',
        openAction: 'Aç',
        weeklyTargetSuffix: 'sa/hf',
        liveNowSuffix: 'şu an odaklanıyor',
        emptyQuickFilter: 'Bu filtreye uyan grup bulunamadı.',
        resetFilter: 'Tüm grupları göster',
      }
    : {
        discoveredStat: (n: number) => `${n} groups`,
        liveStat: (n: number) => (n > 0 ? `${n} focusing right now` : 'Live rooms ready'),
        hoursStat: (h: string) => `${h}h total group focus`,
        showAll: (n: number) => `Show all (${n})`,
        showLess: 'Show less',
        quickAll: 'All',
        quickLive: 'Active now',
        quickOpen: 'Instant join',
        quickUnjoined: 'Not joined',
        memberBadge: 'Member',
        openAction: 'Open',
        weeklyTargetSuffix: 'h/wk',
        liveNowSuffix: 'focusing now',
        emptyQuickFilter: 'No groups match this quick filter.',
        resetFilter: 'Show all groups',
      },
)

const visibleGroupTabs = computed(() => {
  const manageLabel = isAdmin.value ? t('community.tabs.manage') : t('teams.members')
  return [
    { id: 'leaderboard' as const, label: t('community.tabs.leaderboard'), icon: Trophy },
    { id: 'workspace' as const, label: t('community.tabs.workspace'), icon: FolderKanban },
    ...(detail.value?.is_member ? [{ id: 'activity' as const, label: t('community.tabs.activity'), icon: Activity }] : []),
    ...(detail.value?.is_member ? [{ id: 'manage' as const, label: manageLabel, icon: Settings2 }] : []),
  ]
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
  () => createForm.visibility,
  (vis) => {
    if (vis === 'private') createForm.joinPolicy = 'invite_only'
  },
)

watch(
  () => settingsForm.visibility,
  (vis) => {
    if (vis === 'private') settingsForm.joinPolicy = 'invite_only'
  },
)

let searchTimer: ReturnType<typeof setTimeout> | undefined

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

async function enterGroupWindow(teamId: string) {
  activeTab.value = 'leaderboard'
  insideGroupWindow.value = true
  await teamsStore.loadGroupDetail(teamId)
}

function exitGroupWindow() {
  insideGroupWindow.value = false
}

async function runDiscover() {
  await teamsStore.loadDiscoverGroups(searchInput.value, teamsStore.discoverCategory, teamsStore.discoverSortBy)
}

function debouncedDiscover() {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    void runDiscover()
  }, 240)
}

watch(searchInput, debouncedDiscover)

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
    await enterGroupWindow(teamId)
    ui.addToast(t('community.joinedToast'), 'success')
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
  if (!ok) return
  const res = await teamsStore.leaveGroup(teamId)
  if (res.success) {
    insideGroupWindow.value = false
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
  if (!ok) return
  const res = await teamsStore.deleteGroup(teamId)
  if (res.success) {
    insideGroupWindow.value = false
    ui.addToast(t('community.deleteGroupToast'), 'info')
  } else {
    showErrorToast(res.code)
  }
}

async function submitCreateGroup() {
  if (!createForm.name.trim()) return
  if (!isValidGroupAvatarUrl(createForm.avatarUrl)) {
    showErrorToast('INVALID_AVATAR_URL')
    return
  }
  const res = await teamsStore.createCommunityGroup({
    name: createForm.name.trim(),
    description: createForm.description.trim(),
    avatarTone: createForm.avatarTone,
    avatarUrl: createForm.avatarUrl.trim(),
    category: createForm.category,
    visibility: createForm.visibility,
    joinPolicy: createForm.joinPolicy,
    maxMembers: createForm.maxMembers,
    tags: parseTags(createForm.tagsText),
  })
  if (res.success && res.id) {
    createModalOpen.value = false
    await enterGroupWindow(res.id)
    ui.addToast(t('community.createModal.createdToast', { code: res.groupCode || '' }), 'success')
  } else {
    showErrorToast(res.code)
  }
}

async function toggleDeskPresence() {
  if (!detail.value) return
  if (amIFocusing.value) {
    await teamsStore.setLiveFocusStatus(false)
  } else {
    await teamsStore.setLiveFocusStatus(true, myDeskTopic.value.trim(), 25)
    myDeskTopic.value = ''
  }
  await teamsStore.loadGroupDetail(detail.value.id)
}

async function launchGroupFocusRoom(teamId: string) {
  const res = await teamsStore.openGroupFocusRoom(teamId)
  if (res.success && res.room && typeof res.room.id === 'string') {
    focusRooms.dialogOpen = true
    await focusRooms.openRoom(res.room.id)
  } else {
    showErrorToast(res.code)
  }
}

function openGroupChat(teamId: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workspace-open-chat', { detail: { teamId } }))
  }
}

async function createSharedProject() {
  if (!detail.value || !newProjectName.value.trim() || !workspaces.activeId) return
  projectBusy.value = true
  try {
    const pid = crypto.randomUUID()
    const { data, error } = await supabase.rpc('work_mutate', {
      wid: workspaces.activeId,
      entity: 'project',
      operation: 'create',
      rid: pid,
      payload: { name: newProjectName.value.trim(), team_id: detail.value.id },
      expected_version: null,
    })
    if (error) throw error
    const projId = String((data as { id?: string } | null)?.id || pid)
    await teamsStore.shareResourceToGroup({
      teamId: detail.value.id,
      module: 'tasks',
      title: newProjectName.value.trim(),
      projectId: projId,
      accessMode: 'editor',
    })
    newProjectName.value = ''
    showNewProjectForm.value = false
    ui.addToast(t('community.workspace.projectCreatedToast'), 'success')
  } catch {
    ui.addToast(t('sharing.errors.SAVE_FAILED'), 'error')
  } finally {
    projectBusy.value = false
  }
}

async function shareResource() {
  if (!detail.value || !resourceTitle.value.trim()) return
  const res = await teamsStore.shareResourceToGroup({
    teamId: detail.value.id,
    module: resourceModule.value,
    title: resourceTitle.value.trim(),
    description: resourceDesc.value.trim(),
    accessMode: 'viewer',
  })
  if (res.success) {
    resourceTitle.value = ''
    resourceDesc.value = ''
    showShareResourceForm.value = false
    ui.addToast(t('community.workspace.sharedToast'), 'success')
  } else {
    showErrorToast(res.code)
  }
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

function handleOpenCommunityEvent(event: Event) {
  const d = (event as CustomEvent<{ teamId?: string }>)?.detail
  if (d?.teamId) {
    void enterGroupWindow(d.teamId)
  } else {
    insideGroupWindow.value = false
  }
}

onMounted(async () => {
  if (typeof window !== 'undefined') {
    window.addEventListener('workspace-open-community', handleOpenCommunityEvent)
  }
  await Promise.all([teamsStore.loadTeams(), teamsStore.loadDiscoverGroups()])
})

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
  if (typeof window !== 'undefined') {
    window.removeEventListener('workspace-open-community', handleOpenCommunityEvent)
  }
})
</script>

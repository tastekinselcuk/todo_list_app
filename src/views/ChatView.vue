<template>
  <div class="flex h-full min-h-0 w-full max-w-none flex-1 flex-col pb-0">
    <p
      v-if="chatStore.unavailable"
      class="workspace-card border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300"
      role="status"
    >
      {{ t('chat.setupPending') }}
    </p>

    <!-- Full-Viewport Desktop Split Messenger Shell (WhatsApp / Telegram / Teams Standard) -->
    <section
      v-else
      class="grid h-full min-h-0 w-full flex-1 grid-cols-1 gap-2 overflow-hidden lg:gap-3 lg:grid-cols-[350px_minmax(0,1fr)] xl:grid-cols-[380px_minmax(0,1fr)]"
    >
      <!-- LEFT MASTER PANE: TITLE, SEARCH, SEGMENTED TABS & CONVERSATIONS -->
      <aside class="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-border/60 bg-card/80">
        <!-- Integrated Header inside Left Pane (no wasted vertical page title above) -->
        <div class="shrink-0 space-y-3 border-b border-border/45 px-4 pb-3 pt-4">
          <div class="flex items-center justify-between gap-2">
            <div class="flex min-w-0 items-center gap-2">
              <h1 class="truncate text-base font-semibold tracking-tight text-foreground">{{ t('chat.title') }}</h1>
              <span
                v-if="chatStore.totalUnreadCount > 0"
                class="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-primary"
              >
                {{ chatStore.totalUnreadCount }}
              </span>
            </div>

            <div class="flex shrink-0 items-center gap-1">
              <button
                type="button"
                class="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground disabled:opacity-40"
                :title="t('community.refresh')"
                :aria-label="t('community.refresh')"
                :disabled="chatStore.busy || teamsStore.busy"
                @click="refreshActiveTab"
              >
                <RefreshCw class="h-3.5 w-3.5" :class="(chatStore.busy || teamsStore.busy) && 'animate-spin motion-reduce:animate-none'" />
              </button>

              <button
                type="button"
                data-new-chat-btn
                class="inline-flex h-8 items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-medium text-primary-foreground shadow-xs transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-45"
                @click="activeMainTab === 'communities' ? openCreateCommunityModal() : openNewDmModal()"
              >
                <Plus v-if="activeMainTab === 'communities'" class="h-3.5 w-3.5" />
                <MessageSquarePlus v-else class="h-3.5 w-3.5" />
                <span>{{ activeMainTab === 'communities' ? uiCopy.newCommunityBtn : t('chat.newDirectMessage') }}</span>
              </button>
            </div>
          </div>

          <!-- Main Mode Switcher: Sohbetler vs Topluluklar (Tandem & WhatsApp Kanallar Standard) -->
          <div class="grid grid-cols-2 gap-1 rounded-xl border border-border/50 bg-muted/40 p-1">
            <button
              type="button"
              class="flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-all"
              :class="
                activeMainTab === 'chats'
                  ? 'border border-border/40 bg-card text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              "
              @click="activeMainTab = 'chats'"
            >
              <MessagesSquare class="h-3.5 w-3.5" />
              <span>{{ uiCopy.chatsTabTitle }}</span>
              <span
                v-if="chatStore.totalUnreadCount > 0"
                class="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary/15 px-1 text-[10px] font-bold text-primary"
              >
                {{ chatStore.totalUnreadCount }}
              </span>
            </button>
            <button
              type="button"
              class="flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-all"
              :class="
                activeMainTab === 'communities'
                  ? 'border border-border/40 bg-card text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              "
              @click="switchToCommunities"
            >
              <Users class="h-3.5 w-3.5" />
              <span>{{ uiCopy.communitiesTabTitle }}</span>
              <span
                v-if="communityLiveCount > 0"
                class="inline-flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse motion-reduce:animate-none"
              />
            </button>
          </div>

          <!-- Chat Search & Filters (Shown when activeMainTab === 'chats') -->
          <template v-if="activeMainTab === 'chats'">
            <!-- Search Input -->
            <div
              class="flex h-9 items-center gap-2 rounded-xl border border-transparent bg-muted/45 px-3 transition-colors focus-within:border-primary/35 focus-within:bg-background focus-within:ring-2 focus-within:ring-primary/10"
            >
              <Search class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <input
                v-model="conversationSearchInput"
                type="text"
                inputmode="search"
                autocomplete="off"
                spellcheck="false"
                class="min-w-0 flex-1 border-0 bg-transparent text-xs text-foreground !outline-none focus:ring-0 placeholder:text-muted-foreground/70 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
                :placeholder="t('chat.searchConversationsPlaceholder')"
                :aria-label="t('chat.searchConversationsPlaceholder')"
                @input="debouncedLoadConversations"
              />
              <button
                v-if="conversationSearchInput"
                type="button"
                class="rounded p-0.5 text-muted-foreground hover:text-foreground"
                :aria-label="t('common.close')"
                @click="clearConversationSearch"
              >
                <X class="h-3 w-3" />
              </button>
            </div>

            <!-- WhatsApp-Style Filter Pills with Overflow Dropdown & Custom Lists (Zero Scrollbar) -->
            <div
              class="relative flex items-center gap-1.5 overflow-visible"
              role="tablist"
            >
              <button
                v-for="flt in visiblePrimaryFilters"
                :key="flt"
                type="button"
                role="tab"
                :aria-selected="chatStore.filter === flt"
                :data-chat-filter="flt"
                class="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                :class="
                  chatStore.filter === flt
                    ? 'border border-primary bg-primary text-primary-foreground font-semibold shadow-2xs'
                    : 'border border-border/60 bg-muted/35 text-muted-foreground hover:border-border hover:bg-muted/65 hover:text-foreground'
                "
                @click="changeFilter(flt)"
              >
                <span class="truncate">{{ conversationFilterLabel(flt) }}</span>
                <span
                  v-if="flt === 'unread' && chatStore.totalUnreadCount > 0"
                  class="inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold"
                  :class="
                    chatStore.filter === flt
                      ? 'bg-primary-foreground/25 text-primary-foreground'
                      : 'bg-primary/15 text-primary'
                  "
                >
                  {{ chatStore.totalUnreadCount }}
                </span>
              </button>

              <!-- WhatsApp Overflow & Custom Lists Dropdown Trigger (▾) -->
              <div class="relative shrink-0" data-chat-popover>
                <button
                  type="button"
                  data-chat-filter-overflow-btn
                  class="inline-flex h-7 w-7 items-center justify-center rounded-full border text-xs font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  :class="filterOverflowOpen
                    ? 'border-primary bg-primary text-primary-foreground font-semibold shadow-2xs'
                    : 'border-border/60 bg-muted/35 text-muted-foreground hover:border-border hover:bg-muted/65 hover:text-foreground'"
                  :title="uiCopy.moreFiltersTitle"
                  :aria-label="uiCopy.moreFiltersTitle"
                  @click.stop="toggleFilterOverflowMenu"
                >
                  <ChevronDown
                    class="h-3.5 w-3.5 shrink-0 transition-transform duration-150"
                    :class="filterOverflowOpen && 'rotate-180'"
                  />
                </button>

                <!-- WhatsApp Overflow Dropdown List -->
                <div
                  v-if="filterOverflowOpen"
                  data-chat-popover
                  data-chat-filter-overflow-menu
                  class="absolute right-0 top-9 z-50 w-48 rounded-2xl border border-border/65 bg-card/98 p-1.5 text-xs shadow-2xl backdrop-blur-xl"
                  @click.stop
                >
                  <!-- Overflow Built-in Filters (Kişiler, Arşivlenmiş) -->
                  <button
                    v-for="ovFlt in overflowBuiltInFilters"
                    :key="ovFlt"
                    type="button"
                    :data-chat-filter="ovFlt"
                    class="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition-colors hover:bg-muted/65"
                    :class="chatStore.filter === ovFlt ? 'bg-primary/10 font-semibold text-primary' : 'text-foreground'"
                    @click="selectOverflowFilter(ovFlt)"
                  >
                    <span class="truncate">{{ conversationFilterLabel(ovFlt) }}</span>
                    <Check v-if="chatStore.filter === ovFlt" class="h-3.5 w-3.5 shrink-0 text-primary" />
                  </button>

                  <div
                    v-if="overflowCustomLists.length > 0"
                    class="my-1 border-t border-border/50"
                  />

                  <!-- User Custom Lists -->
                  <div
                    v-for="customList in overflowCustomLists"
                    :key="customList.id"
                    class="group/list flex items-center justify-between gap-1 rounded-xl px-2.5 py-1.5 transition-colors hover:bg-muted/65"
                    :class="chatStore.filter === `list:${customList.id}` ? 'bg-primary/10 text-primary font-semibold' : 'text-foreground'"
                  >
                    <button
                      type="button"
                      :data-chat-custom-list="customList.id"
                      class="flex min-w-0 flex-1 items-center gap-2 text-left"
                      @click="selectOverflowFilter(`list:${customList.id}`)"
                    >
                      <span class="truncate">{{ customList.name }}</span>
                      <span
                        v-if="customList.conversation_count > 0"
                        class="shrink-0 rounded-full bg-muted px-1.5 py-0.2 text-[10px] font-medium text-muted-foreground"
                      >
                        {{ customList.conversation_count }}
                      </span>
                    </button>
                    <button
                      type="button"
                      class="shrink-0 rounded-md p-1 text-muted-foreground/70 opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive group-hover/list:opacity-100 focus-visible:opacity-100"
                      :title="uiCopy.deleteListAction"
                      :aria-label="uiCopy.deleteListAction"
                      @click.stop="handleDeleteCustomList(customList)"
                    >
                      <Trash2 class="h-3 w-3" />
                    </button>
                  </div>

                  <div class="my-1 border-t border-border/50" />

                  <!-- + Yeni liste -->
                  <button
                    type="button"
                    data-new-custom-list-btn
                    class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-foreground transition-colors hover:bg-muted/65"
                    @click="openNewCustomListModal()"
                  >
                    <Plus class="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span>{{ uiCopy.newListAction }}</span>
                  </button>
                </div>
              </div>
            </div>
          </template>

          <!-- Communities Search & Filters (Shown when activeMainTab === 'communities') -->
          <template v-else>
            <div
              class="flex h-9 items-center gap-2 rounded-xl border border-transparent bg-muted/45 px-3 transition-colors focus-within:border-primary/35 focus-within:bg-background focus-within:ring-2 focus-within:ring-primary/10"
            >
              <Search class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <input
                v-model="communitySearchInput"
                type="text"
                inputmode="search"
                autocomplete="off"
                spellcheck="false"
                class="min-w-0 flex-1 border-0 bg-transparent text-xs text-foreground !outline-none focus:ring-0 placeholder:text-muted-foreground/70 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
                :placeholder="uiCopy.communitySearchPlaceholder"
                :aria-label="uiCopy.communitySearchPlaceholder"
              />
              <button
                v-if="communitySearchInput"
                type="button"
                class="rounded p-0.5 text-muted-foreground hover:text-foreground"
                :aria-label="t('common.close')"
                @click="communitySearchInput = ''"
              >
                <X class="h-3 w-3" />
              </button>
            </div>
          </template>
        </div>

        <!-- Left Pane Body: Conversation Roster OR Community Sidebar Roster -->
        <div class="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          <!-- CHATS ROSTER -->
          <template v-if="activeMainTab === 'chats'">
          <div v-if="chatStore.conversations.length" class="space-y-0.5">
            <div
              v-for="conv in chatStore.conversations"
              :key="conv.id"
              :data-conversation-id="conv.id"
              role="button"
              tabindex="0"
              class="group relative flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/35"
              :class="
                chatStore.selectedConversationId === conv.id
                  ? 'bg-muted/70 text-foreground'
                  : 'text-foreground hover:bg-muted/45'
              "
              @click="handleSelectConversation(conv)"
              @keydown.enter.prevent="handleSelectConversation(conv)"
            >
              <!-- Distinct Full-Circle for People vs Rounded-2xl for Groups -->
              <div class="relative shrink-0">
                <GroupAvatar
                  v-if="conv.kind === 'team'"
                  :name="conv.title"
                  :tone="conv.avatar_tone"
                  :url="conv.avatar_url"
                  size="md"
                  class="!h-11 !w-11 !rounded-2xl"
                />
                <span
                  v-else
                  class="flex h-11 w-11 items-center justify-center overflow-hidden rounded-full text-xs font-semibold"
                  :class="conv.avatar_url ? 'bg-muted' : avatarClasses[conv.avatar_tone]"
                >
                  <img v-if="conv.avatar_url" :src="conv.avatar_url" :alt="conv.title" class="h-full w-full object-cover" />
                  <template v-else>{{ accountInitials(conv.title) }}</template>
                </span>
                <span
                  v-if="(conv.kind === 'dm' && conv.peer_user_id) || (conv.kind === 'team' && conv.live_focus_count > 0)"
                  class="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-card"
                  :class="
                    conv.kind === 'team' || presenceStore.isOnline(conv.peer_user_id)
                      ? 'bg-emerald-500'
                      : 'bg-amber-400'
                  "
                  :title="conv.kind === 'dm' ? (presenceStore.isOnline(conv.peer_user_id) ? 'Çevrimiçi' : t('profile.onlineStatusUnavailable')) : undefined"
                />
              </div>

              <div class="min-w-0 flex-1">
                <div class="flex h-5 items-center justify-between gap-2">
                  <div class="flex min-w-0 items-center gap-1.5">
                    <p class="truncate text-[13px] font-semibold leading-5 tracking-tight">{{ conv.title }}</p>
                    <Pin v-if="conv.pinned" class="h-3 w-3 shrink-0 text-primary/80" />
                    <Heart v-if="conv.favorited" class="h-3 w-3 shrink-0 fill-rose-500 text-rose-500" />
                    <BellOff v-if="conv.muted" class="h-3 w-3 shrink-0 text-muted-foreground/70" />
                    <Ban v-if="conv.kind === 'dm' && conv.is_peer_blocked" class="h-3 w-3 shrink-0 text-destructive" />
                  </div>
                  <!-- Show timestamp ONLY if there is an actual message (no fake creation timestamps) -->
                  <span v-if="conv.last_message_at" class="shrink-0 text-[11px] leading-5 tabular-nums text-muted-foreground">
                    {{ formatShortTime(conv.last_message_at) }}
                  </span>
                </div>

                <div class="mt-0.5 flex h-5 items-center justify-between gap-2">
                  <p class="truncate text-xs leading-5 text-muted-foreground">
                    <template v-if="conv.last_message_preview">
                      <CheckCheck
                        v-if="conv.last_sender_id === auth.user?.id"
                        class="mr-1 inline h-3.5 w-3.5 shrink-0 text-sky-500"
                      />
                      <span v-if="conv.kind === 'team' && conv.last_sender_name && conv.last_sender_id !== auth.user?.id" class="font-medium text-foreground/80">
                        {{ conv.last_sender_name }}:
                      </span>
                      {{ conv.last_message_preview }}
                    </template>
                    <template v-else-if="conv.kind === 'team'">
                      <span v-if="conv.live_focus_count > 0" class="font-medium text-emerald-600 dark:text-emerald-400">
                        {{ t('chat.groupMembersLive', { members: conv.member_count, live: conv.live_focus_count }) }}
                      </span>
                      <span v-else>{{ t('chat.groupMembersCount', { members: conv.member_count }) }}</span>
                    </template>
                    <template v-else>
                      {{ conv.peer_username ? `@${conv.peer_username}` : uiCopy.noMessagesPreview }}
                    </template>
                  </p>

                  <div class="flex h-5 shrink-0 items-center gap-1">
                    <span
                      v-if="conv.unread_count > 0"
                      class="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[10px] font-semibold tabular-nums"
                      :class="conv.muted ? 'bg-muted text-muted-foreground' : 'bg-primary text-primary-foreground'"
                    >
                      {{ conv.unread_count > 99 ? '99+' : conv.unread_count }}
                    </span>
                    <button
                      type="button"
                      data-chat-popover
                      class="inline-flex h-5 w-5 items-center justify-center rounded-md text-muted-foreground/80 transition-opacity hover:bg-background/80 hover:text-foreground focus-visible:opacity-100"
                      :class="openConvMenuId === conv.id ? 'opacity-100 bg-background/80 text-foreground' : 'opacity-0 group-hover:opacity-100'"
                      :title="uiCopy.conversationMenuTitle"
                      :aria-label="uiCopy.conversationMenuTitle"
                      @click.stop="toggleConvMenu(conv.id)"
                    >
                      <ChevronDown class="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <!-- WhatsApp Conversation Dropdown Menu (Distinct for Person vs Group) -->
              <div
                v-if="openConvMenuId === conv.id"
                data-chat-popover
                data-conversation-menu
                class="absolute right-3 top-12 z-40 w-52 rounded-2xl border border-border/65 bg-card/98 p-1.5 text-xs shadow-2xl backdrop-blur-xl"
                @click.stop
              >
                <!-- 1. Sohbeti arşivle / Arşivden çıkar -->
                <button
                  type="button"
                  data-conv-action="archive"
                  class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                  @click="runConvAction('archive', conv)"
                >
                  <Archive class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span>{{ conv.archived ? uiCopy.unarchiveConvAction : uiCopy.archiveConvAction }}</span>
                </button>

                <!-- 2. Bildirimleri sessize al / Sesi aç -->
                <button
                  type="button"
                  data-conv-action="mute"
                  class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                  @click="runConvAction('mute', conv)"
                >
                  <BellOff v-if="!conv.muted" class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <Bell v-else class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span>{{ conv.muted ? uiCopy.unmuteConvAction : uiCopy.muteConvAction }}</span>
                </button>

                <!-- 3. Sohbeti sabitle / Sabitlemeyi kaldır -->
                <button
                  type="button"
                  data-conv-action="pin"
                  class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                  @click="runConvAction('pin', conv)"
                >
                  <Pin class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span>{{ conv.pinned ? uiCopy.unpinConvAction : uiCopy.pinConvAction }}</span>
                </button>

                <!-- 4. Okunmadı olarak işaretle / Okundu olarak işaretle -->
                <button
                  type="button"
                  data-conv-action="unread-toggle"
                  class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                  @click="runConvAction(conv.unread_count > 0 ? 'read' : 'unread', conv)"
                >
                  <CheckCheck v-if="conv.unread_count > 0" class="h-3.5 w-3.5 shrink-0 text-sky-500" />
                  <MessageSquareDot v-else class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span>{{ conv.unread_count > 0 ? uiCopy.markReadAction : uiCopy.markUnreadAction }}</span>
                </button>

                <!-- 5. Favoriler'e ekle / Favoriler'den çıkar -->
                <button
                  type="button"
                  data-conv-action="favorite"
                  class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                  @click="runConvAction('favorite', conv)"
                >
                  <Heart
                    class="h-3.5 w-3.5 shrink-0"
                    :class="conv.favorited ? 'fill-rose-500 text-rose-500' : 'text-muted-foreground'"
                  />
                  <span>{{ conv.favorited ? uiCopy.unfavoriteConvAction : uiCopy.favoriteConvAction }}</span>
                </button>

                <!-- 5b. Listeye ekle ▸ (WhatsApp Custom List Submenu) -->
                <div class="relative">
                  <button
                    type="button"
                    data-conv-action="add-to-list"
                    class="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                    @click.stop="listSubmenuForConvId = listSubmenuForConvId === conv.id ? null : conv.id"
                  >
                    <span class="inline-flex items-center gap-2.5">
                      <ListPlus class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      <span>{{ uiCopy.addToListAction }}</span>
                    </span>
                    <ChevronRight
                      class="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-150"
                      :class="listSubmenuForConvId === conv.id && 'rotate-90'"
                    />
                  </button>

                  <div
                    v-if="listSubmenuForConvId === conv.id"
                    class="mt-1 space-y-0.5 rounded-xl border border-border/55 bg-muted/35 p-1"
                  >
                    <button
                      v-for="customList in chatStore.customLists"
                      :key="customList.id"
                      type="button"
                      class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] text-foreground transition-colors hover:bg-card/85"
                      @click.stop="handleToggleConvInCustomList(customList, conv)"
                    >
                      <span class="truncate">{{ customList.name }}</span>
                      <Check
                        v-if="conv.custom_list_ids?.includes(customList.id)"
                        class="h-3.5 w-3.5 shrink-0 text-primary"
                      />
                    </button>
                    <button
                      type="button"
                      class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium text-primary transition-colors hover:bg-card/85"
                      @click.stop="openNewCustomListModal(conv.id)"
                    >
                      <Plus class="h-3 w-3 shrink-0" />
                      <span>{{ uiCopy.newListAction }}</span>
                    </button>
                  </div>
                </div>

                <!-- 6. Group-only quick workspace navigation -->
                <button
                  v-if="conv.kind === 'team' && conv.team_id"
                  type="button"
                  data-conv-action="group-info"
                  class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                  @click="runConvAction('group-info', conv)"
                >
                  <Users class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span>{{ uiCopy.groupInfoAction }}</span>
                </button>

                <div class="my-1 border-t border-border/50" />

                <!-- 7A. Person-only: Engelle / Engeli kaldır -->
                <button
                  v-if="conv.kind === 'dm'"
                  type="button"
                  data-conv-action="block"
                  class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-destructive/10"
                  :class="conv.is_peer_blocked ? 'text-foreground' : 'text-destructive'"
                  @click="runConvAction('block', conv)"
                >
                  <Ban class="h-3.5 w-3.5 shrink-0" />
                  <span>{{ conv.is_peer_blocked ? uiCopy.unblockPeerAction : uiCopy.blockPeerAction }}</span>
                </button>

                <!-- 8. Sohbeti temizle (Both Person & Group) -->
                <button
                  type="button"
                  data-conv-action="clear"
                  class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                  @click="runConvAction('clear', conv)"
                >
                  <MinusCircle class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span>{{ uiCopy.clearConvAction }}</span>
                </button>

                <!-- 9A. Person-only: Sohbeti sil -->
                <button
                  v-if="conv.kind === 'dm'"
                  type="button"
                  data-conv-action="delete"
                  class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-destructive transition-colors hover:bg-destructive/10"
                  @click="runConvAction('delete', conv)"
                >
                  <Trash2 class="h-3.5 w-3.5 shrink-0" />
                  <span>{{ uiCopy.deleteConvAction }}</span>
                </button>

                <!-- 9B. Group-only: Gruptan çık -->
                <button
                  v-else-if="conv.kind === 'team' && isConversationGroupOwner(conv)"
                  type="button"
                  data-conv-action="delete-group"
                  class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-destructive transition-colors hover:bg-destructive/10"
                  @click="runConvAction('delete-group', conv)"
                >
                  <Trash2 class="h-3.5 w-3.5 shrink-0" />
                  <span>{{ uiCopy.deleteGroupAction }}</span>
                </button>

                <button
                  v-else-if="conv.kind === 'team'"
                  type="button"
                  data-conv-action="leave-group"
                  class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-destructive transition-colors hover:bg-destructive/10"
                  @click="runConvAction('leave-group', conv)"
                >
                  <LogOut class="h-3.5 w-3.5 shrink-0" />
                  <span>{{ uiCopy.leaveGroupAction }}</span>
                </button>
              </div>
            </div>
          </div>

          <div v-else class="flex h-full min-h-[220px] flex-col items-center justify-center px-5 py-8 text-center">
            <MessagesSquare class="mb-2.5 h-7 w-7 text-muted-foreground/35" />
            <p class="text-xs font-medium text-foreground">{{ t('chat.noConversations') }}</p>
            <p class="mt-1 text-[11px] leading-relaxed text-muted-foreground">{{ t('chat.noConversationsHint') }}</p>
          </div>
          </template>

          <!-- COMMUNITY SIDEBAR ROSTER (WhatsApp Kanallar Style) -->
          <template v-else>
            <div class="space-y-4">
              <!-- SECTION 1: Katıldığım Topluluklar -->
              <div v-if="joinedCommunityTeams.length" class="space-y-1">
                <div class="flex items-center justify-between px-2 py-1">
                  <span class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {{ uiCopy.joinedCommunitiesTitle(joinedCommunityTeams.length) }}
                  </span>
                </div>

                <div
                  v-for="team in joinedCommunityTeams"
                  :key="team.id"
                  role="button"
                  tabindex="0"
                  class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors"
                  :class="selectedCommunityId === team.id ? 'bg-primary/10 text-primary ring-1 ring-primary/25 font-semibold' : 'hover:bg-muted/45'"
                  @click="selectCommunity(team.id)"
                >
                  <div class="flex min-w-0 items-center gap-3">
                    <div class="relative shrink-0">
                      <GroupAvatar
                        :name="team.name"
                        :tone="team.avatar_tone"
                        :url="team.avatar_url"
                        size="md"
                        class="!h-11 !w-11 !rounded-2xl"
                      />
                      <span
                        v-if="team.live_focus_count > 0"
                        class="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-card bg-emerald-500"
                      />
                    </div>
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-[13px] font-semibold leading-5 tracking-tight text-foreground">{{ team.name }}</p>
                      <p class="truncate text-xs leading-5 text-muted-foreground">
                        <span v-if="team.live_focus_count > 0" class="text-emerald-600 dark:text-emerald-400 font-medium">
                          {{ team.live_focus_count }} çevrimiçi •
                        </span>
                        {{ team.member_count }} üye
                      </p>
                    </div>
                  </div>

                  <div class="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      class="rounded-lg p-1.5 text-muted-foreground hover:bg-background hover:text-foreground transition-all"
                      title="Sohbet"
                      @click.stop="jumpToGroupChat(team.id)"
                    >
                      <MessageSquare class="h-3.5 w-3.5 text-primary" />
                    </button>
                  </div>
                </div>
              </div>

              <!-- SECTION 2: Önerilen Topluluklar (WhatsApp Channels Style with Standard Button) -->
              <div v-if="displayedDiscoverCommunityGroups.length" class="space-y-1">
                <div class="flex items-center justify-between px-2 py-1">
                  <span class="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {{ uiCopy.suggestedCommunitiesTitle }}
                  </span>
                </div>

                <div
                  v-for="grp in displayedDiscoverCommunityGroups"
                  :key="grp.id"
                  role="button"
                  tabindex="0"
                  class="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors"
                  :class="selectedCommunityId === grp.id ? 'bg-primary/10 text-primary ring-1 ring-primary/25 font-semibold' : 'hover:bg-muted/45'"
                  @click="selectCommunity(grp.id)"
                >
                  <div class="flex min-w-0 items-center gap-3">
                    <GroupAvatar
                      :name="grp.name"
                      :tone="grp.avatar_tone"
                      :url="grp.avatar_url"
                      size="md"
                      class="!h-11 !w-11 !rounded-2xl shrink-0"
                    />
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-[13px] font-semibold leading-5 tracking-tight text-foreground">{{ grp.name }}</p>
                      <p class="truncate text-xs leading-5 text-muted-foreground">
                        {{ t(`community.categories.${grp.category}`) }} • {{ grp.member_count }} üye
                      </p>
                    </div>
                  </div>

                  <!-- Direct WhatsApp-style Katıl button -->
                  <button
                    v-if="grp.join_policy === 'open'"
                    type="button"
                    class="shrink-0 inline-flex h-7 items-center justify-center rounded-xl bg-primary/10 px-3 text-xs font-semibold text-primary transition-all hover:bg-primary hover:text-primary-foreground disabled:opacity-40"
                    :disabled="teamsStore.busy"
                    @click.stop="handleJoinGroup(grp.id)"
                  >
                    {{ t('community.joinOpen') }}
                  </button>
                  <button
                    v-else-if="grp.join_policy === 'approval'"
                    type="button"
                    class="shrink-0 inline-flex h-7 items-center justify-center rounded-xl border border-border/70 bg-card px-2.5 text-xs font-medium text-foreground transition-all hover:border-primary/50 hover:text-primary disabled:opacity-40"
                    :disabled="teamsStore.busy"
                    @click.stop="openRequestModal(grp.id, grp.name)"
                  >
                    {{ t('community.requestJoin') }}
                  </button>
                </div>
              </div>

              <!-- Empty state if search yields nothing -->
              <div
                v-if="!joinedCommunityTeams.length && !discoverCommunityGroups.length"
                class="flex flex-col items-center justify-center px-4 py-8 text-center"
              >
                <Compass class="mb-2 h-6 w-6 text-muted-foreground/35" />
                <p class="text-xs font-medium text-foreground">{{ uiCopy.noMatchingCommunities }}</p>
                <p class="mt-1 text-[11px] text-muted-foreground">{{ uiCopy.noMatchingCommunitiesHint }}</p>
              </div>

              <!-- Bottom "Daha Fazlasını Keşfet" (WhatsApp Channels Style) -->
              <div v-if="hasMoreDiscoverCommunities" class="pt-2 px-1">
                <button
                  type="button"
                  class="flex w-full items-center justify-center gap-2 rounded-xl border border-border/60 bg-card/60 py-2.5 text-xs font-semibold text-foreground transition-all hover:bg-muted/60 active:scale-[0.98]"
                  @click="loadMoreDiscoverCommunities"
                >
                  <Compass class="h-3.5 w-3.5 text-primary" />
                  <span>{{ uiCopy.loadMoreCommunities }}</span>
                </button>
              </div>
            </div>
          </template>
        </div>
      </aside>

      <!-- RIGHT DETAIL PANE: HEADER + CHAT CANVAS + SLIM COMPOSER BAR (OR COMMUNITY HUB) -->
      <main class="min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-border/60 bg-card/60"
        :class="activeMainTab === 'chats' && !selectedConv ? 'hidden lg:flex' : 'flex'">
        <!-- CHAT DETAIL CANVAS -->
        <template v-if="activeMainTab === 'chats'">
          <div
            v-if="!selectedConv"
            class="chat-canvas flex flex-1 flex-col items-center justify-center p-8 text-center"
          >
          <div class="max-w-sm rounded-3xl border border-border/60 bg-card/90 p-7 shadow-sm backdrop-blur-md">
            <div class="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <MessagesSquare class="h-6 w-6" />
            </div>
            <h2 class="text-sm font-semibold tracking-tight text-foreground">{{ t('chat.selectConversationTitle') }}</h2>
            <p class="mt-1.5 text-xs leading-relaxed text-muted-foreground">{{ t('chat.selectConversationDesc') }}</p>
          </div>
        </div>

        <template v-else>
          <!-- Clean Active Chat Header (Search + 3-Dot Menu, Above Message Stacking Context) -->
          <header class="chat-detail-header relative z-30 flex min-h-[64px] shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border/50 bg-card/95 px-5 py-3 backdrop-blur-md">
            <div class="flex min-w-0 items-center gap-3">
              <button
                type="button"
                data-chat-header-avatar
                class="relative shrink-0 outline-none transition-transform"
                :class="selectedConv.kind === 'dm' || selectedConv.avatar_url ? 'cursor-pointer hover:scale-105' : 'cursor-default'"
                :title="selectedConv.kind === 'dm' ? 'Profili görüntüle' : selectedConv.avatar_url ? 'Fotoğrafı büyüt' : undefined"
                @click="selectedConv.kind === 'dm' && selectedConv.peer_user_id ? openPublicProfile(selectedConv.peer_user_id) : selectedConv.avatar_url && openProfilePhotoPreview({ url: selectedConv.avatar_url, name: selectedConv.title })"
              >
                <GroupAvatar
                  v-if="selectedConv.kind === 'team'"
                  :name="selectedConv.title"
                  :tone="selectedConv.avatar_tone"
                  :url="selectedConv.avatar_url"
                  size="md"
                />
                <span
                  v-else
                  class="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full text-xs font-semibold"
                  :class="selectedConv.avatar_url ? 'bg-muted' : avatarClasses[selectedConv.avatar_tone]"
                >
                  <img v-if="selectedConv.avatar_url" :src="selectedConv.avatar_url" :alt="selectedConv.title" class="h-full w-full object-cover" />
                  <template v-else>{{ accountInitials(selectedConv.title) }}</template>
                </span>
                <span
                  v-if="(selectedConv.kind === 'dm' && selectedConv.peer_user_id) || (selectedConv.kind === 'team' && selectedConv.live_focus_count > 0)"
                  class="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-card"
                  :class="
                    selectedConv.kind === 'team' || presenceStore.isOnline(selectedConv.peer_user_id)
                      ? 'bg-emerald-500'
                      : 'bg-amber-400'
                  "
                />
              </button>

              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <button
                    v-if="selectedConv.kind === 'dm' && selectedConv.peer_user_id"
                    type="button"
                    class="flex min-w-0 items-center gap-2 text-left transition-colors hover:text-primary"
                    title="Profili görüntüle"
                    @click="openPublicProfile(selectedConv.peer_user_id)"
                  >
                    <h2 class="truncate text-sm font-semibold tracking-tight text-inherit">{{ selectedConv.title }}</h2>
                    <span
                      v-if="selectedConv.peer_username"
                      class="truncate font-mono text-[11px] text-muted-foreground"
                    >
                      @{{ selectedConv.peer_username }}
                    </span>
                  </button>
                  <template v-else>
                    <h2 class="truncate text-sm font-semibold tracking-tight text-foreground">{{ selectedConv.title }}</h2>
                  </template>
                </div>

                <div class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                  <span
                    v-if="selectedConv.kind === 'dm' && selectedConv.is_peer_focusing"
                    class="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400"
                  >
                    <span class="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse motion-reduce:animate-none" />
                    Çevrimiçi ·
                    {{
                      selectedConv.peer_focus_label
                        ? t('chat.peerFocusing', { label: selectedConv.peer_focus_label })
                        : t('chat.peerFocusingGeneric')
                    }}
                  </span>
                  <span
                    v-else-if="selectedConv.kind === 'dm'"
                    class="inline-flex items-center gap-1 font-medium"
                    :class="presenceStore.isOnline(selectedConv.peer_user_id) ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'"
                  >
                    <span
                      class="h-1.5 w-1.5 rounded-full"
                      :class="presenceStore.isOnline(selectedConv.peer_user_id) ? 'bg-emerald-500' : 'bg-amber-400'"
                    />
                    {{ presenceStore.isOnline(selectedConv.peer_user_id) ? 'Çevrimiçi' : t('profile.onlineStatusUnavailable') }}
                  </span>
                  <span v-else-if="selectedConv.kind === 'team'" class="inline-flex min-w-0 items-center gap-1.5">
                    <span class="shrink-0 tabular-nums">
                      {{
                        selectedConv.live_focus_count > 0
                          ? t('chat.groupMembersLive', {
                              members: selectedConv.member_count,
                              live: selectedConv.live_focus_count,
                            })
                          : t('chat.groupMembersCount', { members: selectedConv.member_count })
                      }}
                    </span>
                    <span v-if="groupMemberSummary" class="hidden truncate text-muted-foreground/80 sm:inline">
                      · {{ groupMemberSummary }}
                    </span>
                  </span>
                </div>
              </div>
            </div>

            <!-- Right Header Controls: Only Search & 3-Dot Menu (+ Group Workspace link) -->
            <div class="flex shrink-0 flex-wrap items-center gap-1">
              <button
                type="button"
                class="inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors"
                :class="
                  messageSearchOpen
                    ? 'bg-primary/15 text-primary'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                "
                :title="uiCopy.searchInMessagesTitle"
                :aria-label="uiCopy.searchInMessagesTitle"
                @click="messageSearchOpen ? closeMessageSearch() : openMessageSearch()"
              >
                <Search class="h-4 w-4" />
              </button>

              <button
                v-if="selectedConv.kind === 'team' && selectedConv.team_id"
                type="button"
                class="ml-1 inline-flex h-8 items-center gap-1.5 rounded-xl border border-border/55 bg-background/70 px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
                @click="openGroupWorkspace(selectedConv.team_id)"
              >
                <span>{{ t('chat.openGroupWorkspace') }}</span>
                <ArrowUpRight class="h-3.5 w-3.5" />
              </button>

              <!-- Active Chat Header More Actions Menu Trigger -->
              <div class="relative" data-chat-popover>
                <button
                  type="button"
                  data-header-conv-menu-btn
                  class="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                  :class="headerConvMenuOpen && 'bg-muted/70 text-foreground'"
                  :title="uiCopy.conversationMenuTitle"
                  :aria-label="uiCopy.conversationMenuTitle"
                  @click.stop="toggleHeaderConvMenu"
                >
                  <MoreVertical class="h-4 w-4" />
                </button>

                <div
                  v-if="headerConvMenuOpen"
                  data-chat-popover
                  class="absolute right-0 top-10 z-50 w-56 rounded-2xl border border-border/70 bg-card p-1.5 text-xs shadow-2xl"
                  @click.stop
                >
                  <button
                    type="button"
                    data-menu-pinned-filter
                    class="flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-muted/65"
                    :class="chatStore.pinnedOnly ? 'bg-primary/10 text-primary font-medium' : 'text-foreground'"
                    @click="togglePinnedFilter(); headerConvMenuOpen = false"
                  >
                    <span class="inline-flex items-center gap-2.5">
                      <Pin class="h-3.5 w-3.5 shrink-0" :class="chatStore.pinnedOnly ? 'text-primary' : 'text-muted-foreground'" />
                      <span>{{ t('chat.pinnedMessages') }}</span>
                    </span>
                    <span v-if="chatStore.pinnedMessages.length > 0" class="rounded-full bg-muted px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">{{ chatStore.pinnedMessages.length }}</span>
                  </button>
                  <button
                    type="button"
                    data-menu-starred-filter
                    class="flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-muted/65"
                    :class="starredOnly ? 'bg-amber-500/10 text-amber-600 dark:text-amber-300 font-medium' : 'text-foreground'"
                    @click="toggleStarredFilter(); headerConvMenuOpen = false"
                  >
                    <span class="inline-flex items-center gap-2.5">
                      <Star class="h-3.5 w-3.5 shrink-0" :class="starredOnly ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground'" />
                      <span>{{ uiCopy.starredFilterLabel }}</span>
                    </span>
                    <span v-if="starredMessagesCount > 0" class="rounded-full bg-muted px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">{{ starredMessagesCount }}</span>
                  </button>
                  <div class="my-1 border-t border-border/40" />
                  <button
                    type="button"
                    class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                    @click="runConvAction('archive', selectedConv)"
                  >
                    <Archive class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span>{{ selectedConv.archived ? uiCopy.unarchiveConvAction : uiCopy.archiveConvAction }}</span>
                  </button>
                  <button
                    type="button"
                    class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                    @click="runConvAction('mute', selectedConv)"
                  >
                    <BellOff v-if="!selectedConv.muted" class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <Bell v-else class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span>{{ selectedConv.muted ? uiCopy.unmuteConvAction : uiCopy.muteConvAction }}</span>
                  </button>
                  <button
                    type="button"
                    class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                    @click="runConvAction('pin', selectedConv)"
                  >
                    <Pin class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span>{{ selectedConv.pinned ? uiCopy.unpinConvAction : uiCopy.pinConvAction }}</span>
                  </button>
                  <button
                    type="button"
                    class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                    @click="runConvAction(selectedConv.unread_count > 0 ? 'read' : 'unread', selectedConv)"
                  >
                    <CheckCheck v-if="selectedConv.unread_count > 0" class="h-3.5 w-3.5 shrink-0 text-sky-500" />
                    <MessageSquareDot v-else class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span>{{ selectedConv.unread_count > 0 ? uiCopy.markReadAction : uiCopy.markUnreadAction }}</span>
                  </button>
                  <button
                    type="button"
                    class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                    @click="runConvAction('favorite', selectedConv)"
                  >
                    <Heart
                      class="h-3.5 w-3.5 shrink-0"
                      :class="selectedConv.favorited ? 'fill-rose-500 text-rose-500' : 'text-muted-foreground'"
                    />
                    <span>{{ selectedConv.favorited ? uiCopy.unfavoriteConvAction : uiCopy.favoriteConvAction }}</span>
                  </button>

                  <!-- Listeye ekle ▸ (Header Menu) -->
                  <div class="relative">
                    <button
                      type="button"
                      class="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                      @click.stop="listSubmenuForConvId = listSubmenuForConvId === selectedConv.id ? null : selectedConv.id"
                    >
                      <span class="inline-flex items-center gap-2.5">
                        <ListPlus class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span>{{ uiCopy.addToListAction }}</span>
                      </span>
                      <ChevronRight
                        class="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-150"
                        :class="listSubmenuForConvId === selectedConv.id && 'rotate-90'"
                      />
                    </button>

                    <div
                      v-if="listSubmenuForConvId === selectedConv.id"
                      class="mt-1 space-y-0.5 rounded-xl border border-border/55 bg-muted/35 p-1"
                    >
                      <button
                        v-for="customList in chatStore.customLists"
                        :key="customList.id"
                        type="button"
                        class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] text-foreground transition-colors hover:bg-card/85"
                        @click.stop="handleToggleConvInCustomList(customList, selectedConv)"
                      >
                        <span class="truncate">{{ customList.name }}</span>
                        <Check
                          v-if="selectedConv.custom_list_ids?.includes(customList.id)"
                          class="h-3.5 w-3.5 shrink-0 text-primary"
                        />
                      </button>
                      <button
                        type="button"
                        class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium text-primary transition-colors hover:bg-card/85"
                        @click.stop="openNewCustomListModal(selectedConv.id)"
                      >
                        <Plus class="h-3 w-3 shrink-0" />
                        <span>{{ uiCopy.newListAction }}</span>
                      </button>
                    </div>
                  </div>
                  <button
                    v-if="selectedConv.kind === 'team' && selectedConv.team_id"
                    type="button"
                    class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                    @click="runConvAction('group-info', selectedConv)"
                  >
                    <Users class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span>{{ uiCopy.groupInfoAction }}</span>
                  </button>

                  <div class="my-1 border-t border-border/50" />

                  <button
                    v-if="selectedConv.kind === 'dm'"
                    type="button"
                    class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-destructive/10"
                    :class="selectedConv.is_peer_blocked ? 'text-foreground' : 'text-destructive'"
                    @click="runConvAction('block', selectedConv)"
                  >
                    <Ban class="h-3.5 w-3.5 shrink-0" />
                    <span>{{ selectedConv.is_peer_blocked ? uiCopy.unblockPeerAction : uiCopy.blockPeerAction }}</span>
                  </button>
                  <button
                    type="button"
                    class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/65"
                    @click="runConvAction('clear', selectedConv)"
                  >
                    <MinusCircle class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span>{{ uiCopy.clearConvAction }}</span>
                  </button>
                  <button
                    v-if="selectedConv.kind === 'dm'"
                    type="button"
                    class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-destructive transition-colors hover:bg-destructive/10"
                    @click="runConvAction('delete', selectedConv)"
                  >
                    <Trash2 class="h-3.5 w-3.5 shrink-0" />
                    <span>{{ uiCopy.deleteConvAction }}</span>
                  </button>
                  <button
                    v-else-if="selectedConv.kind === 'team' && isConversationGroupOwner(selectedConv)"
                    type="button"
                    class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-destructive transition-colors hover:bg-destructive/10"
                    @click="runConvAction('delete-group', selectedConv)"
                  >
                    <Trash2 class="h-3.5 w-3.5 shrink-0" />
                    <span>{{ uiCopy.deleteGroupAction }}</span>
                  </button>
                  <button
                    v-else-if="selectedConv.kind === 'team'"
                    type="button"
                    class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-destructive transition-colors hover:bg-destructive/10"
                    @click="runConvAction('leave-group', selectedConv)"
                  >
                    <LogOut class="h-3.5 w-3.5 shrink-0" />
                    <span>{{ uiCopy.leaveGroupAction }}</span>
                  </button>
                </div>
              </div>
            </div>
          </header>

          <!-- Pinned / Starred Active Filter Strips -->
          <button
            v-if="chatStore.pinnedMessages.length > 0 && !chatStore.pinnedOnly && !starredOnly"
            type="button"
            class="flex w-full shrink-0 items-center justify-between gap-2 border-b border-border/40 bg-card/80 px-5 py-1.5 text-left text-[11px] backdrop-blur-sm transition-colors hover:bg-muted/40"
            @click="togglePinnedFilter"
          >
            <span class="inline-flex min-w-0 items-center gap-2 text-foreground/85">
              <Pin class="h-3 w-3 shrink-0 text-primary" />
              <span class="truncate">{{ latestPinnedPreview }}</span>
            </span>
            <span class="shrink-0 font-medium tabular-nums text-primary">
              {{ t('chat.pinnedBannerCount', { count: chatStore.pinnedMessages.length }) }}
            </span>
          </button>
          <div
            v-else-if="chatStore.pinnedOnly || starredOnly"
            class="flex w-full shrink-0 items-center justify-between gap-2 border-b border-border/40 bg-card/85 px-5 py-1.5 text-[11px]"
          >
            <span class="inline-flex items-center gap-1.5 font-medium text-foreground">
              <Pin v-if="chatStore.pinnedOnly" class="h-3 w-3 text-primary" />
              <Star v-else class="h-3 w-3 fill-amber-400 text-amber-400" />
              <span>{{ chatStore.pinnedOnly ? t('chat.pinnedMessages') : uiCopy.starredFilterLabel }}</span>
            </span>
            <button
              type="button"
              class="text-[11px] font-medium text-primary hover:underline"
              @click="clearActiveMessageFilter"
            >
              {{ uiCopy.showAllMessages }}
            </button>
          </div>

          <!-- Active Messages & Composer Area + WhatsApp "Mesajlarda Ara" Side Drawer -->
          <div class="flex min-h-0 flex-1 overflow-hidden">
            <!-- Left: Messages Canvas + Composer -->
            <div class="flex min-w-0 flex-1 flex-col overflow-hidden">
              <!-- CHAT MESSAGE CANVAS (Distinct Subtle Textured Canvas + Directional Bubbles) -->
              <div ref="messageScrollEl" class="chat-canvas min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-5 sm:px-6">
            <div v-if="displayedMessages.length" class="flex w-full flex-col">
              <template v-for="(msg, idx) in displayedMessages" :key="msg.id">
                <!-- Day Divider Pill -->
                <div v-if="shouldShowDateDivider(msg, idx)" class="my-4 flex justify-center first:mt-0">
                  <span class="rounded-full border border-border/50 bg-card/90 px-3 py-0.5 text-[11px] font-medium text-muted-foreground shadow-2xs backdrop-blur-sm">
                    {{ formatDateDivider(msg.created_at) }}
                  </span>
                </div>

                <!-- Read-only, server-verified community event, not a user message. -->
                <div v-if="msg.system_event === 'member_joined'" data-chat-system-event="member_joined" class="my-2 flex justify-center">
                  <span class="rounded-full bg-card/80 px-3 py-1 text-center text-[11px] text-muted-foreground">
                    {{ t('community.activity.member_joined', { actor: msg.sender_display_name || (msg.sender_username ? '@' + msg.sender_username : t('social.someone')) }) }}
                  </span>
                </div>
                <!-- Message Row: Right Aligned for Self, Left Aligned for Incoming -->
                <article
                  v-else
                  :data-message-id="msg.id"
                  class="group relative flex items-end"
                  :class="[
                    isOwnMessage(msg) ? 'justify-end' : 'justify-start',
                    isContinuationMessage(msg, idx) && !shouldShowDateDivider(msg, idx) ? 'mt-1' : 'mt-3.5 first:mt-0',
                  ]"
                >
                  <!-- Bubble + Minimal Side Emoji Trigger + Corner Detail Menu -->
                  <div
                    class="relative flex max-w-[85%] flex-col sm:max-w-[75%]"
                    :class="isOwnMessage(msg) ? 'items-end' : 'items-start'"
                  >
                    <div
                      class="flex items-center gap-1.5"
                      :class="isOwnMessage(msg) ? 'flex-row' : 'flex-row-reverse'"
                    >
                      <!-- Single Subtle Emoji Reaction Trigger Beside Bubble (WhatsApp Pattern) -->
                      <button
                        v-if="editingMessageId !== msg.id"
                        type="button"
                        data-chat-popover
                        class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border/55 bg-card/90 text-muted-foreground shadow-2xs transition-opacity hover:border-border hover:text-foreground focus-visible:opacity-100"
                        :class="openReactionMenuFor === msg.id ? 'opacity-100 border-primary/40 text-primary' : 'opacity-0 group-hover:opacity-100'"
                        :title="uiCopy.reactMenuAction"
                        :aria-label="uiCopy.reactMenuAction"
                        @click="toggleReactionMenu(msg.id)"
                      >
                        <Smile class="h-3.5 w-3.5" />
                      </button>

                      <!-- Chat Bubble Surface + Subtle Corner Chevron -->
                      <div class="relative">
                        <button
                          v-if="editingMessageId !== msg.id"
                          type="button"
                          data-chat-popover
                          data-message-menu-btn
                          class="absolute right-1.5 top-1.5 z-10 inline-flex h-5 w-5 items-center justify-center rounded-full transition-opacity focus-visible:opacity-100"
                          :class="[
                            isOwnMessage(msg)
                              ? 'bg-primary/90 text-primary-foreground/85 hover:text-primary-foreground'
                              : 'bg-card/90 text-muted-foreground hover:text-foreground',
                            openMessageMenuFor === msg.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
                          ]"
                          :title="uiCopy.messageMenuTitle"
                          :aria-label="uiCopy.messageMenuTitle"
                          @click.stop="toggleMessageMenu(msg.id)"
                        >
                          <ChevronDown class="h-3.5 w-3.5" />
                        </button>

                        <div
                          class="w-full rounded-2xl px-3.5 py-2 shadow-2xs transition-shadow"
                          :class="[
                            isOwnMessage(msg)
                              ? [
                                  'bg-primary text-primary-foreground',
                                  !isContinuationMessage(msg, idx) || shouldShowDateDivider(msg, idx) ? 'rounded-br-sm' : '',
                                ]
                              : [
                                  'border border-border/60 bg-card text-foreground',
                                  !isContinuationMessage(msg, idx) || shouldShowDateDivider(msg, idx) ? 'rounded-bl-sm' : '',
                                ],
                            msg.is_pinned ? 'ring-2 ring-amber-400/50' : '',
                            highlightedMessageId === msg.id ? 'ring-2 ring-primary/70 ring-offset-2 ring-offset-card' : '',
                          ]"
                          @dblclick="handleBubbleDblClick($event, msg)"
                        >
                      <!-- Incoming Group Sender Header -->
                      <button
                        v-if="!isOwnMessage(msg) && selectedConv.kind === 'team' && (!isContinuationMessage(msg, idx) || shouldShowDateDivider(msg, idx))"
                        type="button"
                        class="mb-0.5 flex items-baseline gap-1.5 text-left hover:underline"
                        title="Profili görüntüle"
                        @click.stop="msg.sender_id && openPublicProfile(msg.sender_id)"
                      >
                        <span class="text-[11px] font-semibold text-primary">
                          {{ msg.sender_display_name || (msg.sender_username ? '@' + msg.sender_username : 'Member') }}
                        </span>
                        <span v-if="msg.sender_username" class="font-mono text-[10px] text-muted-foreground">
                          @{{ msg.sender_username }}
                        </span>
                      </button>

                      <!-- Inline Reply Quote Inside Bubble (click to jump to original) -->
                      <div
                        v-if="msg.reply_to_id && msg.reply_preview"
                        role="button"
                        tabindex="0"
                        class="mb-1.5 cursor-pointer rounded-xl border-l-2 px-2.5 py-1 text-[11px] transition-opacity hover:opacity-90"
                        :class="
                          isOwnMessage(msg)
                            ? 'border-primary-foreground/60 bg-primary-foreground/10 text-primary-foreground/90'
                            : 'border-primary/50 bg-muted/45 text-muted-foreground'
                        "
                        @click.stop="scrollToMessage(msg.reply_to_id)"
                        @keydown.enter.prevent="scrollToMessage(msg.reply_to_id)"
                      >
                        <p class="font-semibold" :class="isOwnMessage(msg) ? 'text-primary-foreground' : 'text-foreground'">
                          {{ msg.reply_sender_name }}
                        </p>
                        <p class="truncate opacity-85">{{ msg.reply_preview }}</p>
                      </div>

                      <!-- Work / Study Context Attachment Inside Bubble -->
                      <button
                        v-if="msg.context_kind !== 'none' && msg.context_title"
                        type="button"
                        class="mb-1.5 flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs transition-colors"
                        :class="
                          isOwnMessage(msg)
                            ? 'border-primary-foreground/20 bg-primary-foreground/10 text-primary-foreground hover:bg-primary-foreground/15'
                            : 'border-border/60 bg-background/70 text-foreground hover:border-primary/40 hover:bg-primary/[0.04]'
                        "
                        @click="openMessageContext(msg)"
                      >
                        <div class="flex min-w-0 items-center gap-2">
                          <CheckSquare v-if="msg.context_kind === 'task'" class="h-3.5 w-3.5 shrink-0" />
                          <Flame v-else-if="msg.context_kind === 'focus_session'" class="h-3.5 w-3.5 shrink-0" />
                          <FolderKanban v-else class="h-3.5 w-3.5 shrink-0" />
                          <span
                            class="rounded px-1.5 py-0.5 text-[10px] font-medium"
                            :class="isOwnMessage(msg) ? 'bg-primary-foreground/20' : 'bg-primary/10 text-primary'"
                          >
                            {{ contextLabel(msg.context_kind) }}
                          </span>
                          <span class="truncate font-medium">{{ msg.context_title }}</span>
                        </div>
                        <ArrowUpRight v-if="msg.context_module || selectedConv.team_id" class="h-3 w-3 shrink-0 opacity-75" />
                      </button>

                      <!-- Inline Edit Form or Message Text + Timestamp -->
                      <form v-if="editingMessageId === msg.id" class="space-y-2 py-0.5" @submit.prevent="submitEditMessage(msg.id)">
                        <textarea
                          v-model="editingBody"
                          rows="2"
                          maxlength="4000"
                          class="w-full min-w-[220px] rounded-xl border border-border/60 bg-background p-2 text-xs text-foreground outline-none focus:border-primary/50"
                        />
                        <div class="flex justify-end gap-1.5">
                          <button
                            type="button"
                            class="rounded-lg bg-background/20 px-2.5 py-1 text-[11px] hover:bg-background/30"
                            @click="editingMessageId = null"
                          >
                            {{ t('common.cancel') }}
                          </button>
                          <button
                            type="submit"
                            class="inline-flex items-center gap-1 rounded-lg bg-background px-2.5 py-1 text-[11px] font-semibold text-foreground shadow-2xs"
                            :disabled="!editingBody.trim()"
                          >
                            <Check class="h-3 w-3" />
                            {{ t('common.save') }}
                          </button>
                        </div>
                      </form>
                      <template v-else>
                        <p class="whitespace-pre-wrap break-words text-[13px] leading-relaxed">
                          <template v-for="(seg, sIdx) in parseBodySegments(msg.body)" :key="sIdx">
                            <span
                              v-if="seg.mention"
                              class="rounded px-1 py-0.2 font-mono text-xs font-medium"
                              :class="isOwnMessage(msg) ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-primary/12 text-primary'"
                            >
                              {{ seg.text }}
                            </span>
                            <template v-else>{{ seg.text }}</template>
                          </template>
                        </p>

                        <!-- Bubble Footer Metadata (Star / Pinned / Edited / Time / Blue Read Check) -->
                        <button
                          v-if="isOwnMessage(msg)"
                          type="button"
                          data-chat-popover
                          class="mt-1 ml-auto flex items-center justify-end gap-1 rounded-md px-1 py-0.5 text-[10px] tabular-nums text-primary-foreground/75 transition-colors hover:bg-primary-foreground/10"
                          :title="msg.seen_by.length > 0 ? uiCopy.seenBySummary(msg.seen_by.length) : uiCopy.nobodySeenYet"
                          @click.stop="toggleSeenByPopover(msg.id)"
                        >
                          <Star v-if="isMessageStarred(msg.id)" class="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                          <Pin v-if="msg.is_pinned" class="h-2.5 w-2.5" />
                          <span v-if="msg.edited_at">{{ t('chat.editedTag') }} ·</span>
                          <span>{{ formatCompactClock(msg.created_at) }}</span>
                          <CheckCheck
                            class="h-3.5 w-3.5 transition-colors"
                            :class="msg.seen_by.length > 0 ? 'text-sky-300 dark:text-sky-600' : 'text-primary-foreground/60'"
                          />
                        </button>
                        <div
                          v-else
                          class="mt-1 flex items-center justify-end gap-1.5 text-[10px] tabular-nums text-muted-foreground"
                        >
                          <Star v-if="isMessageStarred(msg.id)" class="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                          <Pin v-if="msg.is_pinned" class="h-2.5 w-2.5" />
                          <span v-if="msg.edited_at">{{ t('chat.editedTag') }} ·</span>
                          <span>{{ formatCompactClock(msg.created_at) }}</span>
                        </div>
                      </template>
                        </div>

                        <!-- WhatsApp Message Detail Dropdown Menu (Opens on Chevron Click) -->
                        <div
                          v-if="openMessageMenuFor === msg.id"
                          data-chat-popover
                          class="absolute z-40 w-48 rounded-2xl border border-border/65 bg-card/95 p-1.5 text-xs shadow-xl backdrop-blur-xl"
                          :class="[
                            isOwnMessage(msg) ? 'right-0' : 'left-0',
                            displayedMessages.length > 2 && idx >= displayedMessages.length - 2 ? 'bottom-8' : 'top-7',
                          ]"
                          @click.stop
                        >
                          <button
                            type="button"
                            data-message-seen-btn
                            class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/60"
                            @click="runMessageMenuAction('info', msg)"
                          >
                            <Info class="h-3.5 w-3.5 text-muted-foreground" />
                            <span>{{ uiCopy.messageInfoTitle }}</span>
                          </button>
                          <button
                            type="button"
                            class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/60"
                            @click="runMessageMenuAction('reply', msg)"
                          >
                            <CornerUpLeft class="h-3.5 w-3.5 text-muted-foreground" />
                            <span>{{ t('chat.replyAction') }}</span>
                          </button>
                          <button
                            type="button"
                            class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/60"
                            @click="runMessageMenuAction('copy', msg)"
                          >
                            <Copy class="h-3.5 w-3.5 text-muted-foreground" />
                            <span>{{ uiCopy.copyMenuAction }}</span>
                          </button>
                          <button
                            type="button"
                            class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/60"
                            @click="runMessageMenuAction('react', msg)"
                          >
                            <Smile class="h-3.5 w-3.5 text-muted-foreground" />
                            <span>{{ uiCopy.reactMenuAction }}</span>
                          </button>
                          <button
                            type="button"
                            class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/60"
                            @click="runMessageMenuAction('forward', msg)"
                          >
                            <Forward class="h-3.5 w-3.5 text-muted-foreground" />
                            <span>{{ uiCopy.forwardMenuAction }}</span>
                          </button>
                          <button
                            type="button"
                            class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/60"
                            @click="runMessageMenuAction('pin', msg)"
                          >
                            <Pin class="h-3.5 w-3.5 text-muted-foreground" />
                            <span>{{ msg.is_pinned ? t('chat.unpinMessage') : t('chat.pinMessage') }}</span>
                          </button>
                          <button
                            type="button"
                            class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/60"
                            @click="runMessageMenuAction('star', msg)"
                          >
                            <Star
                              class="h-3.5 w-3.5"
                              :class="isMessageStarred(msg.id) ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground'"
                            />
                            <span>{{ isMessageStarred(msg.id) ? uiCopy.unstarMenuAction : uiCopy.starMenuAction }}</span>
                          </button>
                          <button
                            v-if="isOwnMessage(msg)"
                            type="button"
                            class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-foreground transition-colors hover:bg-muted/60"
                            @click="runMessageMenuAction('edit', msg)"
                          >
                            <Pencil class="h-3.5 w-3.5 text-muted-foreground" />
                            <span>{{ t('chat.editAction') }}</span>
                          </button>
                          <div v-if="canDeleteMessage(msg)" class="my-1 border-t border-border/45" />
                          <button
                            v-if="canDeleteMessage(msg)"
                            type="button"
                            class="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-destructive transition-colors hover:bg-destructive/10"
                            @click="runMessageMenuAction('delete', msg)"
                          >
                            <Trash2 class="h-3.5 w-3.5" />
                            <span>{{ t('chat.deleteAction') }}</span>
                          </button>
                        </div>

                        <!-- Floating Emoji Reaction Menu (Zero In-Flow Space, Absolute Overlay) -->
                        <div
                          v-if="openReactionMenuFor === msg.id"
                          data-chat-popover
                          class="absolute z-40 rounded-2xl border border-border/65 bg-card/95 shadow-xl backdrop-blur-md"
                          :class="[
                            isOwnMessage(msg) ? 'right-0' : 'left-0',
                            idx === 0 ? 'top-full mt-1.5' : '-top-11',
                            expandedReactionsFor === msg.id ? 'p-2' : 'flex items-center gap-0.5 rounded-full px-1.5 py-0.5',
                          ]"
                          @click.stop
                        >
                          <div
                            v-if="expandedReactionsFor === msg.id"
                            class="grid grid-cols-6 gap-1"
                          >
                            <button
                              v-for="em in CHAT_ALL_REACTIONS"
                              :key="em"
                              type="button"
                              class="flex h-7 w-7 items-center justify-center rounded-lg text-sm transition-transform hover:scale-115 hover:bg-muted/60"
                              @click="pickReaction(msg.id, em)"
                            >
                              {{ em }}
                            </button>
                          </div>
                          <template v-else>
                            <button
                              v-for="em in CHAT_QUICK_REACTIONS"
                              :key="em"
                              type="button"
                              class="rounded-full p-1 text-sm transition-transform hover:scale-125"
                              @click="pickReaction(msg.id, em)"
                            >
                              {{ em }}
                            </button>
                            <button
                              type="button"
                              data-chat-popover
                              class="ml-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-muted/60 text-muted-foreground transition-colors hover:bg-primary/15 hover:text-primary"
                              :title="uiCopy.moreReactions"
                              :aria-label="uiCopy.moreReactions"
                              @click="expandedReactionsFor = msg.id"
                            >
                              <Plus class="h-3.5 w-3.5" />
                            </button>
                          </template>
                        </div>

                        <!-- Floating "Mesaj Bilgisi / Kimler Gördü" Popover (Zero In-Flow Space, Absolute Overlay) -->
                        <div
                          v-if="seenByMessageId === msg.id"
                          data-chat-popover
                          class="absolute z-40 w-64 space-y-2.5 rounded-2xl border border-border/65 bg-card/95 p-3 text-xs shadow-2xl backdrop-blur-xl sm:w-72"
                          :class="[
                            isOwnMessage(msg) ? 'right-0' : 'left-0',
                            displayedMessages.length > 2 && idx >= displayedMessages.length - 2 ? 'bottom-8' : 'top-8',
                          ]"
                          @click.stop
                        >
                          <div class="flex items-center justify-between border-b border-border/45 pb-2">
                            <div class="flex items-center gap-1.5 font-semibold text-foreground">
                              <Eye class="h-3.5 w-3.5 text-primary" />
                              <span>{{ uiCopy.messageInfoTitle }}</span>
                            </div>
                            <button
                              type="button"
                              class="rounded p-0.5 text-muted-foreground hover:text-foreground"
                              :aria-label="t('common.close')"
                              @click="seenByMessageId = null"
                            >
                              <X class="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div class="flex items-center justify-between rounded-lg bg-muted/45 px-2 py-1 text-[10px] text-muted-foreground">
                            <span>{{ uiCopy.sentAtLabel }}</span>
                            <span class="tabular-nums text-foreground">{{ formatShortTime(msg.created_at) }}</span>
                          </div>

                          <div class="space-y-1.5">
                            <p class="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                              <CheckCheck class="h-3 w-3 text-sky-500" />
                              <span>{{ uiCopy.seenSectionLabel(msg.seen_by.length) }}</span>
                            </p>
                            <div v-if="msg.seen_by.length" class="max-h-36 space-y-1 overflow-y-auto pr-0.5">
                              <div
                                v-for="entry in msg.seen_by"
                                :key="entry.user_id"
                                class="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1 hover:bg-muted/40"
                              >
                                <div class="flex min-w-0 items-center gap-2">
                                  <span
                                    class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold"
                                    :class="avatarClasses[entry.avatar_tone]"
                                  >
                                    {{ accountInitials(entry.display_name || entry.username || '?') }}
                                  </span>
                                  <div class="min-w-0">
                                    <p class="truncate text-[11px] font-medium text-foreground">
                                      {{ entry.display_name || (entry.username ? '@' + entry.username : 'Member') }}
                                    </p>
                                    <p v-if="entry.username" class="truncate font-mono text-[10px] text-muted-foreground">
                                      @{{ entry.username }}
                                    </p>
                                  </div>
                                </div>
                                <span class="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                                  {{ formatShortTime(entry.read_at) }}
                                </span>
                              </div>
                            </div>
                            <p v-else class="py-1 text-[11px] text-muted-foreground">
                              {{ uiCopy.nobodySeenYet }}
                            </p>
                          </div>

                          <div
                            v-if="selectedConv.kind === 'team' && unseenMembersFor(msg).length > 0"
                            class="space-y-1.5 border-t border-border/45 pt-2"
                          >
                            <p class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                              {{ uiCopy.unseenSectionLabel(unseenMembersFor(msg).length) }}
                            </p>
                            <div class="max-h-28 space-y-1 overflow-y-auto pr-0.5">
                              <div
                                v-for="member in unseenMembersFor(msg)"
                                :key="member.user_id"
                                class="flex items-center gap-2 rounded-lg px-1.5 py-1 text-muted-foreground"
                              >
                                <span
                                  class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold opacity-75"
                                  :class="avatarClasses[member.avatar_tone]"
                                >
                                  {{ accountInitials(member.display_name || member.username || '?') }}
                                </span>
                                <span class="truncate text-[11px]">
                                  {{ member.display_name || (member.username ? '@' + member.username : 'Member') }}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <!-- Reactions Attached Below Bubble (Static badges only, takes minimal space only when reacted) -->
                    <div
                      v-if="msg.reactions.length"
                      class="mt-1 flex flex-wrap items-center gap-1"
                      :class="isOwnMessage(msg) ? 'justify-end' : 'justify-start'"
                    >
                      <button
                        v-for="r in msg.reactions"
                        :key="r.emoji"
                        type="button"
                        class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] tabular-nums shadow-2xs transition-colors"
                        :class="
                          r.reacted_by_me
                            ? 'border-primary/40 bg-card font-medium text-primary'
                            : 'border-border/55 bg-card/90 text-muted-foreground hover:border-border'
                        "
                        @click="chatStore.toggleReaction(msg.id, r.emoji)"
                      >
                        <span>{{ r.emoji }}</span>
                        <span>{{ r.count }}</span>
                      </button>
                    </div>
                  </div>
                </article>
              </template>
            </div>

            <!-- Rich Centered Welcome Hero for Empty Conversations -->
            <div v-else class="flex h-full min-h-[240px] items-center justify-center p-4">
              <div class="w-full max-w-md rounded-3xl border border-border/55 bg-card/90 p-6 text-center shadow-sm backdrop-blur-md">
                <div class="mx-auto mb-3 flex justify-center">
                  <button
                    type="button"
                    class="outline-none transition-transform"
                    :class="selectedConv.kind === 'dm' || selectedConv.avatar_url ? 'cursor-pointer hover:scale-105' : 'cursor-default'"
                    :title="selectedConv.kind === 'dm' ? 'Profili görüntüle' : selectedConv.avatar_url ? 'Fotoğrafı büyüt' : undefined"
                    @click="selectedConv.kind === 'dm' && selectedConv.peer_user_id ? openPublicProfile(selectedConv.peer_user_id) : selectedConv.avatar_url && openProfilePhotoPreview({ url: selectedConv.avatar_url, name: selectedConv.title })"
                  >
                    <GroupAvatar
                      v-if="selectedConv.kind === 'team'"
                      :name="selectedConv.title"
                      :tone="selectedConv.avatar_tone"
                      :url="selectedConv.avatar_url"
                      size="xl"
                    />
                    <span
                      v-else
                      class="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full text-base font-semibold"
                      :class="selectedConv.avatar_url ? 'bg-muted' : avatarClasses[selectedConv.avatar_tone]"
                    >
                      <img v-if="selectedConv.avatar_url" :src="selectedConv.avatar_url" :alt="selectedConv.title" class="h-full w-full object-cover" />
                      <template v-else>{{ accountInitials(selectedConv.title) }}</template>
                    </span>
                  </button>
                </div>

                <h3 class="text-sm font-semibold tracking-tight text-foreground">{{ selectedConv.title }}</h3>
                <p class="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {{ t('chat.emptyMessages') }}
                </p>

                <!-- Quick Starter Chips (Only shown when not filtering) -->
                <div
                  v-if="!messageSearchInput && !chatStore.pinnedOnly && !starredOnly && !composerUnavailable"
                  class="mt-4 flex flex-wrap justify-center gap-1.5"
                >
                  <button
                    v-for="starter in starterPrompts"
                    :key="starter"
                    type="button"
                    class="rounded-full border border-border/60 bg-background/75 px-3 py-1.5 text-[11px] font-medium text-foreground/85 transition-all hover:border-primary/40 hover:bg-primary/[0.06] hover:text-primary"
                    :disabled="chatStore.sending"
                    @click="sendQuickStarter(starter)"
                  >
                    {{ starter }}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- SLIM WHATSAPP STYLE BOTTOM COMPOSER BAR -->
          <footer class="shrink-0 border-t border-border/50 bg-card/95 px-4 py-3 backdrop-blur-md">
            <div
              v-if="composerUnavailable"
              data-chat-composer-unavailable
              role="status"
              class="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/50 px-3 py-2 text-xs text-muted-foreground"
            >
              <span>{{ selectedConv.is_peer_blocked ? uiCopy.ownBlockedComposer : uiCopy.unavailableComposer }}</span>
              <button
                v-if="selectedConv.is_peer_blocked"
                data-chat-composer-unblock
                type="button"
                class="shrink-0 rounded-lg border border-border/70 px-2.5 py-1.5 font-semibold text-foreground hover:bg-background"
                @click="runConvAction('block', selectedConv)"
              >{{ uiCopy.unblockPeerAction }}</button>
            </div>
            <!-- Contextual Reply Strip -->
            <div
              v-if="replyTarget && !composerUnavailable"
              class="mb-2.5 flex items-center justify-between gap-2 rounded-xl border-l-2 border-primary bg-muted/45 px-3 py-1.5 text-[11px]"
            >
              <div class="flex min-w-0 items-center gap-2">
                <CornerUpLeft class="h-3 w-3 shrink-0 text-primary" />
                <span class="font-medium text-foreground">
                  {{
                    t('chat.replyingTo', {
                      name: replyTarget.sender_display_name || (replyTarget.sender_username ? '@' + replyTarget.sender_username : 'Member'),
                    })
                  }}
                </span>
                <span class="truncate text-muted-foreground">{{ replyTarget.body }}</span>
              </div>
              <button type="button" class="rounded p-0.5 text-muted-foreground hover:text-foreground" @click="replyTarget = null">
                <X class="h-3 w-3" />
              </button>
            </div>

            <!-- Floating Emoji / Mention Pickers (Auto-dismiss on outside click) -->
            <div
              v-if="composerEmojiOpen && !composerUnavailable"
              data-chat-popover
              class="mb-2.5 grid max-w-[340px] grid-cols-8 gap-1 rounded-2xl border border-border/65 bg-background/95 p-2 shadow-lg backdrop-blur-md"
            >
              <button
                v-for="em in CHAT_ALL_REACTIONS"
                :key="em"
                type="button"
                class="flex h-8 w-8 items-center justify-center rounded-lg text-base transition-transform hover:scale-115 hover:bg-muted/60"
                @click="insertComposerEmoji(em)"
              >
                {{ em }}
              </button>
            </div>

            <div
              v-if="mentionPickerOpen && groupMentionCandidates.length && !composerUnavailable"
              data-chat-popover
              class="mb-2.5 flex flex-wrap items-center gap-1.5 rounded-2xl border border-border/60 bg-background/95 px-3 py-2 text-[11px] shadow-md"
            >
              <span class="inline-flex items-center gap-1 text-muted-foreground">
                <AtSign class="h-3 w-3" />
                {{ t('chat.quickMentionLabel') }}
              </span>
              <button
                v-for="member in groupMentionCandidates"
                :key="member.user_id"
                type="button"
                class="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-foreground hover:bg-primary/15 hover:text-primary"
                @click="insertMention(member.username!)"
              >
                @{{ member.username }}
              </button>
            </div>

            <!-- Single-Row Sleek Messaging Bar -->
            <form class="flex items-end gap-2" @submit.prevent="handleSendMessage">
              <div class="flex shrink-0 items-center gap-1 pb-0.5">
                <button
                  type="button"
                  data-chat-emoji-btn
                  data-chat-popover
                  class="inline-flex h-10 w-10 items-center justify-center rounded-xl transition-colors"
                  :class="
                    composerEmojiOpen
                      ? 'bg-primary/12 text-primary'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                  "
                  :disabled="composerUnavailable"
                  :title="uiCopy.emojiPickerLabel"
                  :aria-label="uiCopy.emojiPickerLabel"
                  @click="toggleComposerEmoji"
                >
                  <Smile class="h-4 w-4" />
                </button>

                <button
                  v-if="groupMentionCandidates.length"
                  type="button"
                  data-chat-popover
                  class="inline-flex h-10 w-10 items-center justify-center rounded-xl transition-colors"
                  :class="
                    mentionPickerOpen
                      ? 'bg-primary/12 text-primary'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                  "
                  :title="t('chat.quickMentionLabel')"
                  :aria-label="t('chat.quickMentionLabel')"
                  @click="toggleMentionPicker"
                >
                  <AtSign class="h-4 w-4" />
                </button>
              </div>

              <textarea
                ref="composerInputEl"
                v-model="composerText"
                rows="1"
                maxlength="4000"
                data-chat-composer
                class="min-h-[42px] max-h-28 min-w-0 flex-1 resize-none rounded-2xl border border-border/60 bg-muted/40 px-4 py-2.5 text-[13px] leading-snug text-foreground outline-none transition-all focus:border-primary/45 focus:bg-background focus:ring-2 focus:ring-primary/10 placeholder:text-muted-foreground/65"
                :disabled="composerUnavailable"
                :placeholder="composerUnavailable ? uiCopy.unavailableComposer : t('chat.composerPlaceholder')"
                @keydown.enter.exact.prevent="handleSendMessage"
              />

              <button
                type="submit"
                data-chat-send-btn
                class="inline-flex h-[42px] shrink-0 items-center gap-1.5 rounded-2xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-xs transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-40"
                :disabled="composerUnavailable || chatStore.sending || !composerText.trim()"
              >
                <Send class="h-3.5 w-3.5" />
                <span>{{ t('chat.sendButton') }}</span>
              </button>
            </form>
          </footer>
        </div>

        <!-- WhatsApp-Style "Mesajlarda Ara" Side Panel -->
        <aside
          v-if="messageSearchOpen"
          class="flex w-80 shrink-0 flex-col border-l border-border/60 bg-card/95 backdrop-blur-md sm:w-96"
        >
          <!-- Drawer Header (Close cross + Title) -->
          <header class="flex h-14 items-center gap-3 border-b border-border/40 px-4">
            <button
              type="button"
              class="inline-flex h-8 w-8 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
              :aria-label="t('common.close')"
              @click="closeMessageSearch"
            >
              <X class="h-4 w-4" />
            </button>
            <h2 class="text-sm font-semibold tracking-tight text-foreground">
              {{ uiCopy.searchInMessagesTitle }}
            </h2>
          </header>

          <!-- Search Input & Calendar Row -->
          <div class="border-b border-border/40 p-3">
            <div class="flex items-center gap-2">
              <!-- Date Filter Button -->
              <div class="relative">
                <button
                  type="button"
                  class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                  :title="uiCopy.searchByDateTitle"
                  :aria-label="uiCopy.searchByDateTitle"
                  @click="openDatePicker"
                >
                  <Calendar class="h-4 w-4" />
                </button>
                <input
                  ref="datePickerEl"
                  type="date"
                  class="pointer-events-none absolute inset-0 opacity-0"
                  @change="onDateFilterChange"
                />
              </div>

              <!-- Search Pill Container -->
              <div
                class="flex h-9 flex-1 items-center gap-2 rounded-full border border-border/70 bg-background/85 px-3 transition-colors focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20 dark:focus-within:border-emerald-400"
              >
                <Search class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <input
                  ref="messageSearchEl"
                  v-model="messageSearchInput"
                  type="text"
                  inputmode="search"
                  autocomplete="off"
                  spellcheck="false"
                  class="min-w-0 flex-1 border-0 bg-transparent text-xs text-foreground !outline-none focus:ring-0 placeholder:text-muted-foreground/60 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
                  :placeholder="t('chat.searchMessagesPlaceholder')"
                  :aria-label="t('chat.searchMessagesPlaceholder')"
                  @keydown.esc="closeMessageSearch"
                />
                <button
                  v-if="messageSearchInput"
                  type="button"
                  class="rounded p-0.5 text-muted-foreground hover:text-foreground"
                  :aria-label="t('common.close')"
                  @click="messageSearchInput = ''"
                >
                  <X class="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>

          <!-- Results Stream (WhatsApp Exact Design) -->
          <div class="min-h-0 flex-1 overflow-y-auto px-2 py-2">
            <!-- Empty state before searching -->
            <div
              v-if="!messageSearchInput.trim() && !dateFilterValue"
              class="flex h-48 flex-col items-center justify-center px-4 text-center text-xs text-muted-foreground"
            >
              <Search class="mb-2.5 h-8 w-8 text-muted-foreground/30" />
              <p>{{ uiCopy.searchInMessagesHint }}</p>
            </div>

            <!-- No matches state -->
            <div
              v-else-if="matchedMessageResults.length === 0"
              class="flex h-48 flex-col items-center justify-center px-4 text-center text-xs text-muted-foreground"
            >
              <p>{{ uiCopy.noMessagesFound }}</p>
            </div>

            <!-- List of matching messages -->
            <div v-else class="space-y-1">
              <div
                v-for="msgItem in matchedMessageResults"
                :key="msgItem.id"
                role="button"
                tabindex="0"
                class="group flex cursor-pointer flex-col gap-1 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-muted/50"
                @click="jumpToMessage(msgItem.id)"
              >
                <!-- Date / Time Header -->
                <div class="flex items-center justify-between text-[11px] text-muted-foreground/85">
                  <span class="font-medium">{{ formatSearchResultDate(msgItem.created_at) }}</span>
                  <span v-if="dateFilterValue" class="text-[10px] tabular-nums text-muted-foreground/60">
                    {{ formatCompactClock(msgItem.created_at) }}
                  </span>
                </div>

                <!-- Message Preview with Ticks & Highlighted Query -->
                <div class="flex items-start gap-1.5 text-xs text-foreground/90">
                  <span v-if="isOwnMessage(msgItem)" class="mt-0.5 shrink-0 text-muted-foreground">
                    <CheckCheck v-if="msgItem.seen_by.length > 0" class="h-3 w-3 text-sky-400" />
                    <Check v-else class="h-3 w-3" />
                  </span>

                  <p class="line-clamp-2 min-w-0 flex-1 leading-snug">
                    <template v-for="(part, pIdx) in highlightParts(msgItem.body, messageSearchInput)" :key="pIdx">
                      <span
                        v-if="part.isMatch"
                        class="font-bold text-emerald-600 dark:text-emerald-400"
                      >{{ part.text }}</span>
                      <span v-else>{{ part.text }}</span>
                    </template>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </template>
  </template>

  <!-- COMMUNITY MAIN HUB VIEW (When activeMainTab === 'communities') -->
  <template v-else>
    <div class="relative flex min-h-0 flex-1 flex-col">
      <!-- Fixed Sticky Header: Never moves when scrolling content below -->
      <header class="chat-detail-header flex min-h-[64px] shrink-0 items-center justify-between gap-3 border-b border-border/50 bg-card/95 px-5 py-3 backdrop-blur-md">
        <div class="flex min-w-0 items-center gap-3">
          <template v-if="selectedCommunityDetail">
            <button
              type="button"
              class="shrink-0 outline-none transition-transform"
              :class="selectedCommunityDetail.avatar_url ? 'cursor-zoom-in hover:scale-105' : 'cursor-default'"
              :title="selectedCommunityDetail.avatar_url ? 'Fotoğrafı büyüt' : undefined"
              @click="selectedCommunityDetail.avatar_url && openProfilePhotoPreview({ url: selectedCommunityDetail.avatar_url, name: selectedCommunityDetail.name, subtitle: selectedCommunityDetail.group_code ? `#${selectedCommunityDetail.group_code}` : '' })"
            >
              <GroupAvatar
                :name="selectedCommunityDetail.name"
                :tone="selectedCommunityDetail.avatar_tone"
                :url="selectedCommunityDetail.avatar_url"
                size="md"
                class="!h-10 !w-10 !rounded-xl shrink-0"
              />
            </button>
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <h2 class="truncate text-sm font-semibold tracking-tight text-foreground">{{ selectedCommunityDetail.name }}</h2>
                <span class="rounded-md bg-muted/60 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                  {{ t(`community.categories.${selectedCommunityDetail.category}`) }}
                </span>
                <span
                  v-if="liveMembers.length > 0"
                  class="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400"
                >
                  <span class="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse motion-reduce:animate-none" />
                  {{ liveMembers.length }} Canlı
                </span>
              </div>
              <p class="truncate text-xs text-muted-foreground">
                {{ selectedCommunityDetail.member_count }} üye • {{ formatHours(selectedCommunityDetail.total_focus_seconds) }}
              </p>
            </div>
          </template>
          <template v-else>
            <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Users class="h-5 w-5" />
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <h2 class="truncate text-sm font-semibold tracking-tight text-foreground">{{ uiCopy.communitiesTabTitle }}</h2>
                <span
                  v-if="communityLiveCount > 0"
                  class="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400"
                >
                  <span class="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse motion-reduce:animate-none" />
                  {{ communityLiveCount }} Canlı
                </span>
              </div>
            </div>
          </template>
        </div>

        <div class="flex shrink-0 items-center gap-2">
          <button
            type="button"
            class="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border/60 bg-card px-3 text-xs font-semibold text-foreground shadow-2xs transition-all hover:bg-muted/50 active:scale-[0.98]"
            @click="openSessionModal(selectedCommunityDetail?.id)"
          >
            <Radio class="h-3.5 w-3.5 text-primary animate-pulse motion-reduce:animate-none" />
            <span>{{ uiCopy.startSessionBtn }}</span>
          </button>
        </div>
      </header>

      <!-- Scrollable Main Content Container: ONLY this scrolls! -->
      <div class="chat-canvas flex min-h-0 flex-1 flex-col overflow-y-auto p-4 sm:p-6">
        <!-- Empty State when no community selected -->
        <div
          v-if="!selectedCommunityDetail"
          class="flex h-full min-h-[380px] flex-1 flex-col items-center justify-center p-8 text-center"
        >
          <div class="mb-3.5 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Compass class="h-7 w-7" />
          </div>
          <h3 class="text-sm font-semibold tracking-tight text-foreground">{{ uiCopy.selectCommunityTitle }}</h3>
          <p class="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
            {{ uiCopy.selectCommunityDesc }}
          </p>
        </div>

        <!-- Selected Community Detail View (matching Image 2) -->
        <div v-else class="space-y-4">
          <!-- Back button & Group Code bar -->
          <div class="flex items-center justify-between gap-3">
            <button
              type="button"
              class="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border/60 bg-card/80 px-3 text-xs font-medium text-foreground transition-all hover:bg-muted/60"
              @click="selectedCommunityId = null"
            >
              <ArrowLeft class="h-3.5 w-3.5" />
              <span>{{ uiCopy.backToGroupsAction }}</span>
            </button>

            <button
              v-if="selectedCommunityDetail.group_code"
              type="button"
              class="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border/60 bg-card/80 px-3 font-mono text-xs text-muted-foreground transition-all hover:border-primary/40 hover:text-foreground"
              :title="t('community.copyCode')"
              @click="copyGroupCode(selectedCommunityDetail.group_code)"
            >
              <span class="text-primary font-bold">#</span>
              <span class="font-semibold text-foreground">{{ selectedCommunityDetail.group_code }}</span>
              <Copy class="ml-1 h-3.5 w-3.5 opacity-60" />
            </button>
          </div>

          <!-- Main Hero Detail Card -->
          <section class="overflow-hidden rounded-2xl border border-border/60 bg-card/80 shadow-sm backdrop-blur-md">
            <!-- Hero Header -->
            <div class="border-b border-border/40 p-4.5 sm:p-6">
              <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div class="flex min-w-0 items-center gap-4">
                  <button
                    type="button"
                    class="shrink-0 outline-none transition-transform"
                    :class="selectedCommunityDetail.avatar_url ? 'cursor-zoom-in hover:scale-105' : 'cursor-default'"
                    :title="selectedCommunityDetail.avatar_url ? 'Fotoğrafı büyüt' : undefined"
                    @click="selectedCommunityDetail.avatar_url && openProfilePhotoPreview({ url: selectedCommunityDetail.avatar_url, name: selectedCommunityDetail.name, subtitle: selectedCommunityDetail.group_code ? `#${selectedCommunityDetail.group_code}` : '' })"
                  >
                    <GroupAvatar
                      :name="selectedCommunityDetail.name"
                      :tone="selectedCommunityDetail.avatar_tone"
                      :url="selectedCommunityDetail.avatar_url"
                      size="lg"
                      class="!h-16 !w-16 !rounded-2xl shadow-sm shrink-0"
                    />
                  </button>
                  <div class="min-w-0 space-y-1.5">
                    <div class="flex flex-wrap items-center gap-2">
                      <h1 class="truncate text-lg font-bold tracking-tight text-foreground sm:text-xl">
                        {{ selectedCommunityDetail.name }}
                      </h1>
                      <span class="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary">
                        {{ t(`community.categories.${selectedCommunityDetail.category}`) }}
                      </span>
                    </div>

                    <p v-if="selectedCommunityDetail.description" class="line-clamp-2 max-w-2xl text-xs leading-relaxed text-muted-foreground">
                      {{ selectedCommunityDetail.description }}
                    </p>

                    <div class="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-muted-foreground">
                      <span class="inline-flex items-center gap-1.5">
                        <Users class="h-3.5 w-3.5 text-primary/70" />
                        <strong class="font-semibold text-foreground">{{ selectedCommunityDetail.member_count }}/{{ selectedCommunityDetail.max_members }}</strong>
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
                        <span>şu an odaklanıyor</span>
                      </span>
                      <span class="text-border/60">•</span>
                      <span class="inline-flex items-center gap-1.5">
                        <Clock class="h-3.5 w-3.5 text-primary/70" />
                        <strong class="font-semibold text-foreground">{{ formatHours(selectedCommunityDetail.total_focus_seconds) }}</strong>
                      </span>
                    </div>

                    <div v-if="selectedCommunityDetail.tags.length" class="flex flex-wrap items-center gap-1 pt-1">
                      <span
                        v-for="tag in selectedCommunityDetail.tags"
                        :key="tag"
                        class="rounded-md bg-muted/60 px-2 py-0.5 text-[10px] text-muted-foreground font-medium"
                      >
                        #{{ tag }}
                      </span>
                    </div>
                  </div>
                </div>

                <!-- Primary Action Buttons -->
                <div class="flex shrink-0 flex-wrap items-center gap-2.5">
                  <button
                    v-if="selectedCommunityDetail.is_member"
                    type="button"
                    class="inline-flex h-9 items-center gap-2 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-2xs transition-all hover:opacity-90 active:scale-[0.98]"
                    @click="launchGroupFocusRoom(selectedCommunityDetail.id)"
                  >
                    <Flame class="h-4 w-4" />
                    <span>Canlı Odak Odası</span>
                  </button>

                  <button
                    v-if="selectedCommunityDetail.is_member"
                    type="button"
                    class="inline-flex h-9 items-center gap-2 rounded-xl border border-border/70 bg-card px-3.5 text-xs font-semibold text-foreground transition-all hover:border-primary/40 hover:bg-muted/40 hover:text-primary active:scale-[0.98]"
                    @click="jumpToGroupChat(selectedCommunityDetail.id)"
                  >
                    <MessageSquare class="h-4 w-4" />
                    <span>Grup Sohbeti</span>
                  </button>

                  <span
                    v-else-if="selectedCommunityDetail.has_pending_request"
                    class="inline-flex h-9 items-center rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 text-xs font-medium text-amber-600 dark:text-amber-300"
                  >
                    {{ t('community.pendingApproval') }}
                  </span>

                  <button
                    v-else-if="selectedCommunityDetail.join_policy === 'open'"
                    type="button"
                    class="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-2xs transition-all hover:opacity-90 active:scale-[0.98]"
                    :disabled="teamsStore.busy"
                    @click="handleJoinGroup(selectedCommunityDetail.id)"
                  >
                    <Plus class="h-4 w-4" />
                    <span>{{ t('community.joinOpen') }}</span>
                  </button>

                  <button
                    v-else-if="selectedCommunityDetail.join_policy === 'approval'"
                    type="button"
                    class="inline-flex h-9 items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-3.5 text-xs font-medium text-primary transition-all hover:bg-primary/20 active:scale-[0.98]"
                    :disabled="teamsStore.busy"
                    @click="openRequestModal(selectedCommunityDetail.id, selectedCommunityDetail.name)"
                  >
                    <Lock class="h-3.5 w-3.5" />
                    <span>{{ t('community.requestJoin') }}</span>
                  </button>
                </div>
              </div>
            </div>

            <!-- Tab Navigation (Liderlik & Canlı Odak, Ortak Çalışma Alanı, Etkinlik Akışı, Üyeler) -->
            <nav class="flex items-center gap-1 border-b border-border/40 px-4 pt-1 sm:px-6" role="tablist">
              <button
                v-for="subTab in [
                  { id: 'leaderboard', label: 'Liderlik & Canlı Odak', icon: Trophy },
                  { id: 'workspace', label: 'Ortak Çalışma Alanı', icon: FolderKanban },
                  { id: 'activity', label: 'Etkinlik Akışı', icon: Flame },
                  { id: 'members', label: 'Üyeler', icon: Users },
                ]"
                :key="subTab.id"
                type="button"
                role="tab"
                :aria-selected="communityDetailTab === subTab.id"
                class="relative inline-flex shrink-0 items-center gap-2 px-3.5 py-2.5 text-xs font-medium whitespace-nowrap transition-colors"
                :class="communityDetailTab === subTab.id ? 'text-primary font-semibold' : 'text-muted-foreground hover:text-foreground'"
                @click="communityDetailTab = subTab.id as any"
              >
                <component :is="subTab.icon" class="h-3.5 w-3.5" />
                <span>{{ subTab.label }}</span>
                <span
                  v-if="communityDetailTab === subTab.id"
                  class="absolute inset-x-0 bottom-0 h-0.5 rounded-t-full bg-primary"
                />
              </button>
            </nav>

            <!-- Tab Body -->
            <div class="p-4 sm:p-6">
              <!-- TAB 1: LİDERLİK & CANLI ODAK (2-Column Workspace) -->
              <div v-if="communityDetailTab === 'leaderboard'" class="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <!-- Left Column: Canlı Masa + Sıralama -->
                <div class="space-y-6 lg:col-span-8">
                  <!-- Canlı Çalışma Masası -->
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
                          {{ uiCopy.liveDeskTitle }}
                        </h2>
                        <span
                          v-if="liveMembers.length"
                          class="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400"
                        >
                          {{ liveMembers.length }} aktif
                        </span>
                      </div>

                      <!-- Desk Control (Masaya Otur / Kalk) -->
                      <form v-if="selectedCommunityDetail.is_member" class="flex items-center gap-2" @submit.prevent="toggleDeskPresence">
                        <input
                          v-if="!amIFocusing"
                          v-model="communityDeskTopic"
                          type="text"
                          maxlength="120"
                          class="h-9 w-48 sm:w-56 rounded-xl border border-border/70 bg-background/80 px-3 text-xs outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-primary/60 focus:ring-1 focus:ring-primary/40"
                          :placeholder="uiCopy.studyTopicPlaceholder"
                        />
                        <button
                          type="submit"
                          class="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-medium shadow-xs transition-all"
                          :class="
                            amIFocusing
                              ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'
                              : 'bg-primary text-primary-foreground hover:opacity-90'
                          "
                        >
                          <Flame v-if="!amIFocusing" class="h-3.5 w-3.5" />
                          <span>{{ amIFocusing ? uiCopy.leaveDesk : uiCopy.sitAtDesk }}</span>
                        </button>
                      </form>
                    </div>

                    <!-- Active Members or Empty Desk -->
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
                            {{ member.focus_label || 'Şu an odaklanıyor' }}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div v-else class="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/60 bg-background/30 py-6 text-center">
                      <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-muted/60 text-muted-foreground">
                        <Flame class="h-4 w-4 opacity-60" />
                      </div>
                      <p class="mt-2 text-xs font-medium text-foreground">{{ uiCopy.emptyDeskTitle }}</p>
                      <p class="mt-0.5 text-[11px] text-muted-foreground">{{ uiCopy.emptyDeskDesc }}</p>
                    </div>
                  </div>

                  <!-- Sıralama / Leaderboard -->
                  <div class="space-y-4 rounded-2xl border border-border/60 bg-muted/[0.12] p-4.5 sm:p-5">
                    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 pb-3.5">
                      <div class="flex items-center gap-2">
                        <Trophy class="h-4 w-4 text-amber-500" />
                        <h3 class="text-xs font-bold uppercase tracking-wider text-foreground">
                          {{ uiCopy.rankingTitle }}
                        </h3>
                      </div>

                      <div class="flex items-center gap-1 rounded-xl bg-muted/60 p-1 text-xs">
                        <button
                          v-for="p in (['day', 'week', 'all'] as const)"
                          :key="p"
                          type="button"
                          class="rounded-lg px-3 py-1 text-xs font-medium transition-all"
                          :class="
                            teamsStore.leaderboardPeriod === p
                              ? 'bg-background text-foreground shadow-xs font-semibold'
                              : 'text-muted-foreground hover:text-foreground'
                          "
                          @click="changeLeaderboardPeriod(p)"
                        >
                          {{ t(`community.leaderboard.${p}`) }}
                        </button>
                      </div>
                    </div>

                    <ul v-if="selectedCommunityDetail.leaderboard.length" class="divide-y divide-border/30">
                      <li
                        v-for="(entry, idx) in selectedCommunityDetail.leaderboard"
                        :key="entry.user_id"
                        class="flex items-center justify-between gap-3 py-2.5 text-xs transition-colors rounded-xl px-2.5 hover:bg-background/40"
                        :class="entry.user_id === auth.user?.id ? 'bg-primary/[0.04] border border-primary/20' : ''"
                      >
                        <div class="flex min-w-0 items-center gap-3">
                          <span
                            class="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
                            :class="
                              idx === 0
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                : idx === 1
                                  ? 'bg-slate-300/25 text-slate-700 dark:text-slate-300 border border-slate-400/30'
                                  : idx === 2
                                    ? 'bg-amber-700/15 text-amber-700 dark:text-amber-500 border border-amber-700/30'
                                    : 'bg-muted/50 text-muted-foreground text-[11px]'
                            "
                          >
                            {{ idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : idx + 1 }}
                          </span>

                          <span
                            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold overflow-hidden"
                            :class="[avatarClasses[entry.avatar_tone], entry.avatar_url ? 'cursor-zoom-in' : '']"
                            @click.stop="entry.avatar_url && openProfilePhotoPreview({ url: entry.avatar_url, name: entry.display_name || (entry.username ? '@' + entry.username : 'Member'), subtitle: entry.username ? '@' + entry.username : '' })"
                          >
                            <img v-if="entry.avatar_url" :src="entry.avatar_url" :alt="entry.display_name || entry.username || ''" class="h-full w-full object-cover" />
                            <template v-else>{{ accountInitials(entry.display_name || entry.username || '?') }}</template>
                          </span>

                          <div class="min-w-0">
                            <div class="flex items-center gap-2">
                              <p class="truncate font-medium text-foreground">
                                {{ entry.display_name || (entry.username ? '@' + entry.username : 'Member') }}
                              </p>
                              <span
                                v-if="entry.user_id === auth.user?.id"
                                class="rounded bg-primary/10 px-1.5 py-0.2 text-[10px] font-medium text-primary"
                              >
                                Sen
                              </span>
                              <span v-if="entry.is_focusing" class="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" title="Şu an odaklanıyor" />
                            </div>
                            <p v-if="entry.username" class="truncate font-mono text-[10px] text-muted-foreground">@{{ entry.username }}</p>
                          </div>
                        </div>

                        <span class="shrink-0 font-mono text-xs font-semibold text-foreground">
                          {{ formatHours(entry.focus_seconds) }}
                        </span>
                      </li>
                    </ul>

                    <p v-else class="py-6 text-center text-xs text-muted-foreground">
                      {{ t('community.leaderboard.empty') }}
                    </p>
                  </div>
                </div>

                <!-- Right Column: Haftalık Hedef + Duyuru + Grup Hakkında -->
                <div class="space-y-5 lg:col-span-4">
                  <!-- Haftalık Hedef -->
                  <div
                    v-if="selectedCommunityDetail.weekly_focus_goal_minutes > 0"
                    class="space-y-3.5 rounded-2xl border border-border/60 bg-muted/[0.12] p-4.5 sm:p-5"
                  >
                    <div class="flex items-center justify-between">
                      <div class="flex items-center gap-2">
                        <Target class="h-4 w-4 text-primary" />
                        <h3 class="text-xs font-bold uppercase tracking-wider text-foreground">
                          {{ uiCopy.weeklyGoalTitle }}
                        </h3>
                      </div>
                      <span class="font-mono text-xs font-bold text-primary">{{ weeklyGoalPercent }}%</span>
                    </div>

                    <div class="space-y-1.5">
                      <div class="h-2 w-full overflow-hidden rounded-full bg-muted/80">
                        <div
                          class="h-full rounded-full bg-primary transition-all duration-500"
                          :style="{ width: `${weeklyGoalPercent}%` }"
                        />
                      </div>
                      <div class="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>{{ formatHoursRaw(selectedCommunityDetail.weekly_team_focus_seconds) }} sa</span>
                        <span>{{ (selectedCommunityDetail.weekly_focus_goal_minutes / 60).toFixed(1) }} sa hedef</span>
                      </div>
                    </div>

                    <p class="text-[11px] leading-relaxed text-muted-foreground">
                      💪 Her odaklanma oturumu grubun ortak hedefine katkı sağlar.
                    </p>
                  </div>

                  <!-- Grup Duyurusu -->
                  <div
                    v-if="selectedCommunityDetail.pinned_announcement.trim()"
                    class="space-y-2.5 rounded-2xl border border-primary/25 bg-primary/[0.035] p-4.5 sm:p-5"
                  >
                    <div class="flex items-center gap-2 text-primary">
                      <Pin class="h-4 w-4" />
                      <h3 class="text-xs font-bold uppercase tracking-wider">
                        {{ uiCopy.announcementTitle }}
                      </h3>
                    </div>
                    <p class="whitespace-pre-line text-xs leading-relaxed text-foreground/90">
                      {{ selectedCommunityDetail.pinned_announcement }}
                    </p>
                  </div>

                  <!-- Grup Hakkında -->
                  <div class="space-y-2.5 rounded-2xl border border-border/60 bg-muted/[0.12] p-4.5 sm:p-5 text-xs">
                    <h3 class="font-bold uppercase tracking-wider text-muted-foreground text-[10px]">
                      {{ uiCopy.aboutGroupTitle }}
                    </h3>
                    <div class="space-y-2 text-muted-foreground">
                      <div class="flex justify-between">
                        <span>Kategori</span>
                        <span class="font-medium text-foreground">{{ t(`community.categories.${selectedCommunityDetail.category}`) }}</span>
                      </div>
                      <div class="flex justify-between">
                        <span>Görünürlük</span>
                        <span class="font-medium text-foreground">{{ t(`community.visibility.${selectedCommunityDetail.visibility}`) }}</span>
                      </div>
                      <div class="flex justify-between">
                        <span>Katılım Türü</span>
                        <span class="font-medium text-foreground">{{ t(`community.joinPolicy.${selectedCommunityDetail.join_policy}`) }}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Other subtabs (workspace, activity, members) -->
              <div v-else-if="communityDetailTab === 'workspace'" class="space-y-4">
                <div v-if="selectedCommunityDetail.projects.length" class="divide-y divide-border/40 rounded-xl border border-border/50 bg-background/35">
                  <div
                    v-for="proj in selectedCommunityDetail.projects"
                    :key="proj.id"
                    class="flex items-center justify-between p-3 text-xs"
                  >
                    <div>
                      <p class="font-medium text-foreground">{{ proj.name }}</p>
                      <p class="text-[11px] text-muted-foreground">
                        {{ proj.todo_count }} yapılacak • {{ proj.doing_count }} devam eden • {{ proj.done_count }} bitti
                      </p>
                    </div>
                  </div>
                </div>
                <p v-else class="py-8 text-center text-xs text-muted-foreground">Henüz paylaşılan proje yok.</p>
              </div>

              <div v-else-if="communityDetailTab === 'activity'" class="space-y-2">
                <div v-if="selectedCommunityDetail.activity_events.length" class="divide-y divide-border/30 rounded-xl border border-border/50 bg-background/35">
                  <div
                    v-for="ev in selectedCommunityDetail.activity_events"
                    :key="ev.id"
                    class="flex items-center justify-between p-3 text-xs"
                  >
                    <p class="text-foreground">
                      <strong>{{ ev.actor_name || 'Biri' }}</strong>: {{ ev.event_type }}
                    </p>
                  </div>
                </div>
                <p v-else class="py-8 text-center text-xs text-muted-foreground">Henüz etkinlik akışı yok.</p>
              </div>

              <div v-else-if="communityDetailTab === 'members'" class="space-y-2">
                <ul class="divide-y divide-border/30 rounded-xl border border-border/50 bg-background/35 px-3">
                  <li
                    v-for="member in selectedCommunityDetail.members"
                    :key="member.user_id"
                    class="flex items-center justify-between py-2.5 text-xs"
                  >
                    <div class="flex items-center gap-2.5">
                      <span
                        class="flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-semibold overflow-hidden"
                        :class="[avatarClasses[member.avatar_tone], member.avatar_url ? 'cursor-zoom-in' : '']"
                        @click.stop="member.avatar_url && openProfilePhotoPreview({ url: member.avatar_url, name: member.display_name || (member.username ? '@' + member.username : 'Member'), subtitle: member.username ? '@' + member.username : '' })"
                      >
                        <img v-if="member.avatar_url" :src="member.avatar_url" :alt="member.display_name || member.username || ''" class="h-full w-full object-cover" />
                        <template v-else>{{ accountInitials(member.display_name || member.username || '?') }}</template>
                      </span>
                      <div>
                        <p class="font-medium text-foreground">{{ member.display_name || member.username }}</p>
                        <p v-if="member.username" class="font-mono text-[10px] text-muted-foreground">@{{ member.username }}</p>
                      </div>
                    </div>
                    <span class="rounded bg-muted px-2 py-0.5 text-[10px] text-muted-foreground font-medium">
                      {{ t(`teams.roles.${member.role}`) }}
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  </template>
      </main>
    </section>

    <!-- LIVE SESSION INITIATION MODAL (🎙 Oturum Başlat) -->
    <div
      v-if="sessionModalOpen"
      class="fixed inset-0 z-[90] flex items-center justify-center bg-background/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      :aria-label="uiCopy.sessionModalTitle"
      @click.self="sessionModalOpen = false"
    >
      <div class="w-full max-w-md space-y-4 rounded-2xl border border-border/65 bg-card/95 p-5 shadow-2xl backdrop-blur-xl">
        <header class="flex items-center justify-between border-b border-border/40 pb-3">
          <div class="flex items-center gap-2">
            <Radio class="h-4 w-4 text-primary animate-pulse motion-reduce:animate-none" />
            <h2 class="text-sm font-semibold tracking-tight text-foreground">{{ uiCopy.sessionModalTitle }}</h2>
          </div>
          <button
            type="button"
            class="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            :aria-label="t('common.close')"
            @click="sessionModalOpen = false"
          >
            <X class="h-4 w-4" />
          </button>
        </header>

        <form class="space-y-3.5" @submit.prevent="startStudySession">
          <div class="space-y-1.5">
            <label class="block text-xs font-medium text-foreground">{{ uiCopy.sessionTopicLabel }}</label>
            <input
              v-model="sessionTopic"
              type="text"
              required
              class="w-full rounded-xl border border-border/60 bg-background/80 px-3 py-2 text-xs text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10"
              :placeholder="uiCopy.sessionTopicPlaceholder"
            />
          </div>

          <div class="space-y-1.5">
            <label class="block text-xs font-medium text-foreground">{{ uiCopy.sessionGroupLabel }}</label>
            <select
              v-model="sessionSelectedTeamId"
              class="w-full rounded-xl border border-border/60 bg-background/80 px-3 py-2 text-xs text-foreground outline-none focus:border-primary/60"
            >
              <option value="">{{ uiCopy.sessionGeneralDeskOption }}</option>
              <option v-for="team in teamsStore.teams" :key="team.id" :value="team.id">
                {{ team.name }}
              </option>
            </select>
          </div>

          <div class="space-y-1.5">
            <label class="block text-xs font-medium text-foreground">{{ uiCopy.sessionDurationLabel }}</label>
            <div class="grid grid-cols-3 gap-2">
              <button
                v-for="dur in [25, 50, 90]"
                :key="dur"
                type="button"
                class="rounded-xl border py-2 text-xs font-semibold transition-all"
                :class="
                  sessionDurationMinutes === dur
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border/60 bg-background/60 text-muted-foreground hover:text-foreground'
                "
                @click="sessionDurationMinutes = dur"
              >
                {{ dur }} dk
              </button>
            </div>
          </div>

          <div class="flex items-center justify-end gap-2 pt-2 border-t border-border/40">
            <button
              type="button"
              class="rounded-xl border border-border/60 px-4 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/50"
              @click="sessionModalOpen = false"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              class="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs transition-all hover:opacity-90 disabled:opacity-45"
              :disabled="teamsStore.busy || !sessionTopic.trim()"
            >
              <Radio class="h-3.5 w-3.5" />
              <span>{{ uiCopy.sessionStartAction }}</span>
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- CREATE COMMUNITY MODAL -->
    <div
      v-if="newCommunityModalOpen"
      class="fixed inset-0 z-[90] flex items-center justify-center bg-background/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      :aria-label="uiCopy.createCommunityModalTitle"
      @click.self="newCommunityModalOpen = false"
    >
      <div class="w-full max-w-md space-y-4 rounded-2xl border border-border/65 bg-card/95 p-5 shadow-2xl backdrop-blur-xl">
        <header class="flex items-center justify-between border-b border-border/40 pb-3">
          <div class="flex items-center gap-2">
            <Users class="h-4 w-4 text-primary" />
            <h2 class="text-sm font-semibold tracking-tight text-foreground">{{ uiCopy.createCommunityModalTitle }}</h2>
          </div>
          <button
            type="button"
            class="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            :aria-label="t('common.close')"
            @click="newCommunityModalOpen = false"
          >
            <X class="h-4 w-4" />
          </button>
        </header>

        <form class="space-y-3.5" @submit.prevent="submitCreateCommunity">
          <div class="space-y-1.5">
            <label class="block text-xs font-medium text-foreground">{{ t('community.createModal.nameLabel') }}</label>
            <input
              v-model="newCommunityForm.name"
              type="text"
              required
              class="w-full rounded-xl border border-border/60 bg-background/80 px-3 py-2 text-xs text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10"
              :placeholder="t('community.createModal.namePlaceholder')"
            />
          </div>

          <div class="space-y-1.5">
            <label class="block text-xs font-medium text-foreground">{{ t('community.createModal.descriptionLabel') }}</label>
            <textarea
              v-model="newCommunityForm.description"
              rows="2"
              class="w-full rounded-xl border border-border/60 bg-background/80 px-3 py-2 text-xs text-foreground outline-none focus:border-primary/60"
              :placeholder="t('community.createModal.descriptionPlaceholder')"
            />
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div class="space-y-1.5">
              <label class="block text-xs font-medium text-foreground">{{ t('community.createModal.categoryLabel') }}</label>
              <select
                v-model="newCommunityForm.category"
                class="w-full rounded-xl border border-border/60 bg-background/80 px-3 py-2 text-xs text-foreground outline-none focus:border-primary/60"
              >
                <option value="exam">{{ t('community.categories.exam') }}</option>
                <option value="coding">{{ t('community.categories.coding') }}</option>
                <option value="language">{{ t('community.categories.language') }}</option>
                <option value="academic">{{ t('community.categories.academic') }}</option>
                <option value="business">{{ t('community.categories.business') }}</option>
                <option value="design">{{ t('community.categories.design') }}</option>
                <option value="general">{{ t('community.categories.general') }}</option>
              </select>
            </div>

            <div class="space-y-1.5">
              <label class="block text-xs font-medium text-foreground">{{ t('community.createModal.joinPolicyLabel') }}</label>
              <select
                v-model="newCommunityForm.joinPolicy"
                class="w-full rounded-xl border border-border/60 bg-background/80 px-3 py-2 text-xs text-foreground outline-none focus:border-primary/60"
              >
                <option value="open">{{ t('community.createModal.policyOpen') }}</option>
                <option value="approval">{{ t('community.createModal.policyApproval') }}</option>
              </select>
            </div>
          </div>

          <div class="flex items-center justify-end gap-2 pt-2 border-t border-border/40">
            <button
              type="button"
              class="rounded-xl border border-border/60 px-4 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/50"
              @click="newCommunityModalOpen = false"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              class="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs transition-all hover:opacity-90 disabled:opacity-45"
              :disabled="teamsStore.busy || !newCommunityForm.name.trim()"
            >
              <Plus class="h-3.5 w-3.5" />
              <span>{{ t('community.createModal.submitButton') }}</span>
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- REQUEST TO JOIN MODAL -->
    <div
      v-if="requestModalTarget"
      class="fixed inset-0 z-[90] flex items-center justify-center bg-background/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      :aria-label="t('community.requestNotePromptTitle')"
      @click.self="requestModalTarget = null"
    >
      <div class="w-full max-w-md space-y-4 rounded-2xl border border-border/65 bg-card/95 p-5 shadow-2xl backdrop-blur-xl">
        <header class="flex items-center justify-between border-b border-border/40 pb-3">
          <div class="flex items-center gap-2">
            <Lock class="h-4 w-4 text-primary" />
            <h2 class="text-sm font-semibold tracking-tight text-foreground">{{ t('community.requestNotePromptTitle') }}</h2>
          </div>
          <button
            type="button"
            class="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            :aria-label="t('common.close')"
            @click="requestModalTarget = null"
          >
            <X class="h-4 w-4" />
          </button>
        </header>

        <form class="space-y-3.5" @submit.prevent="submitJoinRequest">
          <p class="text-xs text-muted-foreground">
            <strong>{{ requestModalTarget.name }}</strong> topluluğuna katılım isteği gönderiyorsunuz.
          </p>

          <div class="space-y-1.5">
            <label class="block text-xs font-medium text-foreground">{{ t('community.requestNotePromptTitle') }}</label>
            <textarea
              v-model="requestNote"
              rows="3"
              class="w-full rounded-xl border border-border/60 bg-background/80 px-3 py-2 text-xs text-foreground outline-none focus:border-primary/60"
              :placeholder="t('community.requestNotePlaceholder')"
            />
          </div>

          <div class="flex items-center justify-end gap-2 pt-2 border-t border-border/40">
            <button
              type="button"
              class="rounded-xl border border-border/60 px-4 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/50"
              @click="requestModalTarget = null"
            >
              {{ t('common.cancel') }}
            </button>
            <button
              type="submit"
              class="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs transition-all hover:opacity-90 disabled:opacity-45"
              :disabled="teamsStore.busy"
            >
              <span>{{ t('community.requestJoin') }}</span>
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- NEW DIRECT MESSAGE MODAL -->
    <div
      v-if="newDmModalOpen"
      class="fixed inset-0 z-[90] flex items-center justify-center bg-background/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      :aria-label="t('chat.newDmModalTitle')"
      @click.self="newDmModalOpen = false"
    >
      <div class="w-full max-w-md space-y-4 rounded-2xl border border-border/65 bg-card/95 p-5 shadow-2xl backdrop-blur-xl">
        <header class="flex items-center justify-between border-b border-border/40 pb-3">
          <h2 class="text-sm font-semibold tracking-tight text-foreground">{{ t('chat.newDmModalTitle') }}</h2>
          <button
            type="button"
            class="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            :aria-label="t('common.close')"
            @click="newDmModalOpen = false"
          >
            <X class="h-4 w-4" />
          </button>
        </header>

        <UserSearchPicker
          :placeholder="t('chat.newDmSearchPlaceholder')"
          :action-label="t('chat.startChatAction')"
          :disabled="chatStore.busy"
          @select="startDmWithUser"
        />

        <div class="space-y-2">
          <p class="text-[11px] font-medium text-muted-foreground">{{ t('chat.quickContactsTitle') }}</p>
          <div
            v-if="quickContacts.length"
            class="max-h-56 divide-y divide-border/35 overflow-y-auto rounded-xl border border-border/45 bg-background/40"
          >
            <button
              v-for="contact in quickContacts"
              :key="contact.id"
              type="button"
              class="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-muted/45"
              @click="startDmById(contact.id)"
            >
              <div class="flex min-w-0 items-center gap-2.5">
                <span
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
                  :class="avatarClasses[contact.avatar_tone]"
                >
                  {{ accountInitials(contact.display_name || contact.username || '?') }}
                </span>
                <div class="min-w-0">
                  <p class="truncate font-medium text-foreground">
                    {{ contact.display_name || (contact.username ? '@' + contact.username : 'Member') }}
                  </p>
                  <p v-if="contact.username" class="truncate font-mono text-[10px] text-muted-foreground">
                    @{{ contact.username }}
                  </p>
                </div>
              </div>
              <span class="shrink-0 rounded-lg bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-foreground/80">
                {{ t('chat.startChatAction') }}
              </span>
            </button>
          </div>
          <p v-else class="py-4 text-center text-xs text-muted-foreground">{{ t('chat.noQuickContacts') }}</p>
        </div>
      </div>
    </div>

    <!-- FORWARD MESSAGE MODAL (WhatsApp "İlet") -->
    <div
      v-if="forwardModalMessage"
      class="fixed inset-0 z-[90] flex items-center justify-center bg-background/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      :aria-label="uiCopy.forwardModalTitle"
      @click.self="forwardModalMessage = null"
    >
      <div class="w-full max-w-md space-y-3 rounded-2xl border border-border/65 bg-card/95 p-5 shadow-2xl backdrop-blur-xl">
        <header class="flex items-center justify-between border-b border-border/40 pb-3">
          <div class="flex items-center gap-2">
            <Forward class="h-4 w-4 text-primary" />
            <h2 class="text-sm font-semibold tracking-tight text-foreground">{{ uiCopy.forwardModalTitle }}</h2>
          </div>
          <button
            type="button"
            class="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            :aria-label="t('common.close')"
            @click="forwardModalMessage = null"
          >
            <X class="h-4 w-4" />
          </button>
        </header>

        <div class="rounded-xl border-l-2 border-primary bg-muted/45 px-3 py-2 text-xs text-foreground/85">
          <p class="line-clamp-2 whitespace-pre-wrap break-words">{{ forwardModalMessage.body }}</p>
        </div>

        <div class="flex h-9 items-center gap-2 rounded-xl border border-border/60 bg-background/80 px-3 focus-within:border-primary/45">
          <Search class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            v-model="forwardSearchInput"
            type="text"
            inputmode="search"
            autocomplete="off"
            spellcheck="false"
            class="min-w-0 flex-1 border-0 bg-transparent text-xs text-foreground !outline-none focus:ring-0 placeholder:text-muted-foreground/65 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
            :placeholder="t('chat.searchConversationsPlaceholder')"
            :aria-label="t('chat.searchConversationsPlaceholder')"
          />
        </div>

        <div
          v-if="filteredForwardConversations.length"
          class="max-h-60 divide-y divide-border/35 overflow-y-auto rounded-xl border border-border/45 bg-background/40"
        >
          <button
            v-for="conv in filteredForwardConversations"
            :key="conv.id"
            type="button"
            class="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-muted/50 disabled:opacity-45"
            :disabled="chatStore.sending"
            @click="forwardMessageToConversation(conv)"
          >
            <div class="flex min-w-0 items-center gap-2.5">
              <GroupAvatar
                v-if="conv.kind === 'team'"
                :name="conv.title"
                :tone="conv.avatar_tone"
                :url="conv.avatar_url"
                size="sm"
              />
              <span
                v-else
                class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
                :class="avatarClasses[conv.avatar_tone]"
              >
                {{ accountInitials(conv.title) }}
              </span>
              <div class="min-w-0">
                <p class="truncate font-medium text-foreground">{{ conv.title }}</p>
                <p class="truncate text-[10px] text-muted-foreground">
                  {{
                    conv.kind === 'team'
                      ? t('chat.groupMembersCount', { members: conv.member_count })
                      : conv.peer_username
                        ? `@${conv.peer_username}`
                        : uiCopy.directChannelLabel
                  }}
                </p>
              </div>
            </div>
            <span class="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground">
              <Send class="h-3 w-3" />
              {{ uiCopy.forwardMenuAction }}
            </span>
          </button>
        </div>
        <p v-else class="py-5 text-center text-xs text-muted-foreground">{{ t('chat.noConversations') }}</p>
      </div>
    </div>

    <!-- CREATE CUSTOM LIST MODAL (WhatsApp "+ Yeni liste") -->
    <div
      v-if="newCustomListModalOpen"
      class="fixed inset-0 z-[90] flex items-center justify-center bg-background/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      :aria-label="uiCopy.newListModalTitle"
      @click.self="newCustomListModalOpen = false"
    >
      <form
        class="w-full max-w-md space-y-4 rounded-2xl border border-border/65 bg-card/95 p-5 shadow-2xl backdrop-blur-xl"
        @submit.prevent="submitCreateCustomList"
      >
        <header class="flex items-center justify-between border-b border-border/40 pb-3">
          <div class="flex items-center gap-2">
            <ListPlus class="h-4 w-4 text-primary" />
            <h2 class="text-sm font-semibold tracking-tight text-foreground">{{ uiCopy.newListModalTitle }}</h2>
          </div>
          <button
            type="button"
            class="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            :aria-label="t('common.close')"
            @click="newCustomListModalOpen = false"
          >
            <X class="h-4 w-4" />
          </button>
        </header>

        <div class="space-y-1.5">
          <label class="block text-xs font-medium text-foreground">{{ uiCopy.listNameLabel }}</label>
          <input
            ref="newCustomListInputEl"
            v-model="newCustomListName"
            type="text"
            maxlength="40"
            required
            class="w-full rounded-xl border border-border/60 bg-background/80 px-3 py-2 text-xs text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/10"
            :placeholder="uiCopy.listNamePlaceholder"
          />
          <p class="text-[11px] text-muted-foreground">{{ uiCopy.listNameHint }}</p>
        </div>

        <div v-if="chatStore.conversations.length > 0" class="space-y-1.5">
          <div class="flex items-center justify-between text-xs">
            <span class="font-medium text-foreground">{{ uiCopy.selectChatsForListLabel }}</span>
            <span class="text-[11px] text-muted-foreground">
              {{ newCustomListSelectedIds.length }} {{ uiCopy.selectedChatsSuffix }}
            </span>
          </div>
          <div class="max-h-52 divide-y divide-border/35 overflow-y-auto rounded-xl border border-border/45 bg-background/40">
            <button
              v-for="conv in chatStore.conversations"
              :key="conv.id"
              type="button"
              class="flex w-full items-center justify-between gap-2.5 px-3 py-2 text-left text-xs transition-colors hover:bg-muted/45"
              @click="toggleNewListConversationSelection(conv.id)"
            >
              <div class="flex min-w-0 items-center gap-2.5">
                <GroupAvatar
                  v-if="conv.kind === 'team'"
                  :name="conv.title"
                  :tone="conv.avatar_tone"
                  :url="conv.avatar_url"
                  size="sm"
                />
                <span
                  v-else
                  class="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full text-[10px] font-semibold"
                  :class="conv.avatar_url ? 'bg-muted' : avatarClasses[conv.avatar_tone]"
                >
                  <img v-if="conv.avatar_url" :src="conv.avatar_url" :alt="conv.title" class="h-full w-full object-cover" />
                  <template v-else>{{ accountInitials(conv.title) }}</template>
                </span>
                <div class="min-w-0">
                  <p class="truncate font-medium text-foreground">{{ conv.title }}</p>
                  <p class="truncate text-[10px] text-muted-foreground">
                    {{
                      conv.kind === 'team'
                        ? t('chat.groupMembersCount', { members: conv.member_count })
                        : conv.peer_username
                          ? `@${conv.peer_username}`
                          : uiCopy.directChannelLabel
                    }}
                  </p>
                </div>
              </div>
              <span
                class="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-md border transition-colors"
                :class="
                  newCustomListSelectedIds.includes(conv.id)
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border/70 bg-background/60'
                "
              >
                <Check v-if="newCustomListSelectedIds.includes(conv.id)" class="h-3 w-3" />
              </span>
            </button>
          </div>
        </div>

        <footer class="flex items-center justify-end gap-2 border-t border-border/40 pt-3">
          <button
            type="button"
            class="rounded-xl border border-border/60 px-4 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/50"
            @click="newCustomListModalOpen = false"
          >
            {{ t('common.cancel') }}
          </button>
          <button
            type="submit"
            class="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs transition-all hover:opacity-90 disabled:opacity-45"
            :disabled="chatStore.busy || !newCustomListName.trim()"
          >
            <Plus class="h-3.5 w-3.5" />
            <span>{{ uiCopy.createListSubmit }}</span>
          </button>
        </footer>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import {
  Archive,
  ArrowLeft,
  ArrowUpRight,
  AtSign,
  Ban,
  Bell,
  BellOff,
  Calendar,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Copy,
  CornerUpLeft,
  Eye,
  Flame,
  FolderKanban,
  Forward,
  Heart,
  Info,
  ListPlus,
  Lock,
  LogOut,
  MessageSquare,
  MessageSquareDot,
  MessageSquarePlus,
  MessagesSquare,
  MinusCircle,
  MoreVertical,
  Pencil,
  Pin,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  Smile,
  Star,
  Target,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '@/stores/auth'
import { useFocusRoomsStore } from '@/stores/focusRooms'
import {
  CHAT_ALL_REACTIONS,
  CHAT_QUICK_REACTIONS,
  useChatStore,
  type ChatBuiltInFilter,
  type ChatContextKind,
  type ChatConversation,
  type ChatConversationFilter,
  type ChatCustomList,
  type ChatEmoji,
  type ChatMessage,
} from '@/stores/chat'
import { useProfileStore, type ProfileSearchHit } from '@/stores/profile'
import { usePresenceStore } from '@/stores/presence'
import { useSocialStore } from '@/stores/social'
import {
  useTeamsStore,
  type GroupCategory,
  type GroupJoinPolicy,
  type GroupVisibility,
} from '@/stores/teams'
import { useUIStore } from '@/stores/ui'
import { accountInitials, avatarClasses, openProfilePhotoPreview, type AvatarTone } from '@/lib/accountProfile'
import { openPublicProfile } from '@/lib/publicProfile'
import GroupAvatar from '@/components/ui/GroupAvatar.vue'
import UserSearchPicker from '@/components/ui/UserSearchPicker.vue'

defineEmits<{ 'enter-workspace': [module: string] }>()

const { t, locale } = useI18n()
const auth = useAuthStore()
const chatStore = useChatStore()
const profileStore = useProfileStore()
const presenceStore = usePresenceStore()
const socialStore = useSocialStore()
const teamsStore = useTeamsStore()
const focusRooms = useFocusRoomsStore()
const ui = useUIStore()

const defaultPrimaryFilters: ChatBuiltInFilter[] = ['all', 'unread', 'favorites', 'team']
const defaultOverflowFilters: ChatBuiltInFilter[] = ['dm', 'archived']

const filterOverflowOpen = ref(false)
const listSubmenuForConvId = ref<string | null>(null)
const newCustomListModalOpen = ref(false)
const newCustomListName = ref('')
const newCustomListSelectedIds = ref<string[]>([])
const newCustomListInputEl = ref<HTMLInputElement>()

const isDropdownConversationFilter = computed(() =>
  defaultOverflowFilters.includes(chatStore.filter as ChatBuiltInFilter) || chatStore.filter.startsWith('list:'),
)

const visiblePrimaryFilters = computed<ChatConversationFilter[]>(() => {
  if (!isDropdownConversationFilter.value) return defaultPrimaryFilters
  return [...defaultPrimaryFilters.slice(0, -1), chatStore.filter]
})

const overflowBuiltInFilters = computed<ChatBuiltInFilter[]>(() => {
  if (!isDropdownConversationFilter.value) return defaultOverflowFilters
  return [
    defaultPrimaryFilters[defaultPrimaryFilters.length - 1]!,
    ...defaultOverflowFilters.filter((flt) => flt !== chatStore.filter),
  ]
})

const overflowCustomLists = computed(() =>
  chatStore.customLists.filter((list) => chatStore.filter !== `list:${list.id}`),
)

function conversationFilterLabel(flt: ChatConversationFilter): string {
  if (flt.startsWith('list:')) {
    const id = flt.slice(5)
    return chatStore.customLists.find((list) => list.id === id)?.name || t('chat.filters.all')
  }
  return t(`chat.filters.${flt}`)
}

const conversationSearchInput = ref('')
const messageSearchInput = ref('')
const messageSearchOpen = ref(false)
const messageSearchEl = ref<HTMLInputElement>()
const datePickerEl = ref<HTMLInputElement>()
const dateFilterValue = ref('')
const composerText = ref('')
const composerInputEl = ref<HTMLTextAreaElement>()
const messageScrollEl = ref<HTMLElement>()

const replyTarget = ref<ChatMessage | null>(null)
const editingMessageId = ref<string | null>(null)
const editingBody = ref('')
const openReactionMenuFor = ref<string | null>(null)
const expandedReactionsFor = ref<string | null>(null)
const openMessageMenuFor = ref<string | null>(null)
const openConvMenuId = ref<string | null>(null)
const headerConvMenuOpen = ref(false)
const seenByMessageId = ref<string | null>(null)
const composerEmojiOpen = ref(false)
const mentionPickerOpen = ref(false)
const highlightedMessageId = ref<string | null>(null)
const starredOnly = ref(false)
const starredMessageIds = ref<string[]>([])

const newDmModalOpen = ref(false)
const forwardModalMessage = ref<ChatMessage | null>(null)
const forwardSearchInput = ref('')

// Community Tab Integration State
const activeMainTab = ref<'chats' | 'communities'>('chats')
const communitySearchInput = ref('')

const sessionModalOpen = ref(false)
const sessionTopic = ref('')
const sessionSelectedTeamId = ref('')
const sessionDurationMinutes = ref(25)

const newCommunityModalOpen = ref(false)
const newCommunityForm = reactive({
  name: '',
  description: '',
  category: 'exam' as GroupCategory,
  visibility: 'public' as GroupVisibility,
  joinPolicy: 'open' as GroupJoinPolicy,
})

const requestModalTarget = ref<{ id: string; name: string } | null>(null)
const requestNote = ref('')

let convSearchTimer: ReturnType<typeof setTimeout> | undefined
let highlightTimer: ReturnType<typeof setTimeout> | undefined

const uiCopy = computed(() =>
  locale.value === 'tr'
    ? {
        chatsTabTitle: 'Sohbetler',
        communitiesTabTitle: 'Topluluklar',
        communitiesHeroDesc: 'Ortak ilgi alanlarına sahip kişilerle tanış, canlı oturumlara katıl, birlikte öğren ve üret.',
        communitySearchPlaceholder: 'Topluluk, oda veya konu ara...',
        communityFilterAll: 'Tümü',
        communityFilterJoined: 'Katıldıklarım',
        communityFilterDiscover: 'Önerilenler',
        joinedCommunitiesTitle: (count: number) => `Katıldığım Topluluklar (${count})`,
        suggestedCommunitiesTitle: 'Önerilen Topluluklar',
        featuredCommunitiesTitle: 'Öne Çıkan Topluluklar ve Çalışma Odaları',
        featuredCommunitiesSubtitle: 'Topluluklarda devam eden veya katılabileceğin popüler çalışma alanları.',
        roomOrGroupCountLabel: 'topluluk',
        startSessionBtn: 'Oturum Başlat',
        newCommunityBtn: 'Yeni Topluluk',
        createCommunityModalTitle: 'Yeni Topluluk Oluştur',
        hostLabel: 'Ev Sahibi',
        creatorLabel: 'Kurucu',
        participantsLabel: (count: number) => `${count} Katılımcı`,
        liveFocusingLabel: (count: number) => `${count} Canlı Odak`,
        enterRoomAction: 'Odaya Gir',
        goToChatAction: 'Sohbet',
        defaultCommunityDesc: 'Odaklanma, ortak çalışma ve deneyim paylaşımı alanı.',
        noMatchingCommunities: 'Eşleşen topluluk veya oda bulunamadı.',
        noMatchingCommunitiesHint: 'Farklı bir arama terimi deneyebilir veya yeni bir topluluk kurabilirsiniz.',
        sessionModalTitle: 'Canlı Çalışma Oturumu Başlat',
        sessionTopicLabel: 'Çalışma Konusu veya Başlık',
        sessionTopicPlaceholder: 'Örn. AYT Matematik Soru Çözümü, İngilizce Speaking...',
        sessionGroupLabel: 'Topluluk / Çalışma Grubu',
        sessionGeneralDeskOption: 'Genel Odak Masası (Bireysel / Herkese Açık)',
        sessionDurationLabel: 'Hedef Süre',
        sessionStartAction: 'Oturumu Başlat',
        sessionStartedToast: 'Canlı çalışma oturumu başlatıldı!',
        noMessagesPreview: 'Henüz mesaj yok',
        directChannelLabel: 'Doğrudan mesaj',
        today: 'Bugün',
        yesterday: 'Dün',
        seenByTitle: 'Kimler Gördü',
        messageInfoTitle: 'Mesaj bilgisi',
        sentAtLabel: 'Gönderildi',
        seenSectionLabel: (count: number) => `Görenler (${count})`,
        unseenSectionLabel: (count: number) => `Henüz Görmeyenler (${count})`,
        nobodySeenYet: 'Henüz kimse görmedi',
        seenBySummary: (count: number) => `${count} kişi gördü`,
        moreReactions: 'Tüm emojileri göster',
        emojiPickerLabel: 'Emoji ekle',
        copyAction: 'Mesajı kopyala',
        copyMenuAction: 'Kopyala',
        copiedToast: 'Mesaj kopyalandı',
        conversationMenuTitle: 'Sohbet seçenekleri',
        archiveConvAction: 'Sohbeti arşivle',
        unarchiveConvAction: 'Arşivden çıkar',
        muteConvAction: 'Bildirimleri sessize al',
        unmuteConvAction: 'Bildirim sesini aç',
        pinConvAction: 'Sohbeti sabitle',
        unpinConvAction: 'Sabitlemeyi kaldır',
        markReadAction: 'Okundu olarak işaretle',
        markUnreadAction: 'Okunmadı olarak işaretle',
        favoriteConvAction: 'Favoriler\'e ekle',
        unfavoriteConvAction: 'Favoriler\'den çıkar',
        groupInfoAction: 'Grup bilgisi',
        blockPeerAction: 'Engelle',
        unblockPeerAction: 'Engeli kaldır',
        ownBlockedComposer: 'Bu kullanıcıyı engelledin. Mesajlaşmak için engeli kaldır.',
        unavailableComposer: 'Bu sohbette şu anda mesaj gönderilemiyor.',
        clearConvAction: 'Sohbeti temizle',
        deleteConvAction: 'Sohbeti sil',
        deleteGroupAction: 'Grubu sil',
        leaveGroupAction: 'Gruptan çık',
        markedReadToast: 'Okundu olarak işaretlendi',
        markedUnreadToast: 'Okunmadı olarak işaretlendi',
        archivedToast: 'Sohbet arşivlendi',
        unarchivedToast: 'Sohbet arşivden çıkarıldı',
        favoritedToast: 'Favorilere eklendi',
        unfavoritedToast: 'Favorilerden çıkarıldı',
        clearedConvToast: 'Sohbet geçmişi temizlendi',
        deletedConvToast: 'Sohbet silindi',
        deletedGroupToast: 'Grup ve grup sohbeti silindi',
        blockedPeerToast: 'Kullanıcı engellendi',
        unblockedPeerToast: 'Kullanıcının engeli kaldırıldı',
        leftGroupToast: 'Gruptan ayrıldınız',
        clearConvConfirmTitle: 'Sohbeti temizle',
        clearConvConfirmBody: 'Bu sohbetteki tüm mesaj geçmişiniz sizin için temizlenecek. Devam etmek istiyor musunuz?',
        deleteConvConfirmTitle: 'Sohbeti sil',
        deleteConvConfirmBody: 'Bu sohbet ve içindeki mesaj geçmişi sohbet listenizden kaldırılacak. Devam etmek istiyor musunuz?',
        blockPeerConfirmTitle: 'Kullanıcıyı engelle',
        blockPeerConfirmBody: 'Bu kullanıcıyı engellediğinizde birbirinize doğrudan mesaj gönderemezsiniz. Engellemek istiyor musunuz?',
        leaveGroupConfirmTitle: 'Gruptan çık',
        leaveGroupConfirmBody: 'Bu çalışma grubundan ve grup sohbetinden ayrılmak istediğinize emin misiniz?',
        deleteGroupConfirmTitle: 'Grubu sil',
        deleteGroupConfirmBody: 'Bu grup; sohbeti, üyelikleri ve paylaşılan grup verileriyle birlikte kalıcı olarak silinecek. Bu işlem geri alınamaz.',
        moreFiltersTitle: 'Diğer listeler ve filtreler',
        addToListAction: 'Listeye ekle',
        newListAction: 'Yeni liste',
        newListModalTitle: 'Yeni liste oluştur',
        listNameLabel: 'Liste adı',
        listNamePlaceholder: 'Örn. İş, Aile, Çalışma Grubu...',
        listNameHint: 'Oluşturduğunuz her liste, Sohbetler sekmesinin üst kısmında bir filtre haline gelir.',
        selectChatsForListLabel: 'Dahil edilen sohbetler',
        selectedChatsSuffix: 'sohbet seçildi',
        createListSubmit: 'Liste oluştur',
        deleteListAction: 'Listeyi sil',
        deleteListConfirmTitle: 'Listeyi sil',
        deleteListConfirmBody: (name: string) => `“${name}” listesini silmek istiyor musunuz? Sohbetleriniz silinmez.`,
        listCreatedToast: (name: string) => `“${name}” listesi oluşturuldu`,
        listDeletedToast: 'Liste silindi',
        addedToListToast: (name: string) => `“${name}” listesine eklendi`,
        removedFromListToast: (name: string) => `“${name}” listesinden çıkarıldı`,
        starredFilterLabel: 'Yıldızlı mesajlar',
        showAllMessages: 'Tümünü göster',
        messageMenuTitle: 'Mesaj seçenekleri',
        reactMenuAction: 'İfade bırak',
        forwardMenuAction: 'İlet',
        starMenuAction: 'Yıldız ekle',
        unstarMenuAction: 'Yıldızı kaldır',
        forwardModalTitle: 'Mesajı ilet',
        forwardedToast: 'Mesaj iletildi',
        starredToast: 'Mesaj yıldızlandı',
        unstarredToast: 'Yıldız kaldırıldı',
        searchInMessagesTitle: 'Mesajlarda Ara',
        searchInMessagesHint: 'Sohbet içindeki mesajları aramak için yukarıya yazın',
        noMessagesFound: 'Eşleşen mesaj bulunamadı',
        searchByDateTitle: 'Tarihe göre ara',
        selectCommunityTitle: 'Topluluk Seçin',
        selectCommunityDesc: 'Detayları, canlı çalışma masasını ve sıralamayı görüntülemek için sol listeden bir topluluk seçin.',
        loadMoreCommunities: 'Daha Fazlasını Keşfet',
        emptyDeskTitle: 'Masa şu an boş',
        emptyDeskDesc: 'İlk oturan sen ol ve grup çalışmasını başlat.',
        liveDeskTitle: 'Canlı Çalışma Masası',
        sitAtDesk: 'Masaya Otur',
        leaveDesk: 'Masadan Kalk',
        studyTopicPlaceholder: 'Şu an ne çalışıyorsun? (ör. AYT Matematik)',
        rankingTitle: 'Sıralama',
        weeklyGoalTitle: 'Haftalık Ortak Odak Hedefi',
        announcementTitle: 'Grup Duyurusu',
        aboutGroupTitle: 'Grup Hakkında',
        backToGroupsAction: 'Tüm Gruplara Dön',
      }
    : {
        chatsTabTitle: 'Chats',
        communitiesTabTitle: 'Communities',
        communitiesHeroDesc: 'Connect with peers, join live study sessions, and collaborate.',
        communitySearchPlaceholder: 'Search community, room or topic...',
        communityFilterAll: 'All',
        communityFilterJoined: 'Joined',
        communityFilterDiscover: 'Suggested',
        joinedCommunitiesTitle: (count: number) => `Joined Communities (${count})`,
        suggestedCommunitiesTitle: 'Suggested Communities',
        featuredCommunitiesTitle: 'Featured Communities & Study Rooms',
        featuredCommunitiesSubtitle: 'Popular study groups and active live focus rooms.',
        roomOrGroupCountLabel: 'communities',
        startSessionBtn: 'Start Session',
        newCommunityBtn: 'New Community',
        createCommunityModalTitle: 'Create New Community',
        hostLabel: 'Host',
        creatorLabel: 'Creator',
        participantsLabel: (count: number) => `${count} Members`,
        liveFocusingLabel: (count: number) => `${count} Live Focus`,
        enterRoomAction: 'Enter Room',
        goToChatAction: 'Chat',
        defaultCommunityDesc: 'A space for deep focus, shared study, and learning.',
        noMatchingCommunities: 'No matching community or room found.',
        noMatchingCommunitiesHint: 'Try a different search query or create a new community.',
        sessionModalTitle: 'Start Live Study Session',
        sessionTopicLabel: 'Study Topic or Session Title',
        sessionTopicPlaceholder: 'e.g. Calculus Problem Solving, English Speaking...',
        sessionGroupLabel: 'Community / Study Group',
        sessionGeneralDeskOption: 'General Focus Desk (Personal / Public)',
        sessionDurationLabel: 'Target Duration',
        sessionStartAction: 'Start Session',
        sessionStartedToast: 'Live study session started!',
        noMessagesPreview: 'No messages yet',
        directChannelLabel: 'Direct message',
        today: 'Today',
        yesterday: 'Yesterday',
        seenByTitle: 'Read by',
        messageInfoTitle: 'Message info',
        sentAtLabel: 'Sent',
        seenSectionLabel: (count: number) => `Seen by (${count})`,
        unseenSectionLabel: (count: number) => `Not seen yet (${count})`,
        nobodySeenYet: 'No one has read this yet',
        seenBySummary: (count: number) => `Seen by ${count}`,
        moreReactions: 'Show all emojis',
        emojiPickerLabel: 'Add emoji',
        copyAction: 'Copy message',
        copyMenuAction: 'Copy',
        copiedToast: 'Message copied',
        conversationMenuTitle: 'Chat options',
        archiveConvAction: 'Archive chat',
        unarchiveConvAction: 'Unarchive chat',
        muteConvAction: 'Mute notifications',
        unmuteConvAction: 'Unmute notifications',
        pinConvAction: 'Pin chat',
        unpinConvAction: 'Unpin chat',
        markReadAction: 'Mark as read',
        markUnreadAction: 'Mark as unread',
        favoriteConvAction: 'Add to Favorites',
        unfavoriteConvAction: 'Remove from Favorites',
        groupInfoAction: 'Group info',
        blockPeerAction: 'Block',
        unblockPeerAction: 'Unblock',
        ownBlockedComposer: 'You blocked this user. Unblock them to send messages.',
        unavailableComposer: 'Messages cannot currently be sent in this conversation.',
        clearConvAction: 'Clear chat',
        deleteConvAction: 'Delete chat',
        deleteGroupAction: 'Delete group',
        leaveGroupAction: 'Exit group',
        markedReadToast: 'Marked as read',
        markedUnreadToast: 'Marked as unread',
        archivedToast: 'Chat archived',
        unarchivedToast: 'Chat unarchived',
        favoritedToast: 'Added to Favorites',
        unfavoritedToast: 'Removed from Favorites',
        clearedConvToast: 'Chat history cleared',
        deletedConvToast: 'Chat deleted',
        deletedGroupToast: 'Group and group chat deleted',
        blockedPeerToast: 'User blocked',
        unblockedPeerToast: 'User unblocked',
        leftGroupToast: 'Left the group',
        clearConvConfirmTitle: 'Clear chat',
        clearConvConfirmBody: 'All messages in this chat will be cleared for you. Do you want to continue?',
        deleteConvConfirmTitle: 'Delete chat',
        deleteConvConfirmBody: 'This chat and its message history will be removed from your chat list. Do you want to continue?',
        blockPeerConfirmTitle: 'Block user',
        blockPeerConfirmBody: 'Blocked users will no longer be able to send you direct messages. Block this user?',
        leaveGroupConfirmTitle: 'Exit group',
        leaveGroupConfirmBody: 'Are you sure you want to leave this study group and its group chat?',
        deleteGroupConfirmTitle: 'Delete group',
        deleteGroupConfirmBody: 'This group, its chat, memberships, and shared group data will be permanently deleted. This action cannot be undone.',
        moreFiltersTitle: 'More lists & filters',
        addToListAction: 'Add to list',
        newListAction: 'New list',
        newListModalTitle: 'Create new list',
        listNameLabel: 'List name',
        listNamePlaceholder: 'e.g. Work, Family, Study...',
        listNameHint: 'Any list you create becomes a filter at the top of your Chats tab.',
        selectChatsForListLabel: 'Included chats',
        selectedChatsSuffix: 'selected',
        createListSubmit: 'Create list',
        deleteListAction: 'Delete list',
        deleteListConfirmTitle: 'Delete list',
        deleteListConfirmBody: (name: string) => `Delete the “${name}” list? Your chats will not be deleted.`,
        listCreatedToast: (name: string) => `Created list “${name}”`,
        listDeletedToast: 'List deleted',
        addedToListToast: (name: string) => `Added to “${name}”`,
        removedFromListToast: (name: string) => `Removed from “${name}”`,
        starredFilterLabel: 'Starred messages',
        showAllMessages: 'Show all',
        messageMenuTitle: 'Message options',
        reactMenuAction: 'React',
        forwardMenuAction: 'Forward',
        starMenuAction: 'Star message',
        unstarMenuAction: 'Unstar message',
        forwardModalTitle: 'Forward message',
        forwardedToast: 'Message forwarded',
        starredToast: 'Message starred',
        unstarredToast: 'Star removed',
        searchInMessagesTitle: 'Search in Messages',
        searchInMessagesHint: 'Type above to search messages in this chat',
        noMessagesFound: 'No matching messages found',
        searchByDateTitle: 'Search by date',
        selectCommunityTitle: 'Select a Community',
        selectCommunityDesc: 'Select a community from the left list to view details, live focus desk, and leaderboard.',
        loadMoreCommunities: 'Explore More',
        emptyDeskTitle: 'Desk is empty right now',
        emptyDeskDesc: 'Be the first to sit and kick off the study session.',
        liveDeskTitle: 'Live Study Desk',
        sitAtDesk: 'Sit at Desk',
        leaveDesk: 'Leave Desk',
        studyTopicPlaceholder: 'What are you studying right now?',
        rankingTitle: 'Leaderboard',
        weeklyGoalTitle: 'Weekly Common Focus Goal',
        announcementTitle: 'Group Announcement',
        aboutGroupTitle: 'About Group',
        backToGroupsAction: 'Back to Groups',
      },
)

const starterPrompts = computed(() =>
  locale.value === 'tr'
    ? [
        '👋 Merhaba arkadaşlar, iyi çalışmalar!',
        '🎯 Bugünkü odak hedefimi paylaşıyorum',
        '📚 Çalışma notu / kaynak paylaşalım',
      ]
    : [
        '👋 Hello everyone, happy focusing!',
        '🎯 Sharing today’s focus goal',
        '📚 Let’s share study notes & resources',
      ],
)

const selectedConv = computed(() => chatStore.selectedConversation)
const composerUnavailable = computed(() => selectedConv.value?.kind === 'dm'
  && (selectedConv.value.is_peer_blocked || selectedConv.value.can_send_message === false))

const starredSet = computed(() => new Set(starredMessageIds.value))
const starredMessagesCount = computed(
  () => chatStore.messages.filter((m) => !m.system_event && starredSet.value.has(m.id)).length,
)

const displayedMessages = computed(() => {
  if (chatStore.pinnedOnly) return chatStore.pinnedMessages
  if (starredOnly.value) return chatStore.messages.filter((m) => !m.system_event && starredSet.value.has(m.id))
  return chatStore.messages
})

const filteredForwardConversations = computed(() => {
  const q = forwardSearchInput.value.trim().toLowerCase()
  if (!q) return chatStore.conversations
  return chatStore.conversations.filter(
    (c) =>
      c.title.toLowerCase().includes(q) ||
      (c.peer_username && c.peer_username.toLowerCase().includes(q)),
  )
})

const latestPinnedPreview = computed(() => {
  const pinned = chatStore.pinnedMessages
  return pinned.length ? pinned[pinned.length - 1]!.body : ''
})

const groupMemberSummary = computed(() => {
  const conv = selectedConv.value
  const detail = teamsStore.selectedGroupDetail
  if (!conv || conv.kind !== 'team' || !detail || detail.id !== conv.team_id) return ''
  const names = detail.members
    .slice(0, 3)
    .map((m) => m.display_name || (m.username ? '@' + m.username : ''))
    .filter(Boolean)
  if (!names.length) return ''
  const extra = detail.members.length - names.length
  return extra > 0 ? `${names.join(', ')} +${extra}` : names.join(', ')
})

const groupMentionCandidates = computed(() => {
  const conv = selectedConv.value
  const detail = teamsStore.selectedGroupDetail
  if (!conv || conv.kind !== 'team' || !detail || detail.id !== conv.team_id) return []
  return detail.members
    .filter((m) => Boolean(m.username) && m.user_id !== auth.user?.id)
    .slice(0, 6)
})

const quickContacts = computed(() => {
  const seen = new Set<string>()
  const list: Array<{ id: string; username: string | null; display_name: string; avatar_tone: AvatarTone }> = []
  for (const conn of socialStore.connections) {
    if (conn.id !== auth.user?.id && !seen.has(conn.id)) {
      seen.add(conn.id)
      list.push(conn)
    }
  }
  for (const team of teamsStore.teams) {
    for (const member of team.members) {
      if (member.user_id !== auth.user?.id && !seen.has(member.user_id)) {
        seen.add(member.user_id)
        list.push({
          id: member.user_id,
          username: member.username,
          display_name: member.display_name,
          avatar_tone: member.avatar_tone,
        })
      }
    }
  }
  return list
})

const communityLiveCount = computed(() =>
  (teamsStore.discoverGroups || []).reduce((acc, g) => acc + (g.live_focus_count || 0), 0),
)

const joinedCommunityTeams = computed(() => {
  const q = communitySearchInput.value.trim().toLowerCase()
  const teams = teamsStore.teams || []
  if (!q) return teams
  return teams.filter(
    (t) => t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q),
  )
})

const discoverCommunityGroups = computed(() => {
  const q = communitySearchInput.value.trim().toLowerCase()
  const unjoined = (teamsStore.discoverGroups || []).filter((g) => !g.is_member)
  if (!q) return unjoined
  return unjoined.filter(
    (g) =>
      g.name.toLowerCase().includes(q) ||
      g.description.toLowerCase().includes(q) ||
      g.category?.toLowerCase().includes(q),
  )
})

const visibleDiscoverLimit = ref(6)
const hasMoreDiscoverCommunities = computed(() => discoverCommunityGroups.value.length > visibleDiscoverLimit.value)
const displayedDiscoverCommunityGroups = computed(() =>
  discoverCommunityGroups.value.slice(0, visibleDiscoverLimit.value),
)

function loadMoreDiscoverCommunities() {
  visibleDiscoverLimit.value += 6
}

const selectedCommunityId = ref<string | null>(null)
const communityDetailTab = ref<'leaderboard' | 'workspace' | 'activity' | 'members'>('leaderboard')
const communityDeskTopic = ref('')

async function selectCommunity(id: string) {
  selectedCommunityId.value = id
  communityDetailTab.value = 'leaderboard'
  await teamsStore.loadGroupDetail(id)
}

const selectedCommunityDetail = computed(() => {
  if (!selectedCommunityId.value) return null
  return teamsStore.selectedGroupDetail?.id === selectedCommunityId.value
    ? teamsStore.selectedGroupDetail
    : null
})

const amIFocusing = computed(() => {
  if (!auth.user?.id || !selectedCommunityDetail.value) return false
  return (selectedCommunityDetail.value.members || []).some(
    (m) => m.user_id === auth.user?.id && m.is_focusing,
  )
})

const liveMembers = computed(() => {
  const detail = selectedCommunityDetail.value
  if (!detail) return []
  return (detail.members || []).filter((m) => m.is_focusing)
})

const weeklyGoalPercent = computed(() => {
  const detail = selectedCommunityDetail.value
  if (!detail || !detail.weekly_focus_goal_minutes) return 0
  const targetSec = detail.weekly_focus_goal_minutes * 60
  if (targetSec <= 0) return 0
  return Math.min(100, Math.round(((detail.weekly_team_focus_seconds || 0) / targetSec) * 100))
})

async function toggleDeskPresence() {
  if (!selectedCommunityDetail.value) return
  if (amIFocusing.value) {
    await teamsStore.setLiveFocusStatus?.(false)
  } else {
    await teamsStore.setLiveFocusStatus?.(true, communityDeskTopic.value.trim(), 25)
    communityDeskTopic.value = ''
  }
  await teamsStore.loadGroupDetail(selectedCommunityDetail.value.id)
}

async function changeLeaderboardPeriod(period: 'day' | 'week' | 'all') {
  if (!selectedCommunityId.value) return
  await teamsStore.loadGroupDetail(selectedCommunityId.value, period)
}

async function copyGroupCode(code: string | null) {
  if (!code || typeof navigator === 'undefined' || !navigator.clipboard) return
  try {
    await navigator.clipboard.writeText(code)
    ui.addToast(t('community.codeCopied'), 'success')
  } catch {
    /* ignore clipboard permissions */
  }
}

function formatHoursRaw(seconds: number): string {
  return (Math.max(0, seconds) / 3600).toFixed(1)
}

function formatHours(seconds: number): string {
  return t('community.focusHoursBadge', { hours: formatHoursRaw(seconds) })
}

async function launchGroupFocusRoom(teamId: string) {
  if (!teamsStore.openGroupFocusRoom) return
  const res = await teamsStore.openGroupFocusRoom(teamId)
  if (res.success && res.room && typeof res.room.id === 'string') {
    focusRooms.dialogOpen = true
    await focusRooms.openRoom(res.room.id)
  } else {
    showErrorToast(res.code)
  }
}

interface BodySegment {
  text: string
  mention: boolean
}

function parseBodySegments(body: string): BodySegment[] {
  const regex = /(@[a-z0-9](?:[a-z0-9._]{0,22}[a-z0-9])?)/gi
  const segments: BodySegment[] = []
  let lastIdx = 0
  for (const match of body.matchAll(regex)) {
    const idx = match.index ?? 0
    const prevChar = idx > 0 ? body[idx - 1] : ''
    if (prevChar && /[a-z0-9._]/i.test(prevChar)) continue
    if (idx > lastIdx) segments.push({ text: body.slice(lastIdx, idx), mention: false })
    segments.push({ text: match[1]!, mention: true })
    lastIdx = idx + match[1]!.length
  }
  if (lastIdx < body.length) segments.push({ text: body.slice(lastIdx), mention: false })
  return segments.length ? segments : [{ text: body, mention: false }]
}

function isOwnMessage(msg: ChatMessage): boolean {
  return Boolean(auth.user?.id && msg.sender_id === auth.user.id)
}

function shouldShowDateDivider(msg: ChatMessage, idx: number): boolean {
  if (!msg.created_at || Number.isNaN(new Date(msg.created_at).getTime())) return false
  if (idx === 0) return true
  const prev = displayedMessages.value[idx - 1]
  if (!prev || !prev.created_at) return true
  return new Date(prev.created_at).toDateString() !== new Date(msg.created_at).toDateString()
}

function formatDateDivider(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  if (date.toDateString() === now.toDateString()) return uiCopy.value.today
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return uiCopy.value.yesterday
  return date.toLocaleDateString(locale.value === 'tr' ? 'tr-TR' : 'en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function isContinuationMessage(msg: ChatMessage, idx: number): boolean {
  if (idx <= 0) return false
  const prev = displayedMessages.value[idx - 1]
  if (!prev || prev.system_event || msg.system_event || prev.sender_id !== msg.sender_id) return false
  if (msg.is_pinned || msg.reply_to_id || msg.context_kind !== 'none') return false
  const diffMs = new Date(msg.created_at).getTime() - new Date(prev.created_at).getTime()
  return Number.isFinite(diffMs) && diffMs >= 0 && diffMs < 5 * 60 * 1000
}

function formatCompactClock(value: string): string {
  if (!value || Number.isNaN(new Date(value).getTime())) return ''
  return new Date(value).toLocaleTimeString(locale.value === 'tr' ? 'tr-TR' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatShortTime(value: string): string {
  if (!value || Number.isNaN(new Date(value).getTime())) return ''
  const date = new Date(value)
  const sameDay = date.toDateString() === new Date().toDateString()
  return date.toLocaleString(locale.value === 'tr' ? 'tr-TR' : 'en-US', sameDay
    ? { timeStyle: 'short' }
    : { dateStyle: 'short' })
}

function contextLabel(kind: ChatContextKind): string {
  if (kind === 'task') return t('chat.contextBadgeTask')
  if (kind === 'focus_session') return t('chat.contextBadgeFocus')
  return t('chat.contextBadgeResource')
}

function showErrorToast(code?: string) {
  if (!code) return
  if (code === 'USER_BLOCKED') {
    ui.addToast(uiCopy.value.unavailableComposer, 'error')
    return
  }
  ui.addToast(t(`chat.errors.${code}`, t('sharing.errors.SAVE_FAILED')), 'error')
}

async function scrollToBottom() {
  await nextTick()
  if (messageScrollEl.value) {
    messageScrollEl.value.scrollTop = messageScrollEl.value.scrollHeight
  }
}

async function handleSelectConversation(conv: ChatConversation) {
  closeAllChatPopovers()
  replyTarget.value = null
  editingMessageId.value = null
  starredOnly.value = false
  messageSearchInput.value = ''
  messageSearchOpen.value = false
  const activeQuery = conversationSearchInput.value.trim().toLowerCase()
  await chatStore.selectConversation(conv.id)
  if (conv.kind === 'team' && conv.team_id) {
    void teamsStore.loadGroupDetail(conv.team_id)
  }
  await nextTick()
  if (activeQuery) {
    const matchedMsg =
      chatStore.messages.slice().reverse().find(
        (m) =>
          m.body.toLowerCase().includes(activeQuery) ||
          (m.context_title && m.context_title.toLowerCase().includes(activeQuery)),
      ) ||
      chatStore.messages.find(
        (m) =>
          m.body.toLowerCase().includes(activeQuery) ||
          (m.context_title && m.context_title.toLowerCase().includes(activeQuery)),
      )
    if (matchedMsg) {
      setTimeout(() => {
        scrollToMessage(matchedMsg.id)
      }, 100)
      return
    }
  }
  await scrollToBottom()
}

function debouncedLoadConversations() {
  if (convSearchTimer) clearTimeout(convSearchTimer)
  convSearchTimer = setTimeout(() => {
    void chatStore.loadConversations(conversationSearchInput.value, chatStore.filter)
  }, 220)
}

function clearConversationSearch() {
  conversationSearchInput.value = ''
  void chatStore.loadConversations('', chatStore.filter)
}

async function openMessageSearch() {
  messageSearchOpen.value = true
  await nextTick()
  messageSearchEl.value?.focus()
}

function closeMessageSearch() {
  messageSearchOpen.value = false
  messageSearchInput.value = ''
  dateFilterValue.value = ''
  highlightedMessageId.value = null
}

function openDatePicker() {
  datePickerEl.value?.showPicker?.()
}

function onDateFilterChange(e: Event) {
  const val = (e.target as HTMLInputElement).value
  dateFilterValue.value = val
  if (val) {
    const target = chatStore.messages.find((m) => !m.system_event && m.created_at.startsWith(val))
    if (target) {
      scrollToMessage(target.id)
    }
  }
}

function highlightParts(text: string, query: string): Array<{ text: string; isMatch: boolean }> {
  const q = query.trim()
  if (!q || !text) return [{ text, isMatch: false }]
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp(`(${escaped})`, 'gi')
  const parts = text.split(regex)
  return parts.map((part) => ({
    text: part,
    isMatch: part.toLowerCase() === q.toLowerCase(),
  }))
}

function formatSearchResultDate(dateStr: string): string {
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const isToday = date.toDateString() === now.toDateString()
  if (isToday) {
    return date.toLocaleTimeString(locale.value === 'tr' ? 'tr-TR' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
    })
  }
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) {
    return uiCopy.value.yesterday
  }
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24))
  if (diffDays < 7) {
    return date.toLocaleDateString(locale.value === 'tr' ? 'tr-TR' : 'en-US', { weekday: 'long' })
  }
  return date.toLocaleDateString(locale.value === 'tr' ? 'tr-TR' : 'en-US', {
    day: 'numeric',
    month: 'short',
  })
}

const matchedMessageResults = computed(() => {
  const q = messageSearchInput.value.trim().toLowerCase()
  const d = dateFilterValue.value
  if (!q && !d) return []
  return chatStore.messages
    .filter((m) => {
      if (m.system_event) return false
      const matchText =
        !q ||
        m.body.toLowerCase().includes(q) ||
        Boolean(m.context_title && m.context_title.toLowerCase().includes(q))
      const matchDate = !d || m.created_at.startsWith(d)
      return matchText && matchDate
    })
    .slice()
    .reverse()
})

function jumpToMessage(messageId: string) {
  scrollToMessage(messageId)
}

async function refreshConversations() {
  await chatStore.loadConversations(conversationSearchInput.value, chatStore.filter)
  if (chatStore.selectedConversationId) {
    await chatStore.loadMessages(chatStore.selectedConversationId, '')
  }
}

function changeFilter(flt: ChatConversationFilter) {
  void chatStore.loadConversations(conversationSearchInput.value, flt)
}

function starredStorageKey(): string {
  return `chat-starred:${auth.user?.id || 'anon'}`
}

function loadStarredMessages() {
  if (typeof window === 'undefined') return
  try {
    const raw = window.localStorage?.getItem(starredStorageKey())
    const parsed = raw ? JSON.parse(raw) : []
    starredMessageIds.value = Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string')
      : []
  } catch {
    starredMessageIds.value = []
  }
}

function saveStarredMessages() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage?.setItem(starredStorageKey(), JSON.stringify(starredMessageIds.value))
  } catch {
    /* Ignore storage quota restrictions */
  }
}

function isMessageStarred(messageId: string): boolean {
  return starredSet.value.has(messageId)
}

function toggleStarMessage(messageId: string) {
  if (starredSet.value.has(messageId)) {
    starredMessageIds.value = starredMessageIds.value.filter((id) => id !== messageId)
    ui.addToast(uiCopy.value.unstarredToast, 'info')
  } else {
    starredMessageIds.value = [...starredMessageIds.value, messageId]
    ui.addToast(uiCopy.value.starredToast, 'success')
  }
  saveStarredMessages()
}

function togglePinnedFilter() {
  chatStore.pinnedOnly = !chatStore.pinnedOnly
  if (chatStore.pinnedOnly) starredOnly.value = false
}

function toggleStarredFilter() {
  starredOnly.value = !starredOnly.value
  if (starredOnly.value) chatStore.pinnedOnly = false
}

function clearActiveMessageFilter() {
  chatStore.pinnedOnly = false
  starredOnly.value = false
}

function closeAllChatPopovers() {
  openReactionMenuFor.value = null
  expandedReactionsFor.value = null
  openMessageMenuFor.value = null
  openConvMenuId.value = null
  headerConvMenuOpen.value = false
  filterOverflowOpen.value = false
  listSubmenuForConvId.value = null
  seenByMessageId.value = null
  composerEmojiOpen.value = false
  mentionPickerOpen.value = false
}

function onDocumentPointerDown(event: PointerEvent) {
  const target = event.target as Element | null
  if (target?.closest?.('[data-chat-popover]')) return
  closeAllChatPopovers()
}

function onDocumentKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (forwardModalMessage.value) {
    forwardModalMessage.value = null
    return
  }
  if (newDmModalOpen.value) {
    newDmModalOpen.value = false
    return
  }
  if (newCustomListModalOpen.value) {
    newCustomListModalOpen.value = false
    return
  }
  const hadOpenOverlay =
    openReactionMenuFor.value !== null ||
    expandedReactionsFor.value !== null ||
    openMessageMenuFor.value !== null ||
    openConvMenuId.value !== null ||
    headerConvMenuOpen.value ||
    filterOverflowOpen.value ||
    seenByMessageId.value !== null ||
    composerEmojiOpen.value ||
    mentionPickerOpen.value ||
    messageSearchOpen.value
  if (hadOpenOverlay) {
    closeAllChatPopovers()
    if (messageSearchOpen.value) closeMessageSearch()
    return
  }
  if (editingMessageId.value) {
    editingMessageId.value = null
    editingBody.value = ''
    return
  }
  if (replyTarget.value) {
    replyTarget.value = null
  }
}

function toggleConvMenu(convId: string) {
  const closing = openConvMenuId.value === convId
  closeAllChatPopovers()
  if (!closing) {
    openConvMenuId.value = convId
  }
}

function toggleHeaderConvMenu() {
  const closing = headerConvMenuOpen.value
  closeAllChatPopovers()
  if (!closing) {
    headerConvMenuOpen.value = true
  }
}

function toggleFilterOverflowMenu() {
  const closing = filterOverflowOpen.value
  closeAllChatPopovers()
  if (!closing) {
    filterOverflowOpen.value = true
  }
}

function selectOverflowFilter(flt: ChatConversationFilter) {
  filterOverflowOpen.value = false
  changeFilter(flt)
}

async function openNewCustomListModal(preselectedConvId?: string) {
  closeAllChatPopovers()
  newCustomListName.value = ''
  newCustomListSelectedIds.value = preselectedConvId ? [preselectedConvId] : []
  newCustomListModalOpen.value = true
  await nextTick()
  newCustomListInputEl.value?.focus()
}

function toggleNewListConversationSelection(convId: string) {
  if (newCustomListSelectedIds.value.includes(convId)) {
    newCustomListSelectedIds.value = newCustomListSelectedIds.value.filter((id) => id !== convId)
  } else {
    newCustomListSelectedIds.value = [...newCustomListSelectedIds.value, convId]
  }
}

async function submitCreateCustomList() {
  const name = newCustomListName.value.trim()
  if (!name || chatStore.busy) return
  const res = await chatStore.createCustomList(name, newCustomListSelectedIds.value)
  if (res.success && res.list) {
    newCustomListModalOpen.value = false
    ui.addToast(uiCopy.value.listCreatedToast(res.list.name), 'success')
    changeFilter(`list:${res.list.id}`)
  } else {
    showErrorToast(res.code)
  }
}

async function handleDeleteCustomList(list: ChatCustomList) {
  filterOverflowOpen.value = false
  const ok = await ui.showConfirm(
    uiCopy.value.deleteListConfirmTitle,
    uiCopy.value.deleteListConfirmBody(list.name),
    uiCopy.value.deleteListAction,
    t('common.cancel'),
  )
  if (!ok) return
  const res = await chatStore.deleteCustomList(list.id)
  if (res.success) {
    ui.addToast(uiCopy.value.listDeletedToast, 'info')
  } else {
    showErrorToast(res.code)
  }
}

async function handleToggleConvInCustomList(list: ChatCustomList, conv: ChatConversation) {
  const res = await chatStore.toggleConversationInList(list.id, conv.id)
  if (res.success) {
    ui.addToast(
      res.added ? uiCopy.value.addedToListToast(list.name) : uiCopy.value.removedFromListToast(list.name),
      'info',
    )
  } else {
    showErrorToast(res.code)
  }
}

type ConversationMenuAction =
  | 'archive'
  | 'mute'
  | 'pin'
  | 'read'
  | 'unread'
  | 'favorite'
  | 'group-info'
  | 'block'
  | 'clear'
  | 'delete'
  | 'delete-group'
  | 'leave-group'

function isConversationGroupOwner(conv: ChatConversation): boolean {
  if (conv.kind !== 'team' || !conv.team_id) return false
  return teamsStore.teams.some((team) => team.id === conv.team_id && team.my_role === 'owner')
}

async function runConvAction(action: ConversationMenuAction, conv: ChatConversation) {
  openConvMenuId.value = null
  headerConvMenuOpen.value = false
  if (action === 'archive') {
    const nextArchived = !conv.archived
    const res = await chatStore.updateConversationState(conv.id, { archived: nextArchived })
    if (res.success) {
      ui.addToast(nextArchived ? uiCopy.value.archivedToast : uiCopy.value.unarchivedToast, 'info')
    } else {
      showErrorToast(res.code)
    }
  } else if (action === 'pin') {
    await toggleSpecificConversationPin(conv)
  } else if (action === 'mute') {
    const res = await chatStore.updateConversationState(conv.id, { muted: !conv.muted })
    if (!res.success) showErrorToast(res.code)
  } else if (action === 'read') {
    await chatStore.markRead(conv.id)
    ui.addToast(uiCopy.value.markedReadToast, 'success')
  } else if (action === 'unread') {
    const res = await chatStore.updateConversationState(conv.id, { markedUnread: true })
    if (res.success) {
      if (chatStore.selectedConversationId === conv.id) {
        chatStore.selectedConversationId = null
      }
      ui.addToast(uiCopy.value.markedUnreadToast, 'info')
    } else {
      showErrorToast(res.code)
    }
  } else if (action === 'favorite') {
    const nextFav = !conv.favorited
    const res = await chatStore.updateConversationState(conv.id, { favorited: nextFav })
    if (res.success) {
      ui.addToast(nextFav ? uiCopy.value.favoritedToast : uiCopy.value.unfavoritedToast, 'success')
    } else {
      showErrorToast(res.code)
    }
  } else if (action === 'group-info') {
    if (conv.team_id) {
      activeMainTab.value = 'communities'
      await selectCommunity(conv.team_id)
    }
  } else if (action === 'block') {
    if (conv.kind !== 'dm' || !conv.peer_user_id) return
    if (conv.is_peer_blocked) {
      const res = await profileStore.unblockUser(conv.peer_user_id)
      if (res.success) {
        await chatStore.loadConversations(conversationSearchInput.value, chatStore.filter)
        ui.addToast(uiCopy.value.unblockedPeerToast, 'info')
      } else {
        showErrorToast(res.code)
      }
    } else {
      const ok = await ui.showConfirm(
        uiCopy.value.blockPeerConfirmTitle,
        uiCopy.value.blockPeerConfirmBody,
        uiCopy.value.blockPeerAction,
        t('common.cancel'),
      )
      if (!ok) return
      const res = await profileStore.blockUser(conv.peer_user_id)
      if (res.success) {
        await chatStore.loadConversations(conversationSearchInput.value, chatStore.filter)
        ui.addToast(uiCopy.value.blockedPeerToast, 'info')
      } else {
        showErrorToast(res.code)
      }
    }
  } else if (action === 'clear') {
    const ok = await ui.showConfirm(
      uiCopy.value.clearConvConfirmTitle,
      uiCopy.value.clearConvConfirmBody,
      uiCopy.value.clearConvAction,
      t('common.cancel'),
    )
    if (!ok) return
    const res = await chatStore.clearConversation(conv.id)
    if (res.success) {
      ui.addToast(uiCopy.value.clearedConvToast, 'info')
    } else {
      showErrorToast(res.code)
    }
  } else if (action === 'delete') {
    const ok = await ui.showConfirm(
      uiCopy.value.deleteConvConfirmTitle,
      uiCopy.value.deleteConvConfirmBody,
      uiCopy.value.deleteConvAction,
      t('common.cancel'),
    )
    if (!ok) return
    const res = await chatStore.deleteConversation(conv.id)
    if (res.success) {
      ui.addToast(uiCopy.value.deletedConvToast, 'info')
    } else {
      showErrorToast(res.code)
    }
  } else if (action === 'delete-group') {
    if (conv.kind !== 'team' || !conv.team_id || !isConversationGroupOwner(conv)) return
    const ok = await ui.showConfirm(
      uiCopy.value.deleteGroupConfirmTitle,
      uiCopy.value.deleteGroupConfirmBody,
      uiCopy.value.deleteGroupAction,
      t('common.cancel'),
    )
    if (!ok) return
    const deleteRes = await teamsStore.deleteGroup(conv.team_id)
    if (deleteRes.success) {
      if (chatStore.selectedConversationId === conv.id) {
        chatStore.selectedConversationId = null
        chatStore.messages = []
      }
      await chatStore.loadConversations(conversationSearchInput.value, chatStore.filter)
      ui.addToast(uiCopy.value.deletedGroupToast, 'info')
    } else {
      showErrorToast(deleteRes.code)
    }
  } else if (action === 'leave-group') {
    if (conv.kind !== 'team' || !conv.team_id) return
    const ok = await ui.showConfirm(
      uiCopy.value.leaveGroupConfirmTitle,
      uiCopy.value.leaveGroupConfirmBody,
      uiCopy.value.leaveGroupAction,
      t('common.cancel'),
    )
    if (!ok) return
    const leaveRes = await teamsStore.leaveGroup(conv.team_id)
    if (leaveRes.success) {
      await chatStore.deleteConversation(conv.id)
      await chatStore.loadConversations(conversationSearchInput.value, chatStore.filter)
      ui.addToast(uiCopy.value.leftGroupToast, 'info')
    } else {
      showErrorToast(leaveRes.code)
    }
  }
}

function toggleMessageMenu(messageId: string) {
  const closing = openMessageMenuFor.value === messageId
  closeAllChatPopovers()
  if (!closing) {
    openMessageMenuFor.value = messageId
  }
}

function openForwardModal(msg: ChatMessage) {
  forwardSearchInput.value = ''
  forwardModalMessage.value = msg
}

async function forwardMessageToConversation(target: ChatConversation) {
  const msg = forwardModalMessage.value
  if (!msg || chatStore.sending) return
  const res = await chatStore.sendMessage({
    conversationId: target.id,
    body: msg.body,
  })
  if (res.success) {
    forwardModalMessage.value = null
    await handleSelectConversation(target)
    ui.addToast(uiCopy.value.forwardedToast, 'success')
  } else {
    showErrorToast(res.code)
  }
}

function runMessageMenuAction(
  action: 'info' | 'reply' | 'copy' | 'react' | 'forward' | 'pin' | 'star' | 'edit' | 'delete',
  msg: ChatMessage,
) {
  openMessageMenuFor.value = null
  if (action === 'info') {
    seenByMessageId.value = msg.id
  } else if (action === 'reply') {
    setReplyTarget(msg)
  } else if (action === 'copy') {
    void copyMessageText(msg)
  } else if (action === 'react') {
    openReactionMenuFor.value = msg.id
  } else if (action === 'forward') {
    openForwardModal(msg)
  } else if (action === 'pin') {
    void chatStore.togglePinMessage(msg.id)
  } else if (action === 'star') {
    toggleStarMessage(msg.id)
  } else if (action === 'edit') {
    startEditMessage(msg)
  } else if (action === 'delete') {
    void confirmDeleteMessage(msg.id)
  }
}

function toggleReactionMenu(messageId: string) {
  const closing = openReactionMenuFor.value === messageId
  closeAllChatPopovers()
  if (!closing) {
    openReactionMenuFor.value = messageId
  }
}

function toggleSeenByPopover(messageId: string) {
  const closing = seenByMessageId.value === messageId
  closeAllChatPopovers()
  if (!closing) {
    seenByMessageId.value = messageId
  }
}

function toggleComposerEmoji() {
  if (composerUnavailable.value) return
  const opening = !composerEmojiOpen.value
  closeAllChatPopovers()
  composerEmojiOpen.value = opening
}

function toggleMentionPicker() {
  const opening = !mentionPickerOpen.value
  closeAllChatPopovers()
  mentionPickerOpen.value = opening
}

function unseenMembersFor(msg: ChatMessage) {
  const conv = selectedConv.value
  const detail = teamsStore.selectedGroupDetail
  if (!conv || conv.kind !== 'team' || !detail || detail.id !== conv.team_id) return []
  const seenIds = new Set(msg.seen_by.map((s) => s.user_id))
  return detail.members.filter((m) => m.user_id !== msg.sender_id && !seenIds.has(m.user_id))
}

async function copyMessageText(msg: ChatMessage) {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return
  try {
    await navigator.clipboard.writeText(msg.body)
    ui.addToast(uiCopy.value.copiedToast, 'success')
  } catch {
    /* Ignore clipboard permission denial */
  }
}

function handleBubbleDblClick(event: MouseEvent, msg: ChatMessage) {
  if (editingMessageId.value === msg.id) return
  const target = event.target as HTMLElement | null
  if (target?.closest('button, a, input, textarea')) return
  setReplyTarget(msg)
}

function scrollToMessage(messageId: string) {
  const el = messageScrollEl.value?.querySelector(`[data-message-id="${messageId}"]`)
  if (el && typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  highlightedMessageId.value = messageId
  if (highlightTimer) clearTimeout(highlightTimer)
  highlightTimer = setTimeout(() => {
    if (highlightedMessageId.value === messageId) highlightedMessageId.value = null
  }, 1600)
}

function setReplyTarget(msg: ChatMessage) {
  if (composerUnavailable.value) return
  replyTarget.value = msg
  composerInputEl.value?.focus()
}

function startEditMessage(msg: ChatMessage) {
  editingMessageId.value = msg.id
  editingBody.value = msg.body
}

async function submitEditMessage(messageId: string) {
  if (!editingBody.value.trim()) return
  const res = await chatStore.editMessage(messageId, editingBody.value.trim())
  if (res.success) {
    editingMessageId.value = null
    editingBody.value = ''
  } else {
    showErrorToast(res.code)
  }
}

function canDeleteMessage(msg: ChatMessage): boolean {
  if (msg.sender_id === auth.user?.id) return true
  const conv = selectedConv.value
  if (conv?.kind === 'team' && teamsStore.selectedGroupDetail?.id === conv.team_id) {
    const role = teamsStore.selectedGroupDetail.my_role
    return role === 'owner' || role === 'admin'
  }
  return false
}

async function confirmDeleteMessage(messageId: string) {
  const ok = await ui.showConfirm(
    t('chat.deleteAction'),
    t('chat.deleteMessageConfirm'),
    t('chat.deleteAction'),
    t('common.cancel'),
  )
  if (!ok) return
  const res = await chatStore.deleteMessage(messageId)
  if (!res.success) showErrorToast(res.code)
}

async function pickReaction(messageId: string, emoji: ChatEmoji) {
  openReactionMenuFor.value = null
  expandedReactionsFor.value = null
  const res = await chatStore.toggleReaction(messageId, emoji)
  if (!res.success) showErrorToast(res.code)
}

function insertComposerEmoji(emoji: ChatEmoji) {
  if (composerUnavailable.value) return
  const el = composerInputEl.value
  if (el && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
    const start = el.selectionStart
    const end = el.selectionEnd
    composerText.value = composerText.value.slice(0, start) + emoji + composerText.value.slice(end)
    void nextTick(() => {
      el.focus()
      const pos = start + emoji.length
      el.setSelectionRange(pos, pos)
    })
  } else {
    composerText.value += emoji
    composerInputEl.value?.focus()
  }
}

function insertMention(username: string) {
  const prefix = composerText.value && !composerText.value.endsWith(' ') ? ' ' : ''
  composerText.value += `${prefix}@${username} `
  mentionPickerOpen.value = false
  composerInputEl.value?.focus()
}

async function sendQuickStarter(text: string) {
  const conv = selectedConv.value
  if (!conv || composerUnavailable.value || chatStore.sending) return
  const res = await chatStore.sendMessage({
    conversationId: conv.id,
    body: text,
  })
  if (res.success) {
    await scrollToBottom()
  } else {
    showErrorToast(res.code)
  }
}

async function handleSendMessage() {
  const conv = selectedConv.value
  const text = composerText.value.trim()
  if (!conv || !text || composerUnavailable.value || chatStore.sending) return
  closeAllChatPopovers()
  const prevText = composerText.value
  const prevReply = replyTarget.value
  composerText.value = ''
  replyTarget.value = null
  const res = await chatStore.sendMessage({
    conversationId: conv.id,
    body: text,
    replyToId: prevReply?.id || null,
  })
  if (res.success) {
    await scrollToBottom()
  } else {
    composerText.value = prevText
    replyTarget.value = prevReply
    showErrorToast(res.code)
  }
}

async function toggleSpecificConversationPin(conv: ChatConversation) {
  const res = await chatStore.updateConversationState(conv.id, {
    pinned: !conv.pinned,
  })
  if (!res.success) showErrorToast(res.code)
}

function openGroupWorkspace(teamId: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workspace-open-community', { detail: { teamId } }))
  }
}

function openMessageContext(msg: ChatMessage) {
  if (typeof window === 'undefined') return
  if (msg.context_module) {
    window.dispatchEvent(
      new CustomEvent('workspace-open-item', {
        detail: {
          module: msg.context_module,
          record_id: msg.context_kind === 'task' && msg.context_id ? msg.context_id : undefined,
        },
      }),
    )
    return
  }
  if (selectedConv.value?.team_id) {
    openGroupWorkspace(selectedConv.value.team_id)
  }
}

function openNewDmModal() {
  newDmModalOpen.value = true
  void socialStore.load()
  void teamsStore.loadTeams()
}

async function startDmById(userId: string) {
  const res = await chatStore.openDirectMessage(userId)
  if (res.success) {
    newDmModalOpen.value = false
    await scrollToBottom()
  } else {
    showErrorToast(res.code)
  }
}

async function startDmWithUser(user: ProfileSearchHit) {
  await startDmById(user.id)
}

async function switchToCommunities() {
  activeMainTab.value = 'communities'
  await Promise.all([
    teamsStore.loadTeams?.() || Promise.resolve(),
    teamsStore.loadDiscoverGroups?.() || Promise.resolve(),
  ])
}

async function refreshActiveTab() {
  if (activeMainTab.value === 'communities') {
    await Promise.all([
      teamsStore.loadTeams?.() || Promise.resolve(),
      teamsStore.loadDiscoverGroups?.() || Promise.resolve(),
    ])
  } else {
    await refreshConversations()
  }
}

function openCreateCommunityModal() {
  newCommunityForm.name = ''
  newCommunityForm.description = ''
  newCommunityForm.category = 'exam'
  newCommunityForm.visibility = 'public'
  newCommunityForm.joinPolicy = 'open'
  newCommunityModalOpen.value = true
}

async function submitCreateCommunity() {
  if (!newCommunityForm.name.trim()) return
  if (!teamsStore.createCommunityGroup) return
  const res = await teamsStore.createCommunityGroup({
    name: newCommunityForm.name.trim(),
    description: newCommunityForm.description.trim(),
    category: newCommunityForm.category,
    visibility: newCommunityForm.visibility,
    joinPolicy: newCommunityForm.joinPolicy,
    avatarTone: 'indigo',
  })
  if (res.success && res.id) {
    newCommunityModalOpen.value = false
    await Promise.all([
      teamsStore.loadTeams?.() || Promise.resolve(),
      teamsStore.loadDiscoverGroups?.() || Promise.resolve(),
      chatStore.loadConversations(),
    ])
    ui.addToast(t('community.createModal.createdToast', { code: res.groupCode || '' }), 'success')
  } else {
    showErrorToast(res.code)
  }
}

async function handleJoinGroup(teamId: string) {
  if (!teamsStore.joinOrRequestGroup) return
  const res = await teamsStore.joinOrRequestGroup({ teamId })
  if (res.success) {
    await Promise.all([
      teamsStore.loadTeams?.() || Promise.resolve(),
      teamsStore.loadDiscoverGroups?.() || Promise.resolve(),
      chatStore.loadConversations(),
    ])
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
  if (!requestModalTarget.value || !teamsStore.joinOrRequestGroup) return
  const target = requestModalTarget.value
  const res = await teamsStore.joinOrRequestGroup({ teamId: target.id, note: requestNote.value.trim() })
  requestModalTarget.value = null
  if (res.success) {
    await teamsStore.loadDiscoverGroups?.()
    ui.addToast(t('community.requestSentToast'), 'success')
  } else {
    showErrorToast(res.code)
  }
}

function openSessionModal(defaultTeamId?: string) {
  sessionTopic.value = ''
  sessionSelectedTeamId.value = defaultTeamId || (teamsStore.teams?.[0]?.id ?? '')
  sessionDurationMinutes.value = 25
  sessionModalOpen.value = true
}

async function startStudySession() {
  if (!sessionTopic.value.trim()) return
  const topic = sessionTopic.value.trim()
  const duration = sessionDurationMinutes.value
  const teamId = sessionSelectedTeamId.value
  sessionModalOpen.value = false
  await teamsStore.setLiveFocusStatus?.(true, topic, duration)
  if (teamId) {
    await teamsStore.openGroupFocusRoom?.(teamId)
  }
  ui.addToast(uiCopy.value.sessionStartedToast, 'success')
}

async function jumpToGroupChat(teamId: string) {
  activeMainTab.value = 'chats'
  let conv = chatStore.conversations.find((c) => c.team_id === teamId)
  if (!conv) {
    await chatStore.loadConversations()
    conv = chatStore.conversations.find((c) => c.team_id === teamId)
  }
  if (conv) {
    await handleSelectConversation(conv)
  }
}

watch(composerUnavailable, unavailable => {
  if (!unavailable) return
  replyTarget.value = null
  composerEmojiOpen.value = false
  mentionPickerOpen.value = false
})

watch(
  () => chatStore.selectedConversationId,
  (id) => {
    const conv = chatStore.conversations.find((c) => c.id === id)
    if (conv?.kind === 'team' && conv.team_id && teamsStore.selectedGroupDetail?.id !== conv.team_id) {
      void teamsStore.loadGroupDetail(conv.team_id)
    }
  },
)

watch(
  () => auth.user?.id,
  () => {
    loadStarredMessages()
  },
  { immediate: true },
)

function onRealtimeMessage(event: Event) {
  const detail = (event as CustomEvent<{ conversationId?: string }>).detail
  if (!detail?.conversationId || detail.conversationId === chatStore.selectedConversationId) {
    void scrollToBottom()
  }
}

watch(() => chatStore.conversations.map(c => c.peer_user_id).filter((id): id is string => Boolean(id)),
  ids => presenceStore.setTargets?.('chat', ids), { immediate: true })

onMounted(async () => {
  chatStore.setViewActive?.(true)
  loadStarredMessages()
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', onDocumentPointerDown)
    document.addEventListener('keydown', onDocumentKeyDown)
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('chat-realtime-message', onRealtimeMessage)
  }
  await Promise.all([
    chatStore.loadConversations(),
    chatStore.loadCustomLists?.() || Promise.resolve(),
    socialStore.load(),
    teamsStore.loadTeams?.() || Promise.resolve(),
    teamsStore.loadDiscoverGroups?.() || Promise.resolve(),
  ])
  if (!chatStore.selectedConversationId && chatStore.conversations.length > 0) {
    await handleSelectConversation(chatStore.conversations[0]!)
  }
})

onBeforeUnmount(() => {
  presenceStore.setTargets?.('chat', [])
  chatStore.setViewActive?.(false)
  if (typeof document !== 'undefined') {
    document.removeEventListener('pointerdown', onDocumentPointerDown)
    document.removeEventListener('keydown', onDocumentKeyDown)
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('chat-realtime-message', onRealtimeMessage)
  }
  if (convSearchTimer) clearTimeout(convSearchTimer)
  if (highlightTimer) clearTimeout(highlightTimer)
})
</script>

<style scoped>
.chat-canvas {
  background-color: hsl(var(--muted) / 0.28);
  background-image: radial-gradient(hsl(var(--foreground) / 0.045) 1px, transparent 1px);
  background-size: 18px 18px;
}
</style>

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
      <aside class="min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-border/60 bg-card/80" :class="activeMainTab === 'communities' && selectedCommunityId ? 'hidden lg:flex' : 'flex'">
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
                 :disabled="chatStore.busy || teamsStore.busy || teamsStore.detailBusy"
                @click="refreshActiveTab"
              >
                <RefreshCw class="h-3.5 w-3.5" :class="(chatStore.busy || teamsStore.busy || teamsStore.detailBusy) && 'animate-spin motion-reduce:animate-none'" />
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
                  @keydown.enter.self.prevent="selectCommunity(team.id)"
                  @keydown.space.self.prevent="selectCommunity(team.id)"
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
                    </div>
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-[13px] font-semibold leading-5 tracking-tight text-foreground">{{ team.name }}</p>
                      <p class="truncate text-xs leading-5 text-muted-foreground">
                        {{ t('community.memberCountShort', { count: team.member_count }) }}
                      </p>
                    </div>
                  </div>

                  <ChevronRight class="h-4 w-4 shrink-0 text-muted-foreground" />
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
                  @keydown.enter.self.prevent="selectCommunity(grp.id)"
                  @keydown.space.self.prevent="selectCommunity(grp.id)"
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
                        {{ t(`community.categories.${grp.category}`) }} · {{ t('community.memberCountShort', { count: grp.member_count }) }}
                      </p>
                    </div>
                  </div>

                  <span v-if="grp.has_pending_request" class="shrink-0 rounded-lg bg-amber-500/10 px-2 py-1 text-[10px] text-amber-700 dark:text-amber-300">{{ t('community.pendingApproval') }}</span>
                  <ChevronRight v-else class="h-4 w-4 shrink-0 text-muted-foreground" />
                </div>
              </div>

              <details class="px-2 py-2 text-xs">
                <summary class="cursor-pointer text-muted-foreground hover:text-foreground">{{ t('community.joinByCodeToggle') }}</summary>
                <form class="mt-2 flex items-center gap-2" @submit.prevent="joinByCommunityCode">
                  <input v-model="communityCode" maxlength="24" class="h-8 min-w-0 flex-1 rounded-lg border border-border/60 bg-background px-2 text-xs" :aria-label="t('community.joinByCodePlaceholder')" :placeholder="t('community.joinByCodePlaceholder')" />
                  <button type="submit" class="rounded-lg bg-primary px-2.5 py-1.5 text-xs text-primary-foreground disabled:opacity-50" :disabled="teamsStore.busy || !communityCode.trim()">{{ t('community.joinByCodeButton') }}</button>
                </form>
              </details>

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
        :class="(activeMainTab === 'chats' && !selectedConv) || (activeMainTab === 'communities' && !selectedCommunityId) ? 'hidden lg:flex' : 'flex'">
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

  <!-- The same community detail is used from the roster, notifications and group-chat info. -->
  <template v-else>
    <div class="min-h-0 flex-1 overflow-y-auto">
      <CommunityGroupsView
        v-if="selectedCommunityId"
        :key="selectedCommunityId"
        embedded
        :team-id="selectedCommunityId"
        @close="selectedCommunityId = null"
        @open-chat="jumpToGroupChat"
      />
      <div v-else class="flex h-full min-h-[300px] flex-col items-center justify-center p-5 text-center">
        <Compass class="mb-2 h-7 w-7 text-muted-foreground/50" />
        <h2 class="text-sm font-semibold">{{ t('community.selectCommunityTitle') }}</h2>
        <p class="mt-1 text-xs text-muted-foreground">{{ t('community.selectCommunityDesc') }}</p>
      </div>
    </div>
  </template>
      </main>
    </section>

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
              maxlength="80"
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
              maxlength="240"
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
              <label class="block text-xs font-medium text-foreground" for="community-visibility">{{ t('community.manage.visibilityLabel') }}</label>
              <select id="community-visibility" v-model="newCommunityForm.visibility" class="w-full rounded-xl border border-border/60 bg-background/80 px-3 py-2 text-xs text-foreground">
                <option v-for="visibility in communityVisibilities" :key="visibility" :value="visibility">{{ t(`community.visibility.${visibility}`) }}</option>
              </select>
            </div>
            <div class="space-y-1.5">
              <label class="block text-xs font-medium text-foreground" for="community-join-policy">{{ t('community.createModal.joinPolicyLabel') }}</label>
              <select
                id="community-join-policy" v-model="newCommunityForm.joinPolicy" :disabled="newCommunityForm.visibility === 'private'"
                class="w-full rounded-xl border border-border/60 bg-background/80 px-3 py-2 text-xs text-foreground outline-none focus:border-primary/60"
              >
                <option value="open">{{ t('community.joinPolicy.open') }}</option>
                <option value="approval">{{ t('community.joinPolicy.approval') }}</option>
                <option value="invite_only">{{ t('community.joinPolicy.invite_only') }}</option>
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
  LogOut,
  MessageSquareDot,
  MessageSquarePlus,
  MessagesSquare,
  MinusCircle,
  MoreVertical,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Send,
  Smile,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '@/stores/auth'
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
import CommunityGroupsView from './CommunityGroupsView.vue'

const props = defineProps<{ communityRequest?: { teamId: string; revision: number } | null; chatRequest?: number }>()
defineEmits<{ 'enter-workspace': [module: string] }>()

const { t, locale } = useI18n()
const auth = useAuthStore()
const chatStore = useChatStore()
const profileStore = useProfileStore()
const presenceStore = usePresenceStore()
const socialStore = useSocialStore()
const teamsStore = useTeamsStore()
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
const communityCode = ref('')

const newCommunityModalOpen = ref(false)
const newCommunityForm = reactive({
  name: '',
  description: '',
  category: 'exam' as GroupCategory,
  visibility: 'public' as GroupVisibility,
  joinPolicy: 'open' as GroupJoinPolicy,
})

const communityVisibilities: GroupVisibility[] = ['public', 'unlisted', 'private']
watch(() => newCommunityForm.visibility, visibility => {
  if (visibility === 'private') newCommunityForm.joinPolicy = 'invite_only'
})

let convSearchTimer: ReturnType<typeof setTimeout> | undefined
let highlightTimer: ReturnType<typeof setTimeout> | undefined

const uiCopy = computed(() =>
  locale.value === 'tr'
    ? {
        chatsTabTitle: 'Sohbetler',
        communitiesTabTitle: 'Topluluklar',
        communitySearchPlaceholder: 'Topluluk veya konu ara...',
        joinedCommunitiesTitle: (count: number) => `Katıldığım Topluluklar (${count})`,
        suggestedCommunitiesTitle: 'Önerilen Topluluklar',
        newCommunityBtn: 'Yeni Topluluk',
        createCommunityModalTitle: 'Yeni Topluluk Oluştur',
        noMatchingCommunities: 'Eşleşen topluluk veya oda bulunamadı.',
        noMatchingCommunitiesHint: 'Farklı bir arama terimi deneyebilir veya yeni bir topluluk kurabilirsiniz.',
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
        loadMoreCommunities: 'Daha Fazlasını Keşfet',
      }
    : {
        chatsTabTitle: 'Chats',
        communitiesTabTitle: 'Communities',
        communitySearchPlaceholder: 'Search community, room or topic...',
        joinedCommunitiesTitle: (count: number) => `Joined Communities (${count})`,
        suggestedCommunitiesTitle: 'Suggested Communities',
        newCommunityBtn: 'New Community',
        createCommunityModalTitle: 'Create New Community',
        noMatchingCommunities: 'No matching community or room found.',
        noMatchingCommunitiesHint: 'Try a different search query or create a new community.',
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
        loadMoreCommunities: 'Explore More',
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
async function selectCommunity(id: string) {
  selectedCommunityId.value = id
  await teamsStore.loadGroupDetail(id, 'week')
}

watch(() => props.communityRequest, request => {
  if (!request) return
  activeMainTab.value = 'communities'
  if (request.teamId) void selectCommunity(request.teamId)
  else selectedCommunityId.value = null
}, { immediate: true })
watch(() => props.chatRequest, () => { if (!props.communityRequest) activeMainTab.value = 'chats' })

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
  if (activeMainTab.value === 'chats' && conv.kind === 'team' && conv.team_id) {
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
    selectedCommunityId.value ? teamsStore.loadGroupDetail(selectedCommunityId.value) : Promise.resolve(),
  ])
}

async function refreshActiveTab() {
  if (activeMainTab.value === 'communities') {
    await Promise.all([
      teamsStore.loadTeams?.() || Promise.resolve(),
      teamsStore.loadDiscoverGroups?.() || Promise.resolve(),
      selectedCommunityId.value ? teamsStore.loadGroupDetail(selectedCommunityId.value) : Promise.resolve(),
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
    weeklyFocusGoalMinutes: 0,
  })
  if (res.success && res.id) {
    newCommunityModalOpen.value = false
    await Promise.all([
      teamsStore.loadTeams?.() || Promise.resolve(),
      teamsStore.loadDiscoverGroups?.() || Promise.resolve(),
      chatStore.loadConversations(),
    ])
    await selectCommunity(res.id)
    ui.addToast(t('community.createModal.createdToast', { code: res.groupCode || '' }), 'success')
  } else {
    ui.addToast(t(`community.errors.${res.code}`, t('sharing.errors.SAVE_FAILED')), 'error')
  }
}

async function joinByCommunityCode() {
  const code = communityCode.value.trim().replace(/^#/, '')
  if (!code || teamsStore.busy) return
  const result = await teamsStore.joinOrRequestGroup({ groupCode: code })
  if (!result.success) {
    ui.addToast(t(`community.errors.${result.code}`, t('sharing.errors.SAVE_FAILED')), 'error')
    return
  }
  communityCode.value = ''
  if (result.teamId) await selectCommunity(result.teamId)
  ui.addToast(t(result.status === 'pending' ? 'community.requestSentToast' : 'community.joinedToast'), 'success')
}

async function jumpToGroupChat(teamId: string) {
  const previousTab = activeMainTab.value
  activeMainTab.value = 'chats'
  const conv = chatStore.conversations.find(c => c.team_id === teamId)
  if (conv) {
    await handleSelectConversation(conv)
    return
  }
  const res = await chatStore.openTeamChat(teamId)
  if (!res.success) {
    activeMainTab.value = previousTab
    showErrorToast(res.code)
    return
  }
  if (res.conversation) await handleSelectConversation(res.conversation)
}

watch(activeMainTab, tab => {
  chatStore.setViewActive?.(tab === 'chats')
})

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
    if (activeMainTab.value === 'chats' && conv?.kind === 'team' && conv.team_id && teamsStore.selectedGroupDetail?.id !== conv.team_id) {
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
  chatStore.setViewActive?.(activeMainTab.value === 'chats')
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
  if (activeMainTab.value === 'chats' && !chatStore.selectedConversationId && chatStore.conversations.length > 0) {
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

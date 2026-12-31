<template>
  <div ref="profileRoot" class="profile-page page-width-transition mx-auto flex w-full min-w-0 max-w-[98%] flex-col gap-5 pb-4">
    <div v-if="loading" class="flex min-h-80 items-center justify-center rounded-[20px] border border-border/60 bg-card/80">
      <Loader2 class="h-5 w-5 animate-spin text-muted-foreground" />
    </div>

    <div
      v-else-if="error || !profile"
      class="flex min-h-80 flex-col items-center justify-center gap-2.5 rounded-[20px] border border-border/60 bg-card/80 p-8 text-center"
    >
      <p class="text-sm font-semibold text-foreground">Bu profil görüntülenemiyor.</p>
      <p class="max-w-sm text-xs text-muted-foreground">Profil gizli olabilir veya kullanıcıyla aranızda bir engelleme bulunabilir.</p>
      <button
        v-if="canGoBack"
        type="button"
        class="mt-2 inline-flex h-9 items-center gap-1.5 rounded-xl border border-border/65 bg-card px-4 text-xs font-medium text-foreground hover:bg-muted/60"
        @click="emit('back')"
      >
        <ArrowLeft class="h-3.5 w-3.5" />
        <span>Geri dön</span>
      </button>
    </div>

    <template v-else>
      <p v-if="editError" role="alert" class="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-2 text-xs font-medium text-destructive">
        {{ editError }}
      </p>

      <!-- Visitor Preview Mode Banner ("View As") -->
      <div
        v-if="previewAsVisitor"
        role="status"
        data-profile-preview-banner
        class="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-primary/30 bg-primary/8 px-4 py-2.5 text-xs text-foreground"
      >
        <div class="flex min-w-0 items-center gap-2">
          <Eye class="h-4 w-4 shrink-0 text-primary" />
          <span class="truncate font-medium">Profilini başka bir kullanıcının gözünden görüntülüyorsun</span>
        </div>
        <button
          type="button"
          data-profile-preview-exit
          class="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 text-[11px] font-semibold text-primary-foreground shadow-2xs transition-opacity hover:opacity-90"
          @click="previewAsVisitor = false"
        >
          <X class="h-3 w-3" />
          <span>Önizlemeden çık</span>
        </button>
      </div>

      <!-- Profile Header: Rounded cover + overlapping circular avatar + open identity row -->
      <header class="shrink-0">
        <!-- Cover Banner -->
        <div
          ref="coverStage"
          class="group/cover relative h-[clamp(7.5rem,17vh,10.5rem)] w-full overflow-hidden rounded-[20px] border border-border/50 shadow-2xs"
          :class="[
            displayedCoverUrl ? 'bg-muted' : ['bg-card/85', bannerToneClasses[profile.avatar_tone]],
            repositioningCover ? ['touch-none select-none ring-2 ring-primary/70', draggingCover ? 'cursor-grabbing' : 'cursor-grab'] : '',
          ]"
          @pointerdown="startCoverDrag"
          @pointermove="moveCoverDrag"
          @pointerup="endCoverDrag"
          @pointercancel="endCoverDrag"
        >
          <img
            v-if="displayedCoverUrl"
            :src="displayedCoverUrl"
            :alt="`${displayedName} kapak fotoğrafı`"
            draggable="false"
            class="h-full w-full select-none object-cover"
            :class="repositioningCover ? 'pointer-events-none' : 'transition-transform duration-300'"
            :style="{ objectPosition: `${displayedCoverFocalX}% ${displayedCoverFocalY}%` }"
          />
          <template v-else>
            <div class="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-primary/15 blur-2xl" aria-hidden="true" />
            <svg
              viewBox="0 0 1200 180"
              preserveAspectRatio="none"
              class="pointer-events-none absolute inset-x-0 bottom-0 h-20 w-full text-primary/15 dark:text-primary/10"
              aria-hidden="true"
            >
              <path d="M0,145 C200,90 360,120 560,72 C760,24 960,108 1200,52 L1200,180 L0,180 Z" fill="currentColor" opacity="0.55" />
              <path d="M0,165 C260,118 480,152 740,104 C940,68 1080,115 1200,92 L1200,180 L0,180 Z" fill="currentColor" opacity="0.75" />
            </svg>
          </template>

          <!-- Rule-of-thirds alignment grid while dragging cover in-frame -->
          <div
            v-if="repositioningCover"
            class="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 transition-opacity"
            :class="draggingCover ? 'opacity-50' : 'opacity-20'"
          >
            <span v-for="cell in 9" :key="cell" class="border border-white/45" />
          </div>

          <div
            v-if="repositioningCover"
            class="pointer-events-none absolute left-1/2 top-3 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-[11px] font-medium text-white shadow-sm backdrop-blur-md"
          >
            <Move class="h-3 w-3" />
            <span>Çerçeve içinde sürükleyerek konumlandır</span>
          </div>

          <!-- Cover Controls: Owner Preview button in View Mode, Cover Edit/Reposition in Edit Mode -->
          <div
            v-if="isOwnerView"
            class="absolute bottom-3 right-3 z-10 flex flex-wrap items-center justify-end gap-1.5"
            @pointerdown.stop
          >
            <button
              v-if="!editing"
              type="button"
              data-profile-preview-toggle
              title="Profilini başka bir kullanıcının gözünden gör"
              class="inline-flex h-8 items-center gap-1.5 rounded-xl border border-white/20 bg-black/55 px-3 text-xs font-medium text-white shadow-sm backdrop-blur-md transition-colors hover:bg-black/75"
              @click="previewAsVisitor = true"
            >
              <Eye class="h-3.5 w-3.5" />
              <span>Önizle</span>
            </button>

            <template v-else-if="repositioningCover">
              <button
                type="button"
                class="inline-flex h-8 items-center gap-1 rounded-xl border border-white/20 bg-black/65 px-2.5 text-xs font-medium text-white shadow-sm backdrop-blur-md transition-colors hover:bg-black/85"
                @click="centerDraftCover"
              >
                <span>Ortala</span>
              </button>
              <button
                type="button"
                data-cover-reposition-done
                class="inline-flex h-8 items-center gap-1 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
                @click="repositioningCover = false"
              >
                <Check class="h-3.5 w-3.5" />
                <span>Tamam</span>
              </button>
            </template>

            <template v-else>
              <label class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-white/20 bg-black/60 px-3 text-xs font-medium text-white shadow-sm backdrop-blur-md transition-colors hover:bg-black/80">
                <Camera class="h-3.5 w-3.5" />
                <span>{{ draftCoverUrl ? 'Değiştir' : 'Kapak ekle' }}</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" @change="handleCoverFile" />
              </label>
              <button
                v-if="draftCoverUrl"
                type="button"
                data-cover-reposition-start
                class="inline-flex h-8 items-center gap-1.5 rounded-xl border border-white/20 bg-black/60 px-3 text-xs font-medium text-white shadow-sm backdrop-blur-md transition-colors hover:bg-black/80"
                @click="startCoverReposition"
              >
                <Crop class="h-3.5 w-3.5" />
                <span>Kadrajla</span>
              </button>
              <button
                v-if="draftCoverUrl"
                type="button"
                class="inline-flex h-8 items-center gap-1 rounded-xl border border-white/20 bg-black/60 px-2.5 text-xs font-medium text-white shadow-sm backdrop-blur-md transition-colors hover:bg-rose-600/90"
                @click="removeDraftCover"
              >
                <Trash2 class="h-3.5 w-3.5" />
                <span>Kaldır</span>
              </button>
            </template>
          </div>
        </div>

        <div v-if="mobileProfile && repositioningCover && isOwnerView" data-mobile-cover-position class="mobile-profile-position">
          <label>Yatay kadraj <input type="range" min="0" max="100" v-model.number="draftCoverFocalX" /></label>
          <label>Dikey kadraj <input type="range" min="0" max="100" v-model.number="draftCoverFocalY" /></label>
        </div>

        <!-- Open Identity Row -->
        <div class="flex flex-col gap-3.5 px-2 sm:flex-row sm:items-start sm:gap-5 sm:px-5">
          <!-- Overlapping Circular Avatar -->
          <div class="group/avatar relative -mt-11 shrink-0 self-start sm:-mt-[52px]">
            <button
              type="button"
              class="flex h-[88px] w-[88px] items-center justify-center overflow-hidden rounded-full text-2xl font-bold ring-[4px] ring-background shadow-md transition-transform sm:h-[104px] sm:w-[104px]"
              :class="displayedAvatarUrl ? 'bg-muted' : avatarClasses[profile.avatar_tone]"
              :title="editing ? 'Profil fotoğrafını değiştir' : displayedAvatarUrl ? 'Profil fotoğrafını büyüt' : undefined"
              @click="editing ? triggerAvatarUpload() : previewAvatar()"
            >
              <img v-if="displayedAvatarUrl" :src="displayedAvatarUrl" :alt="displayedName" class="h-full w-full object-cover" />
              <span v-else>{{ accountInitials(displayedName) }}</span>
            </button>
            <input
              ref="avatarFileInput"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              class="sr-only"
              @change="handleAvatarFile"
            />

            <!-- Inline Circular Avatar Edit Overlay -->
            <div
              v-if="editing"
              data-profile-avatar-actions
              class="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-full bg-black/55 p-2 opacity-100 backdrop-blur-[1px] transition-opacity sm:opacity-0 sm:group-hover/avatar:opacity-100 sm:focus-within:opacity-100"
            >
              <button
                type="button"
                class="inline-flex items-center justify-center gap-1 rounded-full bg-white/20 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-white/30"
                @click="triggerAvatarUpload"
              >
                <Camera class="h-3 w-3" />
                <span>{{ draftAvatarUrl ? 'Değiştir' : 'Ekle' }}</span>
              </button>
              <div v-if="draftAvatarUrl" class="flex gap-1">
                <button
                  type="button"
                  class="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/20 text-white hover:bg-white/30"
                  title="Kadrajla"
                  aria-label="Kadrajla"
                  @click="openAvatarCropForExisting"
                >
                  <Crop class="h-3 w-3" />
                </button>
                <button
                  type="button"
                  class="inline-flex h-6 w-6 items-center justify-center rounded-full bg-rose-500/80 text-white hover:bg-rose-600"
                  title="Fotoğrafı kaldır"
                  aria-label="Fotoğrafı kaldır"
                  @click="draftAvatarUrl = ''"
                >
                  <Trash2 class="h-3 w-3" />
                </button>
              </div>
            </div>

            <span
              v-else
              class="absolute bottom-1 right-1 h-4 w-4 rounded-full border-[3px] border-background shadow-2xs transition-colors"
              :class="isUserOnline ? 'bg-emerald-500' : 'bg-amber-400'"
              :title="isUserOnline ? 'Çevrimiçi' : 'Çevrimiçi durumu gösterilmiyor'"
            />
          </div>

          <!-- Center: Read-Only Identity (managed in Settings) + Showcase Intro Bio -->
          <div class="min-w-0 flex-1 sm:pt-3">
            <div class="flex min-w-0 items-center gap-2">
              <h1 class="truncate text-xl font-bold leading-tight tracking-tight text-foreground sm:text-[22px]">{{ profile.display_name }}</h1>
              <span v-if="isOwnerView" class="shrink-0 rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-semibold leading-none text-primary">Sen</span>
            </div>
            <p v-if="profile.username" class="mt-0.5 truncate font-mono text-[13px] leading-tight text-muted-foreground">@{{ profile.username }}</p>

            <div v-if="editing" class="mt-2.5 flex max-w-xl items-start gap-2">
              <textarea
                v-model="draftBio"
                rows="2"
                maxlength="160"
                aria-label="Kendini tanıt"
                placeholder="İlgi alanların, çalışma biçimin veya burada ne aradığın…"
                class="w-full resize-none rounded-xl border border-border/75 bg-card px-3 py-2 text-sm leading-snug text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/15"
              />
              <span class="shrink-0 pt-2 text-[10px] tabular-nums text-muted-foreground">{{ draftBio.length }}/160</span>
            </div>

            <p
              v-else
              class="mt-2 line-clamp-2 max-w-xl whitespace-pre-line text-sm leading-relaxed"
              :class="profile.bio ? 'text-foreground/85' : 'italic text-muted-foreground/75'"
              :title="profile.bio || undefined"
            >
              {{ profile.bio || (isOwnerView ? 'Kendini kısaca tanıtabilirsin — Profili Düzenle ile hakkında bir not ekleyebilirsin.' : 'Henüz tanıtım eklenmemiş.') }}
            </p>
          </div>

          <!-- Right Actions -->
          <div class="flex shrink-0 flex-wrap items-center gap-2 sm:pt-3">
            <template v-if="isOwnerView">
              <template v-if="editing">
                <button
                  type="button"
                  class="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border/75 bg-card px-3.5 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-muted/60 disabled:opacity-50"
                  :disabled="savingAll"
                  @click="cancelEditing"
                >
                  <X class="h-3.5 w-3.5" />
                  <span>Vazgeç</span>
                </button>
                <button
                  type="button"
                  data-profile-save-all
                  class="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:opacity-45"
                  :disabled="savingAll || !hasDraftChanges"
                  @click="saveAllChanges"
                >
                  <Loader2 v-if="savingAll" class="h-3.5 w-3.5 animate-spin" />
                  <Check v-else class="h-3.5 w-3.5" />
                  <span>{{ savingAll ? 'Kaydediliyor…' : 'Kaydet' }}</span>
                </button>
              </template>
              <button
                v-else
                type="button"
                data-profile-edit-toggle
                class="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border/75 bg-card px-3.5 text-xs font-semibold text-foreground shadow-2xs transition-colors hover:bg-muted/60"
                @click="enterEditMode"
              >
                <Pencil class="h-3.5 w-3.5 text-muted-foreground" />
                <span>Profili Düzenle</span>
              </button>
            </template>

            <template v-else>
              <button
                type="button"
                data-profile-star
                :disabled="starBusy"
                class="inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium shadow-2xs transition-colors disabled:opacity-50"
                :class="profile.is_starred ? 'border-amber-400/50 bg-amber-500/12 text-amber-600 dark:text-amber-300' : 'border-border/75 bg-card text-foreground hover:bg-muted/60'"
                :title="profile.is_starred ? 'Yıldızı kaldır' : 'Profili yıldızla'"
                :aria-label="profile.is_starred ? 'Yıldızı kaldır' : 'Profili yıldızla'"
                :aria-pressed="profile.is_starred"
                @click="toggleStar"
              >
                <Star class="h-3.5 w-3.5" :class="{ 'fill-current': profile.is_starred }" />
                <span v-if="profile.star_count > 0" class="tabular-nums">{{ profile.star_count }}</span>
              </button>

              <span
                v-if="connectionState === 'connected'"
                class="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-medium text-emerald-700 dark:text-emerald-300"
              >
                <UserCheck class="h-3.5 w-3.5" />
                <span>Bağlantı</span>
              </span>
              <button
                v-else
                type="button"
                data-profile-connect
                :disabled="connectBusy"
                class="inline-flex h-9 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-medium shadow-2xs transition-colors disabled:opacity-50"
                :class="connectionState === 'outgoing' ? 'border-border/65 bg-muted/50 text-muted-foreground hover:bg-muted' : 'border-border/75 bg-card text-foreground hover:bg-muted/60'"
                :title="connectionState === 'outgoing' ? 'İsteği geri çek' : undefined"
                @click="handleConnectionAction"
              >
                <Loader2 v-if="connectBusy" class="h-3.5 w-3.5 animate-spin" />
                <UserCheck v-else-if="connectionState === 'incoming'" class="h-3.5 w-3.5 text-primary" />
                <Clock v-else-if="connectionState === 'outgoing'" class="h-3.5 w-3.5" />
                <UserPlus v-else class="h-3.5 w-3.5 text-muted-foreground" />
                <span>{{ connectionState === 'incoming' ? 'Kabul et' : connectionState === 'outgoing' ? 'İstek gönderildi' : 'Bağlantı ekle' }}</span>
              </button>

              <button
                type="button"
                data-profile-message
                :disabled="messagingBusy"
                class="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:opacity-50"
                @click="startDirectMessage"
              >
                <Loader2 v-if="messagingBusy" class="h-3.5 w-3.5 animate-spin" />
                <MessageSquare v-else class="h-3.5 w-3.5" />
                <span>Mesaj</span>
              </button>
            </template>

            <!-- More Options Dropdown -->
            <div v-if="!editing" class="relative" @focusout="handleMoreMenuFocusOut">
              <button
                type="button"
                data-profile-more
                class="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border/75 bg-card text-muted-foreground shadow-2xs transition-colors hover:bg-muted/60 hover:text-foreground"
                title="Diğer seçenekler"
                aria-label="Diğer seçenekler"
                :aria-expanded="moreMenuOpen"
                aria-haspopup="menu"
                @click="moreMenuOpen = !moreMenuOpen"
              >
                <MoreHorizontal class="h-4 w-4" />
              </button>
              <div
                v-if="moreMenuOpen"
                role="menu"
                class="absolute right-0 top-full z-30 mt-1.5 min-w-[205px] overflow-hidden rounded-xl border border-border/60 bg-popover p-1 text-popover-foreground shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/70"
                  @click="copyProfileLink"
                >
                  <Link2 class="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Profil bağlantısını kopyala</span>
                </button>
                <button
                  v-if="isOwnerView"
                  type="button"
                  role="menuitem"
                  class="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/70"
                  @click="openSettingsFromMenu"
                >
                  <Settings class="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Ayarlar</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>

      <!-- Tandem-Style Extended Self-Expression Card ("Hakkımda") -->
      <section
        v-if="editing || Boolean(profile.about) || isOwnerView"
        data-profile-about-card
        class="rounded-[20px] border border-border/60 bg-card px-5 py-4 shadow-2xs"
      >
        <header class="mb-2.5 flex items-center justify-between gap-3">
          <div class="flex min-w-0 items-center gap-2.5">
            <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <FileText class="h-3.5 w-3.5" />
            </span>
            <h2 class="text-xs font-semibold tracking-tight text-foreground">Hakkımda</h2>
          </div>
          <span v-if="editing" class="text-[11px] tabular-nums text-muted-foreground">{{ draftAbout.length }}/1200</span>
          <button
            v-else-if="isOwnerView && !profile.about"
            type="button"
            class="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/10"
            @click="enterEditMode"
          >
            <Pencil class="h-3 w-3" />
            <span>Ekle</span>
          </button>
        </header>

        <textarea
          v-if="editing"
          v-model="draftAbout"
          rows="4"
          maxlength="1200"
          data-profile-about-input
          aria-label="Hakkımda"
          placeholder="Kendinden, ilgi alanlarından, hedeflerinden veya profilini ziyaret edenlerle paylaşmak istediklerinden daha detaylı bahset…"
          class="w-full resize-y rounded-xl border border-border/75 bg-background/60 px-3.5 py-2.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground/70 outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/15"
        />

        <div v-else-if="profile.about">
          <p
            class="whitespace-pre-line break-words text-sm leading-relaxed text-foreground/90"
            :class="!aboutExpanded && isLongAbout ? 'line-clamp-4' : ''"
          >
            {{ profile.about }}
          </p>
          <button
            v-if="isLongAbout"
            type="button"
            class="mt-1.5 text-xs font-semibold text-primary transition-opacity hover:opacity-80"
            @click="aboutExpanded = !aboutExpanded"
          >
            {{ aboutExpanded ? 'Daha az göster' : 'Devamını gör' }}
          </button>
        </div>

        <p v-else class="text-xs leading-relaxed text-muted-foreground">
          Üstteki kısa tanıtımına ek olarak kendini, ilgi alanlarını veya paylaşmak istediklerini burada daha özgürce anlatabilirsin.
        </p>
      </section>

      <!-- 2-Column Single-Page Bento Showcase -->
      <div class="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
        <!-- Left Bento Card: Photos -->
        <section class="flex flex-col rounded-[20px] border border-border/60 bg-card p-5 shadow-2xs lg:col-span-7">
          <header class="mb-3.5 flex shrink-0 items-center justify-between gap-3">
            <div class="flex min-w-0 items-center gap-3">
              <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <ImageIcon class="h-4 w-4" />
              </span>
              <div class="min-w-0">
                <h2 class="text-sm font-semibold text-foreground">Fotoğraflar</h2>
                <p class="truncate text-[11px] text-muted-foreground">
                  {{ editing ? 'Fotoğrafların üzerine gelerek kadrajını ayarlayabilir veya silebilirsin' : 'Profil vitrinindeki öne çıkan kareler' }}
                </p>
              </div>
            </div>

            <div class="flex items-center gap-2">
              <label
                v-if="editing && draftPhotos.length < 6"
                class="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-border/70 bg-background/70 px-3 text-[11px] font-medium text-foreground transition-colors hover:bg-muted/60"
              >
                <Camera class="h-3 w-3 text-primary" />
                <span>Fotoğraf ekle</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" @change="handleDraftGalleryFile" />
              </label>

              <button
                v-else-if="displayedPhotos.length > 5 && !editing"
                type="button"
                class="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-primary transition-opacity hover:opacity-80"
                @click="showAllPhotos = !showAllPhotos"
              >
                <span>{{ showAllPhotos ? 'Özet Görünüm' : 'Tümünü Gör' }}</span>
                <ArrowRight class="h-3.5 w-3.5" />
              </button>
            </div>
          </header>

          <!-- Empty Photos State -->
          <div
            v-if="!displayedPhotos.length"
            class="flex min-h-[250px] flex-1 flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-border/60 bg-background/30 px-4 py-8 text-center"
          >
            <label v-if="editing" class="flex cursor-pointer flex-col items-center gap-2.5">
              <span class="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary transition-transform hover:scale-105">
                <Camera class="h-6 w-6" />
              </span>
              <span class="text-xs font-semibold text-foreground">Vitrine fotoğraf ekle</span>
              <span class="max-w-xs text-[11px] text-muted-foreground">En fazla 6 kare seçebilir, ardından sağ üstten Kaydet’e basabilirsin.</span>
              <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" @change="handleDraftGalleryFile" />
            </label>
            <template v-else>
              <span class="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Camera class="h-5 w-5" />
              </span>
              <p class="text-xs font-medium text-foreground">Henüz fotoğraf eklenmemiş</p>
              <p class="max-w-xs text-[11px] text-muted-foreground">
                {{ isOwnerView ? 'Profili Düzenle butonundan vitrinine en fazla 6 fotoğraf ekleyebilirsin.' : 'Kullanıcı henüz profil vitrinine fotoğraf eklemedi.' }}
              </p>
            </template>
          </div>

          <!-- Unified Showcase Grid (5-tile Bento OR 3-col Expanded; supports live in-frame drag repositioning) -->
          <div
            v-else
            class="mobile-profile-gallery"
            :data-profile-gallery-editing="editing ? 'true' : undefined"
            :class="galleryExpanded ? 'grid grid-cols-2 gap-2.5 sm:grid-cols-3' : 'grid h-[290px] grid-cols-12 grid-rows-2 gap-2.5 sm:h-[330px]'"
          >
            <div
              v-for="(photo, index) in galleryGridPhotos"
              :key="photo.id"
              class="group relative overflow-hidden rounded-xl bg-muted"
              :class="[
                galleryExpanded ? 'aspect-[4/3]' : ['min-h-0', bentoCellClass(index, bentoPhotos.length)],
                repositioningPhotoId === photo.id
                  ? ['touch-none select-none ring-2 ring-primary', draggingPhoto ? 'cursor-grabbing' : 'cursor-grab']
                  : 'ring-1 ring-border/40',
              ]"
              @pointerdown="startPhotoDrag($event, photo)"
              @pointermove="movePhotoDrag"
              @pointerup="endPhotoDrag"
              @pointercancel="endPhotoDrag"
            >
              <img
                v-if="repositioningPhotoId === photo.id"
                :src="photo.url"
                :alt="photo.caption || displayedName"
                draggable="false"
                class="pointer-events-none h-full w-full select-none object-cover"
                :style="{ objectPosition: `${photo.focal_x}% ${photo.focal_y}%` }"
              />
              <button
                v-else
                type="button"
                class="h-full w-full"
                @click="editing ? startPhotoReposition(photo.id) : handleBentoPhotoClick(index, photo)"
              >
                <img
                  :src="photo.url"
                  :alt="photo.caption || displayedName"
                  class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  :style="{ objectPosition: `${photo.focal_x}% ${photo.focal_y}%` }"
                />
              </button>

              <!-- Live alignment grid & controls while repositioning inside frame -->
              <template v-if="repositioningPhotoId === photo.id">
                <div
                  class="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 transition-opacity"
                  :class="draggingPhoto ? 'opacity-50' : 'opacity-20'"
                >
                  <span v-for="cell in 9" :key="cell" class="border border-white/45" />
                </div>
                <span class="pointer-events-none absolute left-2 top-2 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
                  Sürükle
                </span>
                <div class="absolute bottom-2 right-2 flex items-center gap-1" @pointerdown.stop>
                  <button
                    type="button"
                    class="rounded-full bg-black/65 px-2 py-1 text-[10px] font-medium text-white backdrop-blur-sm hover:bg-black/85"
                    @click.stop="centerDraftPhoto(photo.id)"
                  >
                    Ortala
                  </button>
                  <button
                    type="button"
                    data-photo-reposition-done
                    class="inline-flex items-center gap-0.5 rounded-full bg-primary px-2.5 py-1 text-[10px] font-semibold text-primary-foreground shadow-xs hover:opacity-90"
                    @click.stop="repositioningPhotoId = null"
                  >
                    <Check class="h-3 w-3" />
                    <span>Tamam</span>
                  </button>
                </div>
              </template>

              <template v-else-if="editing">
                <button
                  type="button"
                  class="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-medium text-white backdrop-blur-sm transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100 hover:bg-black/75"
                  @click.stop="startPhotoReposition(photo.id)"
                >
                  <Crop class="h-3 w-3" /> Kadrajla
                </button>
                <button
                  type="button"
                  class="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white backdrop-blur-sm transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100 hover:bg-rose-600/90"
                  aria-label="Fotoğrafı kaldır"
                  @click.stop="removeDraftGalleryPhoto(photo.id)"
                >
                  <X class="h-3.5 w-3.5" />
                </button>
              </template>
              <template v-else>
                <span
                  v-if="!galleryExpanded && index === 4 && displayedPhotos.length > 5"
                  class="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 text-sm font-bold text-white backdrop-blur-[1px]"
                >
                  +{{ displayedPhotos.length - 5 }}
                </span>
                <span
                  v-else-if="photo.caption"
                  class="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-2.5 pb-2 pt-6 text-left text-[11px] text-white opacity-0 transition-opacity group-hover:opacity-100"
                >
                  {{ photo.caption }}
                </span>
              </template>
            </div>
          </div>
          <div v-if="mobileProfile && editing && repositioningPhotoId && selectedDraftPhoto" data-mobile-gallery-position class="mobile-profile-position">
            <label>Yatay kadraj <input type="range" min="0" max="100" :value="selectedDraftPhoto.focal_x" @input="setMobilePhotoPosition('x',$event)" /></label>
            <label>Dikey kadraj <input type="range" min="0" max="100" :value="selectedDraftPhoto.focal_y" @input="setMobilePhotoPosition('y',$event)" /></label>
          </div>
        </section>

        <!-- Right Bento Card: References -->
        <section class="relative flex flex-col overflow-hidden rounded-[20px] border border-border/60 bg-card p-5 shadow-2xs lg:col-span-5">
          <header class="mb-3.5 flex shrink-0 items-center justify-between gap-3">
            <div class="flex min-w-0 items-center gap-3">
              <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Star class="h-4 w-4" />
              </span>
              <div class="min-w-0">
                <h2 class="text-sm font-semibold text-foreground">Referanslar</h2>
                <p class="truncate text-[11px] text-muted-foreground">Birlikte çalışmış veya etkileşimde bulunmuş kişilerin notları</p>
              </div>
            </div>
          </header>

          <!-- References Feed -->
          <div v-if="profile.references.length" class="max-h-[330px] flex-1 space-y-2.5 overflow-y-auto pr-1">
            <article v-for="reference in profile.references" :key="reference.id" class="rounded-2xl border border-border/50 bg-background/50 p-3.5">
              <div class="flex items-start gap-3">
                <button
                  type="button"
                  class="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full text-[10px] font-bold transition-transform hover:scale-105"
                  :class="reference.author.avatar_url ? 'bg-muted' : avatarClasses[reference.author.avatar_tone]"
                  @click="openAuthor(reference.author_id, reference.author.username)"
                >
                  <img v-if="reference.author.avatar_url" :src="reference.author.avatar_url" :alt="reference.author.display_name" class="h-full w-full object-cover" />
                  <span v-else>{{ accountInitials(reference.author.display_name) }}</span>
                </button>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center justify-between gap-2">
                    <button type="button" class="truncate text-left text-xs font-semibold hover:text-primary" @click="openAuthor(reference.author_id, reference.author.username)">{{ reference.author.display_name }}</button>
                    <button v-if="canDelete(reference)" type="button" class="text-[11px] text-muted-foreground hover:text-destructive" @click="removeReference(reference.id)">Kaldır</button>
                  </div>
                  <p v-if="reference.author.username" class="font-mono text-[10px] text-muted-foreground">@{{ reference.author.username }}</p>
                  <p class="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-foreground/85">{{ reference.body }}</p>
                </div>
              </div>
            </article>
          </div>

          <!-- Empty Reference Card Illustration -->
          <div v-else class="flex min-h-[250px] flex-1 flex-col items-center justify-center px-4 py-6 text-center">
            <div class="mb-4 w-32 text-primary" aria-hidden="true">
              <svg viewBox="0 0 180 118" class="h-auto w-full">
                <rect x="28" y="16" width="124" height="76" rx="22" fill="currentColor" opacity="0.1" stroke="currentColor" stroke-opacity="0.32" stroke-width="2.5" />
                <path d="M52 92 L44 106 L68 92 Z" fill="currentColor" opacity="0.16" />
                <circle cx="90" cy="54" r="21" fill="currentColor" opacity="0.18" />
                <path d="M90 39 L94.3 48.2 L104.4 49.5 L97 56.5 L98.9 66.5 L90 61.6 L81.1 66.5 L83 56.5 L75.6 49.5 L85.7 48.2 Z" fill="currentColor" opacity="0.72" />
                <circle cx="24" cy="30" r="3" fill="currentColor" opacity="0.35" />
                <circle cx="160" cy="78" r="2.5" fill="currentColor" opacity="0.3" />
              </svg>
            </div>
            <p class="text-sm font-semibold text-foreground">Henüz referans yok</p>
            <p class="mt-1 max-w-[260px] text-xs leading-relaxed text-muted-foreground">
              {{ isOwnerView ? 'Seninle etkileşimde bulunan kişiler burada notlarını paylaşabilir.' : 'Bu kullanıcı için henüz paylaşılmış bir not bulunmuyor.' }}
            </p>
            <button
              v-if="isOwnerView"
              type="button"
              class="mt-4 inline-flex h-9 items-center gap-1.5 rounded-xl border border-border/75 bg-card px-3.5 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-muted/60"
              @click="copyProfileLink"
            >
              <Plus class="h-3.5 w-3.5 text-primary" />
              <span>Profil bağlantısını paylaş</span>
            </button>
          </div>
        </section>
      </div>
    </template>

    <!-- Avatar Crop Dialog -->
    <AvatarCropDialog
      :open="cropModalOpen"
      :image-src="cropSourceUrl"
      @apply="handleAvatarCropApply"
      @cancel="closeCropModal"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowLeft, ArrowRight, Camera, Check, Clock, Crop, Eye, FileText, ImageIcon, Link2, Loader2, MessageSquare, MoreHorizontal, Move, Pencil, Plus, Settings, Star, Trash2, UserCheck, UserPlus, X } from 'lucide-vue-next'
import AvatarCropDialog from '@/components/ui/AvatarCropDialog.vue'
import { useAuthStore } from '@/stores/auth'
import { useChatStore } from '@/stores/chat'
import { usePresenceStore } from '@/stores/presence'
import { useProfileStore, type ProfilePhoto, type ProfileReference, type PublicProfile } from '@/stores/profile'
import { useSocialStore } from '@/stores/social'
import { useUIStore } from '@/stores/ui'
import { accountInitials, avatarClasses, openProfilePhotoPreview, type AvatarTone } from '@/lib/accountProfile'
import { removeOwnedProfileAvatar, removeUploadedProfileAvatar, uploadProfileAvatar, uploadProfileCoverPhoto, uploadProfileGalleryPhoto } from '@/lib/profileAvatars'
import { normalizeUsername } from '@/lib/username'

interface DraftPhoto extends ProfilePhoto {
  file?: File
  focalDirty?: boolean
}

const props = withDefaults(defineProps<{ userId?: string | null; username?: string | null; canGoBack?: boolean; dockedHeader?: boolean }>(), { userId: null, username: null, canGoBack: true, dockedHeader: false })
const emit = defineEmits<{ back: []; 'open-settings': []; 'open-chat': []; 'open-profile': [userId: string, username?: string | null]; resolved: [profile: PublicProfile]; logout: [scope: 'local' | 'global'] }>()

const auth = useAuthStore()
const chatStore = useChatStore()
const presenceStore = usePresenceStore()
const profileStore = useProfileStore()
const socialStore = useSocialStore()
const ui = useUIStore()

const bannerToneClasses: Record<AvatarTone, string> = {
  slate: 'bg-gradient-to-br from-slate-500/20 via-primary/10 to-muted/50',
  indigo: 'bg-gradient-to-br from-indigo-500/25 via-primary/15 to-muted/50',
  emerald: 'bg-gradient-to-br from-emerald-500/25 via-primary/15 to-muted/50',
  amber: 'bg-gradient-to-br from-amber-500/25 via-primary/15 to-muted/50',
  rose: 'bg-gradient-to-br from-rose-500/25 via-primary/15 to-muted/50',
}

const profileRoot=ref<HTMLElement|null>(null), mobileProfile=ref(false)
const loading = ref(false)
const saving = ref(false)
const savingAll = ref(false)
const messagingBusy = ref(false)
const starBusy = ref(false)
const connectBusy = ref(false)
const editing = ref(false)
const previewAsVisitor = ref(false)
const showAllPhotos = ref(false)
const aboutExpanded = ref(false)
const moreMenuOpen = ref(false)
const error = ref('')
const editError = ref('')
const profile = ref<PublicProfile | null>(null)
let requestGeneration = 0

// Single-Save WYSIWYG Draft State (Showcase fields only)
const draftBio = ref('')
const draftAbout = ref('')
const draftAvatarUrl = ref('')
const draftCoverUrl = ref('')
const draftCoverFile = ref<File | null>(null)
const draftCoverFocalX = ref(50)
const draftCoverFocalY = ref(50)
const draftPhotos = ref<DraftPhoto[]>([])
const removedPhotoIds = ref<string[]>([])

// Live In-Frame Drag Repositioning State
const coverStage = ref<HTMLElement | null>(null)
const repositioningCover = ref(false)
const draggingCover = ref(false)
let coverDragStartX = 0
let coverDragStartY = 0
let coverStartFocalX = 50
let coverStartFocalY = 50

const repositioningPhotoId = ref<string | null>(null)
const draggingPhoto = ref(false)
let activePhotoStage: HTMLElement | null = null
let photoDragStartX = 0
let photoDragStartY = 0
let photoStartFocalX = 50
let photoStartFocalY = 50

const avatarFileInput = ref<HTMLInputElement | null>(null)
const cropModalOpen = ref(false)
const cropSourceUrl = ref('')
const blobUrls = new Set<string>()

const effectiveUsername = computed(() => (props.username ? normalizeUsername(props.username) : ''))
const effectiveUserId = computed(() => props.userId || (effectiveUsername.value ? '' : auth.user?.id || ''))
const isOwnerView = computed(() => Boolean(profile.value?.is_owner && !previewAsVisitor.value))
const isUserOnline = computed(() => Boolean(profile.value?.id && presenceStore.isOnline(profile.value.id)))
watch(() => profile.value?.id, id => presenceStore.setTargets?.('profile', id ? [id] : []), { immediate: true })
onBeforeUnmount(() => { presenceStore.setTargets?.('profile', []) })

const incomingConnection = computed(() => {
  const targetId = profile.value?.id
  if (!targetId) return null
  return socialStore.incoming.find((inv) => inv.kind === 'connection' && inv.sender.id === targetId) || null
})

const outgoingConnection = computed(() => {
  const targetId = profile.value?.id
  if (!targetId) return null
  return socialStore.outgoing.find((inv) => inv.kind === 'connection' && inv.recipient.id === targetId) || null
})

const connectionState = computed<'connected' | 'incoming' | 'outgoing' | 'none'>(() => {
  const targetId = profile.value?.id
  if (!targetId) return 'none'
  if (socialStore.connections.some((c) => c.id === targetId)) return 'connected'
  if (incomingConnection.value) return 'incoming'
  if (outgoingConnection.value) return 'outgoing'
  return 'none'
})

const displayedName = computed(() => profile.value?.display_name || '')
const displayedAvatarUrl = computed(() => (editing.value ? draftAvatarUrl.value : profile.value?.avatar_url || ''))
const displayedCoverUrl = computed(() => (editing.value ? draftCoverUrl.value : profile.value?.cover_url || ''))
const displayedCoverFocalX = computed(() => (editing.value ? draftCoverFocalX.value : profile.value?.cover_focal_x ?? 50))
const displayedCoverFocalY = computed(() => (editing.value ? draftCoverFocalY.value : profile.value?.cover_focal_y ?? 50))
const displayedPhotos = computed(() => (editing.value ? draftPhotos.value : profile.value?.photos || []))
const bentoPhotos = computed(() => displayedPhotos.value.slice(0, 5))
const galleryExpanded = computed(() => showAllPhotos.value || (editing.value && displayedPhotos.value.length > 5))
const galleryGridPhotos = computed(() => (galleryExpanded.value ? displayedPhotos.value : bentoPhotos.value))
const isLongAbout = computed(() => {
  const val = profile.value?.about || ''
  return val.length > 340 || val.split('\n').length > 4
})

function handleMoreMenuFocusOut(event: FocusEvent) {
  const current = event.currentTarget as HTMLElement | null
  const next = event.relatedTarget as Node | null
  if (!current || (next && current.contains(next))) return
  moreMenuOpen.value = false
}

async function copyProfileLink() {
  moreMenuOpen.value = false
  if (!profile.value || typeof window === 'undefined') return
  const path = profile.value.username ? `/@${profile.value.username}` : `/u/${profile.value.id}`
  const shareUrl = `${window.location.origin}${path}`
  try {
    await (typeof window!=='undefined'&&(window as Window&{Capacitor?:{isNativePlatform?:()=>boolean}}).Capacitor?.isNativePlatform?.()===true?(await import('@/lib/mobileTransfer')).copyText(shareUrl):navigator.clipboard.writeText(shareUrl))
    ui.addToast('Profil bağlantısı kopyalandı.', 'success')
  } catch {
    ui.addToast('Bağlantı kopyalanamadı.', 'error')
  }
}

function openSettingsFromMenu() {
  moreMenuOpen.value = false
  emit('open-settings')
}

const hasDraftChanges = computed(() => {
  if (!editing.value || !profile.value) return false
  if (draftBio.value.trim() !== (profile.value.bio || '').trim()) return true
  if (draftAbout.value.trim() !== (profile.value.about || '').trim()) return true
  if (draftAvatarUrl.value !== (profile.value.avatar_url || '')) return true
  if (draftCoverFile.value !== null || draftCoverUrl.value !== (profile.value.cover_url || '')) return true
  if (draftCoverFocalX.value !== (profile.value.cover_focal_x ?? 50) || draftCoverFocalY.value !== (profile.value.cover_focal_y ?? 50)) return true
  if (removedPhotoIds.value.length > 0) return true
  if (draftPhotos.value.some((p) => Boolean(p.file) || Boolean(p.focalDirty))) return true
  return false
})

function clampFocal(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)))
}

function registerBlobUrl(file: File): string {
  const url = URL.createObjectURL(file)
  blobUrls.add(url)
  return url
}

function revokeAllBlobUrls() {
  for (const url of blobUrls) {
    URL.revokeObjectURL(url)
  }
  blobUrls.clear()
}

function closeCropModal() {
  if (cropSourceUrl.value.startsWith('blob:') && !blobUrls.has(cropSourceUrl.value)) {
    URL.revokeObjectURL(cropSourceUrl.value)
  }
  cropSourceUrl.value = ''
  cropModalOpen.value = false
}

function enterEditMode() {
  if (!profile.value?.is_owner) return
  previewAsVisitor.value = false
  moreMenuOpen.value = false
  repositioningCover.value = false
  repositioningPhotoId.value = null
  revokeAllBlobUrls()
  editError.value = ''
  draftBio.value = profile.value.bio || ''
  draftAbout.value = profile.value.about || ''
  draftAvatarUrl.value = profile.value.avatar_url || ''
  draftCoverUrl.value = profile.value.cover_url || ''
  draftCoverFile.value = null
  draftCoverFocalX.value = profile.value.cover_focal_x ?? 50
  draftCoverFocalY.value = profile.value.cover_focal_y ?? 50
  draftPhotos.value = profile.value.photos.map((p) => ({ ...p }))
  removedPhotoIds.value = []
  editing.value = true
}

function cancelEditing() {
  if (savingAll.value) return
  repositioningCover.value = false
  draggingCover.value = false
  repositioningPhotoId.value = null
  draggingPhoto.value = false
  activePhotoStage = null
  closeCropModal()
  editError.value = ''
  draftCoverFile.value = null
  removedPhotoIds.value = []
  revokeAllBlobUrls()
  editing.value = false
}

function triggerAvatarUpload() {
  avatarFileInput.value?.click()
}

function handleAvatarFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || savingAll.value) return
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
    editError.value = 'Profil fotoğrafı en fazla 5 MB boyutunda PNG, JPG, WebP veya GIF olmalıdır.'
    return
  }
  editError.value = ''
  closeCropModal()
  cropSourceUrl.value = URL.createObjectURL(file)
  cropModalOpen.value = true
}

function openAvatarCropForExisting() {
  if (!draftAvatarUrl.value || savingAll.value) return
  closeCropModal()
  cropSourceUrl.value = draftAvatarUrl.value
  cropModalOpen.value = true
}

function handleAvatarCropApply(croppedDataUrl: string) {
  closeCropModal()
  draftAvatarUrl.value = croppedDataUrl
}

function handleCoverFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || savingAll.value) return
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024) {
    editError.value = 'Arka plan fotoğrafı en fazla 10 MB boyutunda PNG, JPG veya WebP olmalıdır.'
    return
  }
  editError.value = ''
  draftCoverFile.value = file
  draftCoverUrl.value = registerBlobUrl(file)
  draftCoverFocalX.value = 50
  draftCoverFocalY.value = 50
}

function removeDraftCover() {
  repositioningCover.value = false
  draggingCover.value = false
  draftCoverFile.value = null
  draftCoverUrl.value = ''
  draftCoverFocalX.value = 50
  draftCoverFocalY.value = 50
}

function startCoverReposition() {
  if (!draftCoverUrl.value) return
  repositioningPhotoId.value = null
  repositioningCover.value = true
}

function centerDraftCover() {
  draftCoverFocalX.value = 50
  draftCoverFocalY.value = 50
}

function startCoverDrag(event: PointerEvent) {
  if (!repositioningCover.value || !coverStage.value) return
  draggingCover.value = true
  coverDragStartX = event.clientX
  coverDragStartY = event.clientY
  coverStartFocalX = draftCoverFocalX.value
  coverStartFocalY = draftCoverFocalY.value
  coverStage.value.setPointerCapture?.(event.pointerId)
}

function moveCoverDrag(event: PointerEvent) {
  if (!draggingCover.value || !coverStage.value) return
  const rect = coverStage.value.getBoundingClientRect()
  draftCoverFocalX.value = clampFocal(coverStartFocalX - ((event.clientX - coverDragStartX) / Math.max(1, rect.width)) * 100)
  draftCoverFocalY.value = clampFocal(coverStartFocalY - ((event.clientY - coverDragStartY) / Math.max(1, rect.height)) * 100)
}

function endCoverDrag(event: PointerEvent) {
  if (!draggingCover.value) return
  draggingCover.value = false
  coverStage.value?.releasePointerCapture?.(event.pointerId)
}

function handleDraftGalleryFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || savingAll.value || draftPhotos.value.length >= 6) return
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024) {
    editError.value = 'Vitrin fotoğrafı en fazla 10 MB boyutunda PNG, JPG veya WebP olmalıdır.'
    return
  }
  editError.value = ''
  draftPhotos.value = [
    ...draftPhotos.value,
    {
      id: `draft-${crypto.randomUUID()}`,
      url: registerBlobUrl(file),
      caption: '',
      position: draftPhotos.value.length,
      focal_x: 50,
      focal_y: 50,
      created_at: '',
      file,
    },
  ]
}

function startPhotoReposition(photoId: string) {
  repositioningCover.value = false
  repositioningPhotoId.value = photoId
}

function centerDraftPhoto(photoId: string) {
  draftPhotos.value = draftPhotos.value.map((photo) =>
    photo.id === photoId ? { ...photo, focal_x: 50, focal_y: 50, focalDirty: photo.file ? false : true } : photo,
  )
}

const selectedDraftPhoto=computed(()=>draftPhotos.value.find(photo=>photo.id===repositioningPhotoId.value))
function setMobilePhotoPosition(axis:'x'|'y',event:Event){
  if(!editing.value||!isOwnerView.value||!repositioningPhotoId.value||savingAll.value)return
  const value=clampFocal(Number((event.target as HTMLInputElement).value))
  if(!Number.isFinite(value))return
  const photoId=repositioningPhotoId.value
  draftPhotos.value=draftPhotos.value.map(photo=>photo.id===photoId?{...photo,[axis==='x'?'focal_x':'focal_y']:value,focalDirty:photo.file?false:true}:photo)
}

function startPhotoDrag(event: PointerEvent, photo: DraftPhoto) {
  if (repositioningPhotoId.value !== photo.id) return
  const target = event.currentTarget as HTMLElement | null
  if (!target) return
  activePhotoStage = target
  draggingPhoto.value = true
  photoDragStartX = event.clientX
  photoDragStartY = event.clientY
  photoStartFocalX = photo.focal_x
  photoStartFocalY = photo.focal_y
  target.setPointerCapture?.(event.pointerId)
}

function movePhotoDrag(event: PointerEvent) {
  const photoId = repositioningPhotoId.value
  if (!draggingPhoto.value || !activePhotoStage || !photoId) return
  const rect = activePhotoStage.getBoundingClientRect()
  const nextX = clampFocal(photoStartFocalX - ((event.clientX - photoDragStartX) / Math.max(1, rect.width)) * 100)
  const nextY = clampFocal(photoStartFocalY - ((event.clientY - photoDragStartY) / Math.max(1, rect.height)) * 100)
  draftPhotos.value = draftPhotos.value.map((photo) =>
    photo.id === photoId ? { ...photo, focal_x: nextX, focal_y: nextY, focalDirty: photo.file ? false : true } : photo,
  )
}

function endPhotoDrag(event: PointerEvent) {
  if (!draggingPhoto.value) return
  draggingPhoto.value = false
  activePhotoStage?.releasePointerCapture?.(event.pointerId)
  activePhotoStage = null
}

function removeDraftGalleryPhoto(photoId: string) {
  if (repositioningPhotoId.value === photoId) {
    repositioningPhotoId.value = null
    draggingPhoto.value = false
  }
  if (!photoId.startsWith('draft-') && !removedPhotoIds.value.includes(photoId)) {
    removedPhotoIds.value = [...removedPhotoIds.value, photoId]
  }
  draftPhotos.value = draftPhotos.value.filter((photo) => photo.id !== photoId)
}

async function saveAllChanges() {
  if (!profile.value?.is_owner || !auth.user?.id || savingAll.value) return
  const uid = auth.user.id
  const stableName = (profile.value.display_name || '').trim() || profile.value.username || 'Kullanıcı'

  savingAll.value = true
  editError.value = ''
  const uploadedPaths: string[] = []
  const oldAvatarUrl = profile.value.avatar_url || ''
  const oldCoverUrl = profile.value.cover_url || ''

  try {
    // 1. Upload new avatar if cropped from file/existing
    let finalAvatarUrl = draftAvatarUrl.value
    if (finalAvatarUrl.startsWith('data:image/')) {
      const uploadedAvatar = await uploadProfileAvatar(finalAvatarUrl, uid)
      uploadedPaths.push(uploadedAvatar.path)
      finalAvatarUrl = uploadedAvatar.url
    }

    // 2. Upload new cover image if selected
    let finalCoverUrl = draftCoverUrl.value
    if (draftCoverFile.value) {
      const uploadedCover = await uploadProfileCoverPhoto(draftCoverFile.value, uid)
      uploadedPaths.push(uploadedCover.path)
      finalCoverUrl = uploadedCover.url
    }

    // 3. Persist showcase metadata (avatar, bio, extended about, cover & focal point)
    const avatarChanged = finalAvatarUrl !== oldAvatarUrl
    const bioChanged = draftBio.value.trim() !== (profile.value.bio || '').trim()
    const aboutChanged = draftAbout.value.trim() !== (profile.value.about || '').trim()
    const coverChanged =
      finalCoverUrl !== oldCoverUrl ||
      draftCoverFocalX.value !== (profile.value.cover_focal_x ?? 50) ||
      draftCoverFocalY.value !== (profile.value.cover_focal_y ?? 50)

    if (avatarChanged) {
      const authResult = await auth.updateProfile(stableName, profile.value.avatar_tone, finalAvatarUrl)
      if (!authResult.success) {
        throw new Error(authResult.message || 'Profil güncellenemedi.')
      }
    }

    if (avatarChanged || bioChanged || aboutChanged || coverChanged) {
      const metaResult = await profileStore.syncProfileMetadata(
        stableName,
        profile.value.avatar_tone,
        draftBio.value.trim(),
        finalAvatarUrl,
        coverChanged ? { url: finalCoverUrl, focalX: draftCoverFocalX.value, focalY: draftCoverFocalY.value } : undefined,
        aboutChanged ? draftAbout.value.trim() : undefined,
      )
      if (!metaResult.success) {
        if (aboutChanged) {
          throw new Error('Detaylı hakkımda alanı için 202612080004_profile_extended_about.sql güncellemesini veritabanında çalıştırman gerekiyor.')
        }
        if (coverChanged) {
          throw new Error('Arka plan fotoğrafı için 202612050001_profile_cover_photo.sql güncellemesini veritabanında çalıştırman gerekiyor.')
        }
        throw new Error('Profil bilgileri kaydedilemedi.')
      }
    }

    // 4. Remove deleted gallery photos
    for (const deletedId of removedPhotoIds.value) {
      const res = await profileStore.deleteProfilePhoto(deletedId)
      if (res.error) throw new Error('Fotoğraf silinemedi.')
      if (res.url) void removeOwnedProfileAvatar(res.url, uid)
    }

    // 5. Save focal points on existing gallery photos
    for (const photo of draftPhotos.value) {
      if (!photo.file && photo.focalDirty) {
        const res = await profileStore.updateProfilePhotoFocalPoint(photo.id, photo.focal_x, photo.focal_y)
        if (!res.photo) throw new Error(res.error || 'Fotoğraf kadrajı kaydedilemedi.')
      }
    }

    // 6. Upload & save newly added gallery photos + custom focal point
    for (const photo of draftPhotos.value) {
      if (photo.file) {
        const uploaded = await uploadProfileGalleryPhoto(photo.file, uid)
        uploadedPaths.push(uploaded.path)
        const added = await profileStore.addProfilePhoto(uploaded.url)
        if (!added.photo) throw new Error(added.error || 'Vitrin fotoğrafı eklenemedi.')
        if (photo.focal_x !== 50 || photo.focal_y !== 50) {
          await profileStore.updateProfilePhotoFocalPoint(added.photo.id, photo.focal_x, photo.focal_y)
        }
      }
    }

    // Clean up replaced storage files
    if (oldAvatarUrl && oldAvatarUrl !== finalAvatarUrl) void removeOwnedProfileAvatar(oldAvatarUrl, uid)
    if (oldCoverUrl && oldCoverUrl !== finalCoverUrl) void removeOwnedProfileAvatar(oldCoverUrl, uid)

    repositioningCover.value = false
    repositioningPhotoId.value = null
    draftCoverFile.value = null
    removedPhotoIds.value = []
    revokeAllBlobUrls()
    editing.value = false
    await loadProfile({ userId: uid }, { force: true })
    ui.addToast('Profil güncellendi.', 'success')
  } catch (err) {
    for (const path of uploadedPaths) {
      await removeUploadedProfileAvatar(path)
    }
    editError.value = (err as Error).message || 'Değişiklikler kaydedilemedi.'
  } finally {
    savingAll.value = false
  }
}

function bentoCellClass(index: number, total: number): string {
  if (total <= 1) return 'col-span-12 row-span-2'
  if (total === 2) return 'col-span-6 row-span-2'
  if (total === 3) return index === 0 ? 'col-span-6 row-span-2' : 'col-span-6 row-span-1'
  if (total === 4) {
    if (index === 0) return 'col-span-5 row-span-2'
    if (index === 1) return 'col-span-3 row-span-1'
    if (index === 2) return 'col-span-4 row-span-1'
    return 'col-span-7 row-span-1'
  }
  if (index === 0) return 'col-span-5 row-span-2'
  if (index === 1) return 'col-span-3 row-span-1'
  if (index === 2) return 'col-span-4 row-span-1'
  if (index === 3) return 'col-span-4 row-span-1'
  return 'col-span-3 row-span-1'
}

function handleBentoPhotoClick(index: number, photo: ProfilePhoto) {
  if (index === 4 && (profile.value?.photos.length || 0) > 5) {
    showAllPhotos.value = true
    return
  }
  openPhoto(photo.url, photo.caption, index)
}

async function loadProfile(target: { userId?: string; username?: string }, options?: { force?: boolean }) {
  const targetId = target.userId || ''
  const targetUsername = target.username ? normalizeUsername(target.username) : ''
  if (!targetId && !targetUsername) {
    profile.value = null
    error.value = 'PROFILE_NOT_FOUND'
    return
  }
  if (!options?.force && profile.value) {
    if (targetUsername && profile.value.username === targetUsername && (!targetId || profile.value.id === targetId)) return
    if (!targetUsername && targetId && profile.value.id === targetId) return
  }
  const generation = ++requestGeneration
  loading.value = true
  error.value = ''
  const result = targetUsername && !targetId
    ? await profileStore.getPublicProfileByUsername(targetUsername)
    : await profileStore.getPublicProfile(targetId)
  if (generation !== requestGeneration) return
  profile.value = result.profile
  error.value = result.error
  loading.value = false
  if (result.profile) {
    emit('resolved', result.profile)
    if (!result.profile.is_owner) {
      void socialStore.load(false, { silent: true })
    }
  }
}

watch(
  () => `${effectiveUserId.value}|${effectiveUsername.value}`,
  () => {
    const targetId = effectiveUserId.value
    const targetUsername = effectiveUsername.value
    const alreadyLoaded = Boolean(
      profile.value &&
      ((targetUsername && profile.value.username === targetUsername && (!targetId || profile.value.id === targetId)) ||
        (!targetUsername && targetId && profile.value.id === targetId)),
    )
    if (!alreadyLoaded) {
      cancelEditing()
      previewAsVisitor.value = false
      showAllPhotos.value = false
      aboutExpanded.value = false
      moreMenuOpen.value = false
    }
    if (targetId || targetUsername) void loadProfile({ userId: targetId, username: targetUsername })
  },
  { immediate: true },
)

async function toggleStar() {
  if (!profile.value) return
  if (previewAsVisitor.value) {
    ui.addToast('Önizleme modundasın — ziyaretçiler profilini yıldızlayabilir.', 'info')
    return
  }
  if (profile.value.is_owner || starBusy.value) return
  starBusy.value = true
  try {
    const res = await profileStore.toggleProfileStar(profile.value.id)
    if (res.success && profile.value) {
      profile.value = {
        ...profile.value,
        is_starred: res.is_starred,
        star_count: res.star_count,
      }
    } else if (res.error) {
      ui.addToast('İşlem tamamlanamadı.', 'error')
    }
  } finally {
    starBusy.value = false
  }
}

async function handleConnectionAction() {
  if (!profile.value) return
  if (previewAsVisitor.value) {
    ui.addToast('Önizleme modundasın — ziyaretçiler buradan bağlantı isteği gönderebilir.', 'info')
    return
  }
  if (profile.value.is_owner || connectBusy.value) return
  connectBusy.value = true
  try {
    if (connectionState.value === 'incoming' && incomingConnection.value) {
      const res = await socialStore.respondInvitation(incomingConnection.value.id, 'accept')
      if (res.success) ui.addToast('Bağlantı kabul edildi.', 'success')
      else ui.addToast('Bağlantı isteği kabul edilemedi.', 'error')
    } else if (connectionState.value === 'outgoing' && outgoingConnection.value) {
      const res = await socialStore.revokeInvitation(outgoingConnection.value.id)
      if (res.success) ui.addToast('Bağlantı isteği geri çekildi.', 'info')
      else ui.addToast('İstek geri çekilemedi.', 'error')
    } else if (connectionState.value === 'none') {
      const res = await socialStore.sendConnectionRequest(profile.value.id)
      if (res.success) ui.addToast('Bağlantı isteği gönderildi.', 'success')
      else if (res.code === 'ALREADY_CONNECTED') await socialStore.load(true, { silent: true })
      else ui.addToast('Bağlantı isteği gönderilemedi.', 'error')
    }
  } finally {
    connectBusy.value = false
  }
}

async function startDirectMessage() {
  if (!profile.value) return
  if (previewAsVisitor.value) {
    ui.addToast('Önizleme modundasın — ziyaretçiler doğrudan sohbet başlatabilir.', 'info')
    return
  }
  if (profile.value.is_owner || messagingBusy.value) return
  messagingBusy.value = true
  try {
    const res = await chatStore.openDirectMessage(profile.value.id)
    if (res.success) emit('open-chat')
    else ui.addToast('Sohbet başlatılamadı.', 'error')
  } finally {
    messagingBusy.value = false
  }
}

function previewAvatar() {
  if (!profile.value?.avatar_url) return
  openProfilePhotoPreview({ url: profile.value.avatar_url, name: profile.value.display_name, subtitle: profile.value.username ? `@${profile.value.username}` : '' })
}

function openPhoto(url: string, caption: string, index?: number) {
  if (!profile.value) return
  const galleryItems = displayedPhotos.value.map((p) => ({
    id: p.id,
    url: p.url,
    subtitle: p.caption || '',
  }))
  const resolvedIndex = typeof index === 'number' ? index : Math.max(0, galleryItems.findIndex((p) => p.url === url))
  openProfilePhotoPreview({
    url,
    name: profile.value.display_name,
    subtitle: caption,
    fit: 'contain',
    items: galleryItems,
    index: resolvedIndex,
    photoOwnerId: profile.value.id,
    authorAvatarUrl: profile.value.avatar_url,
    authorAvatarTone: profile.value.avatar_tone,
    authorUsername: profile.value.username,
  })
}

function openAuthor(userId: string, username?: string | null) {
  if (userId === profile.value?.id) return
  emit('open-profile', userId, username)
}

function canDelete(reference: ProfileReference) {
  return isOwnerView.value || reference.author_id === auth.user?.id
}

async function removeReference(referenceId: string) {
  if (!profile.value || saving.value) return
  saving.value = true
  const result = await profileStore.deleteProfileReference(referenceId)
  saving.value = false
  if (result.success) await loadProfile({ userId: profile.value.id }, { force: true })
}

function handlePreviewEscape(event: KeyboardEvent) {
  if (event.key === 'Escape' && previewAsVisitor.value && !document.querySelector('[data-profile-photo-lightbox]')) {
    previewAsVisitor.value = false
  }
}

function handleProfileMobileBack(event:Event){
  if(!mobileProfile.value||event.defaultPrevented||!profileRoot.value?.isConnected)return
  if(document.querySelector('[data-profile-photo-lightbox]'))return
  if(cropModalOpen.value){event.preventDefault();closeCropModal();return}
  if(moreMenuOpen.value){event.preventDefault();moreMenuOpen.value=false;return}
  if(previewAsVisitor.value){event.preventDefault();previewAsVisitor.value=false;return}
  if(repositioningCover.value||repositioningPhotoId.value){event.preventDefault();repositioningCover.value=false;repositioningPhotoId.value=null;return}
  if(editing.value){
    event.preventDefault()
    if(savingAll.value)return
    if(!hasDraftChanges.value)cancelEditing()
    else ui.addToast('Düzenlemeleri kaydedebilir veya Vazgeç ile kapatabilirsin.','info')
  }
}
onMounted(() => {
  mobileProfile.value=Boolean(profileRoot.value?.closest('[data-mobile-app]'))
  if (typeof window !== 'undefined') {
    window.addEventListener('pomodolist:mobile-back',handleProfileMobileBack)
    window.addEventListener('keydown', handlePreviewEscape)
  }
})

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', handlePreviewEscape)
    window.removeEventListener('pomodolist:mobile-back',handleProfileMobileBack)
  }
  closeCropModal()
  revokeAllBlobUrls()
})
</script>

<style>
[data-mobile-app] .profile-page :is(button,label:has(input[type=file])){min-height:44px}
[data-mobile-app] .profile-page :is(button,input,textarea):focus-visible{outline:2px solid hsl(var(--primary));outline-offset:2px}
[data-mobile-app] .profile-page :is(input:not([type=file]):not([type=range]),textarea){font-size:16px;min-height:44px}
[data-mobile-app] .profile-page h1{white-space:normal;overflow-wrap:anywhere}
[data-mobile-app] .profile-page [data-profile-avatar-actions]{position:static;border-radius:12px;background:hsl(var(--card));opacity:1;backdrop-filter:none;padding:4px;flex-direction:row;flex-wrap:wrap}
[data-mobile-app] .profile-page [data-profile-avatar-actions] button{min-width:44px;min-height:44px;background:hsl(var(--muted));color:hsl(var(--foreground))}
[data-mobile-app] .profile-page [data-profile-avatar-actions] button[aria-label="Fotoğrafı kaldır"]{color:hsl(var(--destructive))}
[data-mobile-app] .profile-page [data-profile-gallery-editing=true]{display:grid;height:auto;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:auto;gap:8px}
[data-mobile-app] .profile-page [data-profile-gallery-editing=true]>div{grid-column:auto!important;grid-row:auto!important;aspect-ratio:4/3}
[data-mobile-app] .profile-page [data-profile-gallery-editing=true] button{opacity:1;min-width:44px}
[data-mobile-app] .profile-page .mobile-profile-position{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:12px;margin:6px 0;border:1px solid hsl(var(--border));border-radius:12px;font-size:12px;color:hsl(var(--muted-foreground));background:hsl(var(--card))}
[data-mobile-app] .profile-page .mobile-profile-position label{display:flex;flex-direction:column;min-width:0}
[data-mobile-app] .profile-page .mobile-profile-position input{min-height:44px;width:100%;accent-color:hsl(var(--primary))}
[data-mobile-app] .profile-page [data-mobile-cover-position]+div>div:first-child{margin-top:0}
[data-mobile-app] .profile-page .mobile-profile-gallery [class*="group-hover:opacity-100"]{opacity:1}
</style>

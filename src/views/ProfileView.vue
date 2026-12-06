<template>
  <div class="profile-page page-width-transition mx-auto w-full min-w-0 max-w-6xl space-y-4 pb-8">
    <!-- Top Bar aligned beside top-right Notification & Profile Menu -->
    <header
      class="flex min-h-10 flex-wrap items-center justify-between gap-2.5"
      :class="{ 'sm:pr-[116px]': !dockedHeader }"
    >
      <div class="flex items-center gap-2">
        <button
          v-if="canGoBack && !editing"
          type="button"
          class="inline-flex h-9 items-center gap-1.5 rounded-full border border-border/65 bg-card/90 px-4 text-xs font-medium text-foreground shadow-2xs backdrop-blur-md transition-colors hover:bg-muted/70"
          @click="emit('back')"
        >
          <ArrowLeft class="h-3.5 w-3.5" />
          <span>Geri dön</span>
        </button>
        <span
          v-else-if="editing"
          class="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary/10 px-3.5 text-xs font-semibold text-primary"
        >
          <Pencil class="h-3.5 w-3.5" />
          <span>Düzenleme modu</span>
        </span>
      </div>

      <div v-if="profile?.is_owner" class="flex flex-wrap items-center gap-2">
        <template v-if="editing">
          <button
            type="button"
            class="inline-flex h-9 items-center gap-1.5 rounded-full border border-border/65 bg-card/90 px-4 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-muted/70 disabled:opacity-50"
            :disabled="savingAll"
            @click="cancelEditing"
          >
            <X class="h-3.5 w-3.5" />
            <span>Vazgeç</span>
          </button>
          <button
            type="button"
            data-profile-save-all
            class="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:opacity-45"
            :disabled="savingAll || !hasDraftChanges || !draftName.trim()"
            @click="saveAllChanges"
          >
            <Loader2 v-if="savingAll" class="h-3.5 w-3.5 animate-spin" />
            <Check v-else class="h-3.5 w-3.5" />
            <span>{{ savingAll ? 'Kaydediliyor…' : 'Kaydet' }}</span>
          </button>
        </template>
        <template v-else>
          <button
            type="button"
            data-profile-edit-toggle
            class="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
            @click="enterEditMode"
          >
            <Pencil class="h-3.5 w-3.5" />
            <span>Profili düzenle</span>
          </button>
          <button
            type="button"
            data-profile-open-settings
            class="inline-flex h-9 items-center gap-1.5 rounded-full border border-border/65 bg-card/90 px-4 text-xs font-medium text-foreground shadow-2xs backdrop-blur-md transition-colors hover:bg-muted/70"
            @click="emit('open-settings')"
          >
            <SlidersHorizontal class="h-3.5 w-3.5 text-muted-foreground" />
            <span>{{ t('app.settings') }}</span>
          </button>
        </template>
      </div>
    </header>

    <div v-if="loading" class="flex min-h-80 items-center justify-center rounded-[24px] border border-border/60 bg-card/80">
      <Loader2 class="h-5 w-5 animate-spin text-muted-foreground" />
    </div>

    <div
      v-else-if="error || !profile"
      class="flex min-h-80 flex-col items-center justify-center gap-2.5 rounded-[24px] border border-border/60 bg-card/80 p-8 text-center"
    >
      <p class="text-sm font-semibold text-foreground">Bu profil görüntülenemiyor.</p>
      <p class="max-w-sm text-xs text-muted-foreground">Profil gizli olabilir veya kullanıcıyla aranızda bir engelleme bulunabilir.</p>
      <button
        v-if="canGoBack"
        type="button"
        class="mt-2 inline-flex h-9 items-center gap-1.5 rounded-full border border-border/65 bg-card px-4 text-xs font-medium text-foreground hover:bg-muted/60"
        @click="emit('back')"
      >
        <ArrowLeft class="h-3.5 w-3.5" />
        <span>Geri dön</span>
      </button>
    </div>

    <template v-else>
      <p v-if="editError" role="alert" class="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs font-medium text-destructive">
        {{ editError }}
      </p>

      <!-- Hero Profile Card -->
      <section class="overflow-hidden rounded-[24px] border border-border/60 bg-card/90 shadow-sm backdrop-blur-xl">
        <!-- Cover Banner (Custom image or theme-adaptive horizon + inline edit overlay) -->
        <div
          class="group/cover relative h-28 w-full overflow-hidden sm:h-36"
          :class="!displayedCoverUrl ? bannerToneClasses[profile.avatar_tone] : 'bg-muted'"
        >
          <img
            v-if="displayedCoverUrl"
            :src="displayedCoverUrl"
            :alt="`${displayedName} kapak fotoğrafı`"
            class="h-full w-full object-cover transition-transform duration-300"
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

          <!-- Cover Edit Overlay (Edit Mode Only) -->
          <template v-if="editing">
            <label
              v-if="!draftCoverUrl"
              class="absolute inset-0 flex cursor-pointer items-center justify-center bg-black/15 backdrop-blur-[1px] transition-colors hover:bg-black/25"
            >
              <span class="inline-flex items-center gap-2 rounded-full bg-background/85 px-4 py-2 text-xs font-semibold text-foreground shadow-sm ring-1 ring-border/60 backdrop-blur-md">
                <Camera class="h-4 w-4 text-primary" />
                <span>Arka plan fotoğrafı ekle</span>
              </span>
              <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" @change="handleCoverFile" />
            </label>

            <div
              v-else
              class="absolute right-3 top-3 flex flex-wrap items-center gap-1.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover/cover:opacity-100 sm:focus-within:opacity-100"
            >
              <label class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-black/60 px-3 text-[11px] font-medium text-white backdrop-blur-md transition-colors hover:bg-black/75">
                <Camera class="h-3.5 w-3.5" />
                <span>Değiştir</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" @change="handleCoverFile" />
              </label>
              <button
                type="button"
                class="inline-flex h-8 items-center gap-1.5 rounded-full bg-black/60 px-3 text-[11px] font-medium text-white backdrop-blur-md transition-colors hover:bg-black/75"
                @click="openCoverPositionDialog"
              >
                <Crop class="h-3.5 w-3.5" />
                <span>Kadrajla</span>
              </button>
              <button
                type="button"
                class="inline-flex h-8 items-center gap-1 rounded-full bg-black/60 px-2.5 text-[11px] font-medium text-white backdrop-blur-md transition-colors hover:bg-rose-600/90"
                @click="removeDraftCover"
              >
                <Trash2 class="h-3.5 w-3.5" />
                <span>Kaldır</span>
              </button>
            </div>
          </template>
        </div>

        <div class="px-5 pb-5 sm:px-7 sm:pb-6">
          <div class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <!-- Left Identity Cluster -->
            <div class="flex flex-1 flex-col gap-3.5 sm:flex-row sm:items-end sm:gap-5 min-w-0">
              <div class="group/avatar relative -mt-12 shrink-0 self-start sm:-mt-14">
                <button
                  type="button"
                  class="flex h-24 w-24 items-center justify-center overflow-hidden rounded-[22px] text-2xl font-bold ring-[5px] ring-card shadow-md transition-transform sm:h-28 sm:w-28"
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

                <!-- Inline Avatar Hover Controls in Edit Mode -->
                <div
                  v-if="editing"
                  class="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-[22px] bg-black/55 p-1.5 opacity-100 backdrop-blur-[1px] transition-opacity sm:opacity-0 sm:group-hover/avatar:opacity-100 sm:focus-within:opacity-100"
                >
                  <button
                    type="button"
                    class="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-white/20 px-2 py-1 text-[10px] font-semibold text-white hover:bg-white/30"
                    @click="triggerAvatarUpload"
                  >
                    <Camera class="h-3 w-3" />
                    <span>{{ draftAvatarUrl ? 'Değiştir' : 'Ekle' }}</span>
                  </button>
                  <div v-if="draftAvatarUrl" class="flex w-full gap-1">
                    <button
                      type="button"
                      class="inline-flex flex-1 items-center justify-center rounded-lg bg-white/20 py-1 text-[10px] font-semibold text-white hover:bg-white/30"
                      title="Kadrajla"
                      @click="openAvatarCropForExisting"
                    >
                      <Crop class="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      class="inline-flex flex-1 items-center justify-center rounded-lg bg-rose-500/80 py-1 text-[10px] font-semibold text-white hover:bg-rose-600"
                      title="Fotoğrafı kaldır"
                      @click="draftAvatarUrl = ''"
                    >
                      <Trash2 class="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <span
                  v-else
                  class="absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full border-[3px] border-card shadow-2xs transition-colors"
                  :class="isUserOnline ? 'bg-emerald-500' : 'bg-amber-400'"
                  :title="isUserOnline ? 'Çevrimiçi' : 'Çevrimdışı'"
                />
              </div>

              <!-- View vs In-Place Edit Fields -->
              <div class="min-w-0 flex-1 pb-0.5">
                <template v-if="editing">
                  <div class="flex flex-wrap items-center gap-2">
                    <input
                      v-model="draftName"
                      type="text"
                      maxlength="80"
                      aria-label="Görünen ad"
                      placeholder="Adınız…"
                      class="h-9 min-w-[180px] max-w-xs flex-1 rounded-xl border border-border/75 bg-background/70 px-3 text-base font-bold text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/15"
                    />
                    <div class="flex h-9 items-center rounded-xl border border-border/75 bg-background/70 px-2.5 font-mono text-xs text-foreground focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15">
                      <span class="text-muted-foreground">@</span>
                      <input
                        v-model="draftUsername"
                        type="text"
                        maxlength="24"
                        aria-label="Kullanıcı adı"
                        placeholder="kullanici_adi"
                        :disabled="profileStore.isUsernameInCooldown && Boolean(profile.username)"
                        class="w-32 bg-transparent pl-0.5 text-xs outline-none disabled:opacity-60"
                      />
                    </div>
                  </div>
                  <div class="mt-2 flex items-start gap-2">
                    <textarea
                      v-model="draftBio"
                      rows="2"
                      maxlength="160"
                      aria-label="Kendini tanıt"
                      placeholder="İlgi alanların, çalışma biçimin veya burada ne aradığın…"
                      class="w-full max-w-2xl resize-none rounded-xl border border-border/75 bg-background/70 px-3 py-2 text-xs leading-relaxed text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/15"
                    />
                    <span class="shrink-0 pt-2 text-[10px] tabular-nums text-muted-foreground">{{ draftBio.length }}/160</span>
                  </div>
                </template>
                <template v-else>
                  <div class="flex flex-wrap items-center gap-2">
                    <h1 class="truncate text-xl font-bold tracking-tight text-foreground sm:text-2xl">{{ profile.display_name }}</h1>
                    <span v-if="profile.is_owner" class="rounded-full bg-primary/12 px-2.5 py-0.5 text-[11px] font-semibold text-primary">Sen</span>
                  </div>
                  <p v-if="profile.username" class="mt-0.5 font-mono text-xs text-muted-foreground sm:text-[13px]">@{{ profile.username }}</p>
                  <p class="mt-2 max-w-2xl whitespace-pre-line text-xs leading-relaxed sm:text-[13px]" :class="profile.bio ? 'text-foreground/85' : 'text-muted-foreground'">
                    {{ profile.bio || (profile.is_owner ? 'Kendini birkaç cümleyle tanıtabilirsin — Profilinde seni ve ilgi alanlarını yansıtan kısa bir açıklama paylaş.' : 'Henüz bir tanıtım yazısı eklenmemiş.') }}
                  </p>
                </template>
              </div>
            </div>

            <!-- Right Stat Tiles & Visitor Actions -->
            <div class="flex flex-wrap items-center gap-2.5 lg:shrink-0 lg:justify-end">
              <div class="flex items-center gap-2.5 rounded-2xl border border-border/55 bg-background/65 px-3.5 py-2.5 shadow-2xs">
                <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <ImageIcon class="h-4 w-4" />
                </span>
                <div>
                  <p class="text-sm font-bold leading-none tabular-nums text-foreground">{{ displayedPhotos.length }}/6</p>
                  <p class="mt-1 text-[11px] leading-none text-muted-foreground">Fotoğraf</p>
                </div>
              </div>

              <div class="flex items-center gap-2.5 rounded-2xl border border-border/55 bg-background/65 px-3.5 py-2.5 shadow-2xs">
                <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Users class="h-4 w-4" />
                </span>
                <div>
                  <p class="text-sm font-bold leading-none tabular-nums text-foreground">{{ profile.references.length }}</p>
                  <p class="mt-1 text-[11px] leading-none text-muted-foreground">Referans</p>
                </div>
              </div>

              <template v-if="!profile.is_owner">
                <button
                  type="button"
                  data-profile-message
                  :disabled="messagingBusy"
                  class="inline-flex h-11 items-center gap-1.5 rounded-2xl bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:opacity-50"
                  @click="startDirectMessage"
                >
                  <Loader2 v-if="messagingBusy" class="h-3.5 w-3.5 animate-spin" />
                  <MessageSquare v-else class="h-3.5 w-3.5" />
                  <span>Mesaj gönder</span>
                </button>
                <button
                  type="button"
                  class="inline-flex h-11 items-center gap-1.5 rounded-2xl border border-border/65 bg-background/70 px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted/60"
                  @click="referenceEditorOpen = !referenceEditorOpen"
                >
                  <Quote class="h-3.5 w-3.5 text-muted-foreground" />
                  <span>{{ myReference ? 'Referansımı düzenle' : 'Referans bırak' }}</span>
                </button>
              </template>
            </div>
          </div>
        </div>
      </section>

      <!-- 2-Column Low-Scroll Bento Showcase (Same structure in View & Edit Modes) -->
      <div class="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
        <!-- Left Bento Card: Photos -->
        <section class="flex flex-col rounded-[24px] border border-border/60 bg-card/90 p-5 shadow-sm sm:p-6 lg:col-span-7">
          <header class="mb-4 flex items-center justify-between gap-3">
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
                class="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-border/60 bg-background/70 px-3 text-[11px] font-medium text-foreground transition-colors hover:bg-muted/60"
              >
                <Camera class="h-3 w-3 text-primary" />
                <span>Fotoğraf ekle</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" @change="handleDraftGalleryFile" />
              </label>

              <button
                v-if="displayedPhotos.length > 5 && !editing"
                type="button"
                class="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-border/60 bg-background/70 px-3 text-[11px] font-medium text-foreground transition-colors hover:bg-muted/60"
                @click="showAllPhotos = !showAllPhotos"
              >
                <span>{{ showAllPhotos ? 'Özet görünüm' : 'Tümünü gör' }}</span>
                <ArrowRight class="h-3 w-3" />
              </button>
            </div>
          </header>

          <!-- Empty Photos State -->
          <div
            v-if="!displayedPhotos.length"
            class="flex flex-1 min-h-[260px] flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-border/60 bg-background/30 px-4 py-8 text-center"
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
                {{ profile.is_owner ? 'Profili düzenle butonundan vitrinine en fazla 6 fotoğraf ekleyebilirsin.' : 'Kullanıcı henüz profil vitrinine fotoğraf eklemedi.' }}
              </p>
            </template>
          </div>

          <!-- Expanded Grid (Show All or Edit Mode with 6 photos) -->
          <div v-else-if="showAllPhotos || (editing && displayedPhotos.length > 5)" class="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div
              v-for="photo in displayedPhotos"
              :key="photo.id"
              class="group relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted ring-1 ring-border/40"
            >
              <button type="button" class="h-full w-full" @click="editing ? openGalleryPosition(photo) : openPhoto(photo.url, photo.caption)">
                <img
                  :src="photo.url"
                  :alt="photo.caption || displayedName"
                  class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  :style="{ objectPosition: `${photo.focal_x}% ${photo.focal_y}%` }"
                />
              </button>
              <template v-if="editing">
                <button
                  type="button"
                  class="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-medium text-white backdrop-blur-sm transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100 hover:bg-black/75"
                  @click="openGalleryPosition(photo)"
                >
                  <Crop class="h-3 w-3" /> Kadraj
                </button>
                <button
                  type="button"
                  class="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white backdrop-blur-sm transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100 hover:bg-rose-600/90"
                  aria-label="Fotoğrafı kaldır"
                  @click="removeDraftGalleryPhoto(photo.id)"
                >
                  <X class="h-3.5 w-3.5" />
                </button>
              </template>
              <span v-else-if="photo.caption" class="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-2.5 pb-2 pt-6 text-left text-[11px] text-white">{{ photo.caption }}</span>
            </div>
          </div>

          <!-- Compact Reference Bento Mosaic -->
          <div v-else class="grid h-[280px] grid-cols-12 grid-rows-2 gap-2.5 sm:h-[330px]">
            <div
              v-for="(photo, index) in bentoPhotos"
              :key="photo.id"
              class="group relative overflow-hidden rounded-2xl bg-muted ring-1 ring-border/40"
              :class="bentoCellClass(index, bentoPhotos.length)"
            >
              <button
                type="button"
                class="h-full w-full"
                @click="editing ? openGalleryPosition(photo) : handleBentoPhotoClick(index, photo)"
              >
                <img
                  :src="photo.url"
                  :alt="photo.caption || displayedName"
                  class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  :style="{ objectPosition: `${photo.focal_x}% ${photo.focal_y}%` }"
                />
              </button>

              <template v-if="editing">
                <button
                  type="button"
                  class="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-medium text-white backdrop-blur-sm transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100 hover:bg-black/75"
                  @click="openGalleryPosition(photo)"
                >
                  <Crop class="h-3 w-3" /> Kadraj
                </button>
                <button
                  type="button"
                  class="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white backdrop-blur-sm transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100 hover:bg-rose-600/90"
                  aria-label="Fotoğrafı kaldır"
                  @click="removeDraftGalleryPhoto(photo.id)"
                >
                  <X class="h-3.5 w-3.5" />
                </button>
              </template>
              <template v-else>
                <span
                  v-if="index === 4 && displayedPhotos.length > 5"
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
        </section>

        <!-- Right Bento Card: References -->
        <section class="relative flex flex-col overflow-hidden rounded-[24px] border border-border/60 bg-card/90 p-5 shadow-sm sm:p-6 lg:col-span-5">
          <header class="mb-4 flex items-center justify-between gap-3">
            <div class="flex min-w-0 items-center gap-3">
              <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <ShieldCheck class="h-4 w-4" />
              </span>
              <div class="min-w-0">
                <h2 class="text-sm font-semibold text-foreground">Referanslar</h2>
                <p class="truncate text-[11px] text-muted-foreground">Birlikte çalışmış veya odalarda tanışmış kullanıcıların notları</p>
              </div>
            </div>
            <button
              v-if="!profile.is_owner && !referenceEditorOpen && profile.references.length"
              type="button"
              class="shrink-0 rounded-full border border-border/60 bg-background/70 px-3 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted/60"
              @click="referenceEditorOpen = true"
            >
              {{ myReference ? 'Düzenle' : 'Ekle' }}
            </button>
          </header>

          <form v-if="referenceEditorOpen && !profile.is_owner" class="mb-4 rounded-2xl border border-border/55 bg-background/50 p-3.5" @submit.prevent="saveReference">
            <textarea
              v-model="referenceDraft"
              rows="3"
              maxlength="500"
              class="w-full resize-y bg-transparent text-xs leading-relaxed outline-none placeholder:text-muted-foreground/60 sm:text-sm"
              placeholder="Bu kullanıcıyla deneyimini samimi ve faydalı bir şekilde paylaş…"
            />
            <p v-if="actionError" class="mt-2 text-xs text-destructive">{{ actionError }}</p>
            <div class="mt-2 flex items-center justify-between gap-3">
              <span class="text-[10px] text-muted-foreground">En az 20 karakter · {{ referenceDraft.trim().length }}/500</span>
              <div class="flex items-center gap-2">
                <button type="button" class="rounded-lg px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground" @click="referenceEditorOpen = false">Vazgeç</button>
                <button type="submit" :disabled="saving || referenceDraft.trim().length < 20" class="rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-45">
                  {{ saving ? 'Kaydediliyor…' : 'Kaydet' }}
                </button>
              </div>
            </div>
          </form>

          <!-- References Feed -->
          <div v-if="profile.references.length" class="flex-1 space-y-2.5 overflow-y-auto pr-1 lg:max-h-[330px]">
            <article v-for="reference in profile.references" :key="reference.id" class="rounded-2xl border border-border/50 bg-background/45 p-3.5">
              <div class="flex items-start gap-3">
                <button
                  type="button"
                  class="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full text-[10px] font-bold transition-transform hover:scale-105"
                  :class="reference.author.avatar_url ? 'bg-muted' : avatarClasses[reference.author.avatar_tone]"
                  @click="openAuthor(reference.author_id)"
                >
                  <img v-if="reference.author.avatar_url" :src="reference.author.avatar_url" :alt="reference.author.display_name" class="h-full w-full object-cover" />
                  <span v-else>{{ accountInitials(reference.author.display_name) }}</span>
                </button>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center justify-between gap-2">
                    <button type="button" class="truncate text-left text-xs font-semibold hover:text-primary" @click="openAuthor(reference.author_id)">{{ reference.author.display_name }}</button>
                    <button v-if="canDelete(reference)" type="button" class="text-[11px] text-muted-foreground hover:text-destructive" @click="removeReference(reference.id)">Kaldır</button>
                  </div>
                  <p v-if="reference.author.username" class="font-mono text-[10px] text-muted-foreground">@{{ reference.author.username }}</p>
                  <p class="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-foreground/85">{{ reference.body }}</p>
                </div>
              </div>
            </article>
          </div>

          <!-- Empty Reference Card Illustration -->
          <div
            v-else-if="!referenceEditorOpen"
            class="flex flex-1 min-h-[260px] flex-col items-center justify-center px-4 py-6 text-center"
          >
            <div class="mb-4 w-36 text-primary" aria-hidden="true">
              <svg viewBox="0 0 180 110" class="h-auto w-full">
                <rect x="26" y="24" width="126" height="68" rx="14" transform="rotate(-6 89 58)" fill="currentColor" opacity="0.12" />
                <rect x="24" y="20" width="128" height="68" rx="14" fill="currentColor" opacity="0.18" />
                <circle cx="48" cy="46" r="11" fill="currentColor" opacity="0.5" />
                <rect x="68" y="39" width="60" height="7" rx="3.5" fill="currentColor" opacity="0.45" />
                <rect x="68" y="51" width="42" height="5" rx="2.5" fill="currentColor" opacity="0.28" />
                <g transform="translate(40 67)" fill="currentColor" opacity="0.65">
                  <path d="M6 0l1.8 3.6 4 .6-2.9 2.8.7 4L6 9.1 2.4 11l.7-4L.2 4.2l4-.6z" />
                  <path d="M22 0l1.8 3.6 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4-2.9-2.8 4-.6z" />
                  <path d="M38 0l1.8 3.6 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4-2.9-2.8 4-.6z" />
                  <path d="M54 0l1.8 3.6 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4-2.9-2.8 4-.6z" />
                  <path d="M70 0l1.8 3.6 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4-2.9-2.8 4-.6z" />
                </g>
                <path d="M148 16l4-7M156 23l8-3M142 12l1-7" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" opacity="0.6" />
              </svg>
            </div>
            <p class="text-sm font-semibold text-foreground">Henüz referans bırakılmamış</p>
            <p class="mt-1.5 max-w-[260px] text-xs leading-relaxed text-muted-foreground">
              {{ profile.is_owner ? 'Seninle etkileşimde bulunan kişiler burada referanslarını paylaşabilir.' : 'Bu kullanıcıyla çalıştıysan ilk referansı sen bırakabilirsin.' }}
            </p>
            <button
              v-if="!profile.is_owner"
              type="button"
              class="mt-3.5 inline-flex h-8 items-center gap-1.5 rounded-full border border-border/65 bg-background/70 px-3.5 text-xs font-semibold text-foreground hover:bg-muted/60"
              @click="referenceEditorOpen = true"
            >
              <Quote class="h-3 w-3" />
              <span>Referans bırak</span>
            </button>
          </div>
        </section>
      </div>
    </template>

    <!-- Modals for Avatar Cropping & Cover/Photo Focal Point Framing -->
    <AvatarCropDialog
      :open="cropModalOpen"
      :image-src="cropSourceUrl"
      @apply="handleAvatarCropApply"
      @cancel="closeCropModal"
    />

    <ProfilePhotoPositionDialog
      :open="Boolean(positionTarget)"
      :photo="positionTarget"
      :aspect-class="positionMode === 'cover' ? 'aspect-[16/5]' : 'aspect-[4/3]'"
      :title="positionMode === 'cover' ? 'Arka plan kadrajını ayarla' : 'Fotoğraf görünümünü ayarla'"
      :subtitle="positionMode === 'cover' ? 'Arka plan görselini sürükleyerek üst alanda görünecek kısmını seç.' : undefined"
      @save="applyDraftPosition"
      @cancel="positionTarget = null"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ArrowLeft, ArrowRight, Camera, Check, Crop, ImageIcon, Loader2, MessageSquare, Pencil, Quote, ShieldCheck, SlidersHorizontal, Trash2, Users, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import AvatarCropDialog from '@/components/ui/AvatarCropDialog.vue'
import ProfilePhotoPositionDialog from '@/components/ui/ProfilePhotoPositionDialog.vue'
import { useAuthStore } from '@/stores/auth'
import { useChatStore } from '@/stores/chat'
import { usePresenceStore } from '@/stores/presence'
import { useProfileStore, type ProfilePhoto, type ProfileReference, type PublicProfile } from '@/stores/profile'
import { useUIStore } from '@/stores/ui'
import { accountInitials, avatarClasses, openProfilePhotoPreview, type AvatarTone } from '@/lib/accountProfile'
import { removeOwnedProfileAvatar, removeUploadedProfileAvatar, uploadProfileAvatar, uploadProfileCoverPhoto, uploadProfileGalleryPhoto } from '@/lib/profileAvatars'
import { normalizeUsername, validateUsername } from '@/lib/username'

interface DraftPhoto extends ProfilePhoto {
  file?: File
  focalDirty?: boolean
}

const props = withDefaults(defineProps<{ userId?: string | null; canGoBack?: boolean; dockedHeader?: boolean }>(), { userId: null, canGoBack: true, dockedHeader: false })
const emit = defineEmits<{ back: []; 'open-settings': []; 'open-chat': []; 'open-profile': [userId: string]; logout: [scope: 'local' | 'global'] }>()

const auth = useAuthStore()
const chatStore = useChatStore()
const presenceStore = usePresenceStore()
const profileStore = useProfileStore()
const ui = useUIStore()
const { t } = useI18n()

const bannerToneClasses: Record<AvatarTone, string> = {
  slate: 'bg-gradient-to-br from-slate-500/20 via-primary/10 to-muted/50',
  indigo: 'bg-gradient-to-br from-indigo-500/25 via-primary/15 to-muted/50',
  emerald: 'bg-gradient-to-br from-emerald-500/25 via-primary/15 to-muted/50',
  amber: 'bg-gradient-to-br from-amber-500/25 via-primary/15 to-muted/50',
  rose: 'bg-gradient-to-br from-rose-500/25 via-primary/15 to-muted/50',
}

const loading = ref(false)
const saving = ref(false)
const savingAll = ref(false)
const messagingBusy = ref(false)
const editing = ref(false)
const showAllPhotos = ref(false)
const error = ref('')
const editError = ref('')
const actionError = ref('')
const profile = ref<PublicProfile | null>(null)
const referenceEditorOpen = ref(false)
const referenceDraft = ref('')
let requestGeneration = 0

// Single-Save WYSIWYG Draft State
const draftName = ref('')
const draftUsername = ref('')
const draftBio = ref('')
const draftAvatarUrl = ref('')
const draftCoverUrl = ref('')
const draftCoverFile = ref<File | null>(null)
const draftCoverFocalX = ref(50)
const draftCoverFocalY = ref(50)
const draftPhotos = ref<DraftPhoto[]>([])
const removedPhotoIds = ref<string[]>([])

const avatarFileInput = ref<HTMLInputElement | null>(null)
const cropModalOpen = ref(false)
const cropSourceUrl = ref('')
const positionMode = ref<'cover' | 'photo'>('photo')
const positionTarget = ref<DraftPhoto | null>(null)
const blobUrls = new Set<string>()

const effectiveUserId = computed(() => props.userId || auth.user?.id || '')
const isUserOnline = computed(() => Boolean(profile.value?.id && presenceStore.isOnline(profile.value.id)))
const myReference = computed(() => profile.value?.references.find((item) => item.author_id === auth.user?.id) || null)

const displayedName = computed(() => (editing.value ? draftName.value.trim() : profile.value?.display_name || ''))
const displayedAvatarUrl = computed(() => (editing.value ? draftAvatarUrl.value : profile.value?.avatar_url || ''))
const displayedCoverUrl = computed(() => (editing.value ? draftCoverUrl.value : profile.value?.cover_url || ''))
const displayedCoverFocalX = computed(() => (editing.value ? draftCoverFocalX.value : profile.value?.cover_focal_x ?? 50))
const displayedCoverFocalY = computed(() => (editing.value ? draftCoverFocalY.value : profile.value?.cover_focal_y ?? 50))
const displayedPhotos = computed(() => (editing.value ? draftPhotos.value : profile.value?.photos || []))
const bentoPhotos = computed(() => displayedPhotos.value.slice(0, 5))

const hasDraftChanges = computed(() => {
  if (!editing.value || !profile.value) return false
  const normalizedDraftUser = normalizeUsername(draftUsername.value)
  if (draftName.value.trim() !== (profile.value.display_name || '').trim()) return true
  if (draftBio.value.trim() !== (profile.value.bio || '').trim()) return true
  if (normalizedDraftUser !== (profile.value.username || '')) return true
  if (draftAvatarUrl.value !== (profile.value.avatar_url || '')) return true
  if (draftCoverFile.value !== null || draftCoverUrl.value !== (profile.value.cover_url || '')) return true
  if (draftCoverFocalX.value !== (profile.value.cover_focal_x ?? 50) || draftCoverFocalY.value !== (profile.value.cover_focal_y ?? 50)) return true
  if (removedPhotoIds.value.length > 0) return true
  if (draftPhotos.value.some((p) => Boolean(p.file) || Boolean(p.focalDirty))) return true
  return false
})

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
  revokeAllBlobUrls()
  editError.value = ''
  draftName.value = profile.value.display_name || ''
  draftUsername.value = profile.value.username || ''
  draftBio.value = profile.value.bio || ''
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
  closeCropModal()
  positionTarget.value = null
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
  draftCoverFile.value = null
  draftCoverUrl.value = ''
  draftCoverFocalX.value = 50
  draftCoverFocalY.value = 50
}

function openCoverPositionDialog() {
  if (!draftCoverUrl.value) return
  positionMode.value = 'cover'
  positionTarget.value = {
    id: '__cover__',
    url: draftCoverUrl.value,
    caption: 'Arka plan fotoğrafı',
    position: 0,
    focal_x: draftCoverFocalX.value,
    focal_y: draftCoverFocalY.value,
    created_at: '',
  }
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

function openGalleryPosition(photo: DraftPhoto) {
  positionMode.value = 'photo'
  positionTarget.value = { ...photo }
}

function applyDraftPosition(focalX: number, focalY: number) {
  if (positionMode.value === 'cover') {
    draftCoverFocalX.value = focalX
    draftCoverFocalY.value = focalY
    positionTarget.value = null
    return
  }
  const targetId = positionTarget.value?.id
  if (!targetId) {
    positionTarget.value = null
    return
  }
  draftPhotos.value = draftPhotos.value.map((photo) =>
    photo.id === targetId
      ? { ...photo, focal_x: focalX, focal_y: focalY, focalDirty: photo.file ? false : true }
      : photo,
  )
  positionTarget.value = null
}

function removeDraftGalleryPhoto(photoId: string) {
  if (!photoId.startsWith('draft-') && !removedPhotoIds.value.includes(photoId)) {
    removedPhotoIds.value = [...removedPhotoIds.value, photoId]
  }
  draftPhotos.value = draftPhotos.value.filter((photo) => photo.id !== photoId)
}

async function saveAllChanges() {
  if (!profile.value?.is_owner || !auth.user?.id || savingAll.value) return
  const uid = auth.user.id
  const cleanName = draftName.value.trim()
  if (!cleanName) {
    editError.value = 'Görünen ad boş bırakılamaz.'
    return
  }

  const currentUsername = profile.value.username || ''
  const nextUsername = normalizeUsername(draftUsername.value)
  const usernameChanged = nextUsername !== currentUsername
  if (usernameChanged) {
    const check = validateUsername(nextUsername)
    if (!check.valid) {
      editError.value = 'Kullanıcı adı 3–24 karakter olmalı ve sadece küçük harf, rakam veya alt çizgi içermelidir.'
      return
    }
  }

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

    // 3. Persist profile metadata (name, bio, avatar, cover)
    const nameOrBioChanged =
      cleanName !== (profile.value.display_name || '').trim() ||
      draftBio.value.trim() !== (profile.value.bio || '').trim() ||
      finalAvatarUrl !== oldAvatarUrl
    const coverChanged =
      finalCoverUrl !== oldCoverUrl ||
      draftCoverFocalX.value !== (profile.value.cover_focal_x ?? 50) ||
      draftCoverFocalY.value !== (profile.value.cover_focal_y ?? 50)

    if (nameOrBioChanged) {
      const authResult = await auth.updateProfile(cleanName, profile.value.avatar_tone, finalAvatarUrl)
      if (!authResult.success) {
        throw new Error(authResult.message || 'Profil güncellenemedi.')
      }
    }

    if (nameOrBioChanged || coverChanged) {
      const metaResult = await profileStore.syncProfileMetadata(
        cleanName,
        profile.value.avatar_tone,
        draftBio.value.trim(),
        finalAvatarUrl,
        coverChanged ? { url: finalCoverUrl, focalX: draftCoverFocalX.value, focalY: draftCoverFocalY.value } : undefined,
      )
      if (!metaResult.success) {
        if (coverChanged) {
          throw new Error('Arka plan fotoğrafı için 202612050001_profile_cover_photo.sql güncellemesini veritabanında çalıştırman gerekiyor.')
        }
        throw new Error('Profil bilgileri kaydedilemedi.')
      }
    }

    // 4. Claim/update username if modified
    if (usernameChanged) {
      const usernameRes = await profileStore.claimUsername(nextUsername)
      if (!usernameRes.success) {
        throw new Error('Kullanıcı adı kaydedilemedi veya kullanımda olabilir.')
      }
    }

    // 5. Remove deleted gallery photos
    for (const deletedId of removedPhotoIds.value) {
      const res = await profileStore.deleteProfilePhoto(deletedId)
      if (res.error) throw new Error('Fotoğraf silinemedi.')
      if (res.url) void removeOwnedProfileAvatar(res.url, uid)
    }

    // 6. Save focal points on existing gallery photos
    for (const photo of draftPhotos.value) {
      if (!photo.file && photo.focalDirty) {
        const res = await profileStore.updateProfilePhotoFocalPoint(photo.id, photo.focal_x, photo.focal_y)
        if (!res.photo) throw new Error(res.error || 'Fotoğraf kadrajı kaydedilemedi.')
      }
    }

    // 7. Upload & save newly added gallery photos + custom focal point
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

    draftCoverFile.value = null
    removedPhotoIds.value = []
    revokeAllBlobUrls()
    editing.value = false
    await loadProfile(uid)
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
  openPhoto(photo.url, photo.caption)
}

async function loadProfile(targetId: string) {
  if (!targetId) {
    profile.value = null
    error.value = 'PROFILE_NOT_FOUND'
    return
  }
  const generation = ++requestGeneration
  loading.value = true
  error.value = ''
  actionError.value = ''
  referenceEditorOpen.value = false
  const result = await profileStore.getPublicProfile(targetId)
  if (generation !== requestGeneration) return
  profile.value = result.profile
  error.value = result.error
  referenceDraft.value = result.profile?.references.find((item) => item.author_id === auth.user?.id)?.body || ''
  loading.value = false
}

watch(
  effectiveUserId,
  (targetId) => {
    cancelEditing()
    showAllPhotos.value = false
    if (targetId) void loadProfile(targetId)
  },
  { immediate: true },
)

async function startDirectMessage() {
  if (!profile.value || profile.value.is_owner || messagingBusy.value) return
  messagingBusy.value = true
  try {
    const res = await chatStore.openDirectMessage(profile.value.id)
    if (res.success) emit('open-chat')
    else ui.addToast(t('chat.errors.' + (res.code || 'CHAT_SAVE_FAILED')), 'error')
  } finally {
    messagingBusy.value = false
  }
}

function previewAvatar() {
  if (!profile.value?.avatar_url) return
  openProfilePhotoPreview({ url: profile.value.avatar_url, name: profile.value.display_name, subtitle: profile.value.username ? `@${profile.value.username}` : '' })
}

function openPhoto(url: string, caption: string) {
  if (!profile.value) return
  openProfilePhotoPreview({ url, name: profile.value.display_name, subtitle: caption, fit: 'contain' })
}

function openAuthor(userId: string) {
  if (userId === profile.value?.id) return
  emit('open-profile', userId)
}

function canDelete(reference: ProfileReference) {
  return profile.value?.is_owner || reference.author_id === auth.user?.id
}

async function saveReference() {
  if (!profile.value || profile.value.is_owner || saving.value || referenceDraft.value.trim().length < 20) return
  actionError.value = ''
  saving.value = true
  const result = await profileStore.saveProfileReference(profile.value.id, referenceDraft.value)
  saving.value = false
  if (result.success) await loadProfile(profile.value.id)
  else actionError.value = result.error
}

async function removeReference(referenceId: string) {
  if (!profile.value || saving.value) return
  actionError.value = ''
  saving.value = true
  const result = await profileStore.deleteProfileReference(referenceId)
  saving.value = false
  if (result.success) await loadProfile(profile.value.id)
  else actionError.value = result.error
}

onBeforeUnmount(() => {
  closeCropModal()
  revokeAllBlobUrls()
})
</script>

<template>
  <section id="account-settings" class="account-settings space-y-4" aria-labelledby="account-heading">
    <!-- Profile & @username + Preferences slot -->
    <div v-if="section === 'profile' || section === 'all'" class="space-y-4">
      <section ref="sectionRef" class="account-card profile-card">
        <header class="account-card-header flex-wrap">
          <div class="flex min-w-0 items-center gap-3">
            <button
              type="button"
              class="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl text-xs font-semibold ring-1 ring-border/50 transition-transform"
              :class="[avatarUrl ? 'bg-muted cursor-zoom-in hover:scale-105' : avatarClasses[tone]]"
              :title="avatarUrl ? 'Fotoğrafı büyüt' : undefined"
              @click="previewMyPhoto"
            >
              <img v-if="avatarUrl" :src="avatarUrl" :alt="displayName || accountName(auth.user)" class="h-full w-full object-cover" />
              <template v-else>{{ initials }}</template>
            </button>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 id="account-heading" class="truncate text-sm font-semibold text-foreground">{{ displayName.trim() || accountName(auth.user) }}</h2>
                <span v-if="profileStore.profile?.username" class="truncate font-mono text-[11px] text-primary/90">@{{ profileStore.profile.username }}</span>
              </div>
              <p class="truncate text-[11px] text-muted-foreground">{{ auth.user?.email }}</p>
            </div>
          </div>
          <button v-if="!embeddedInProfile" type="button" class="account-secondary" @click="openMyPublicProfile">Profili görüntüle</button>
        </header>

        <!-- Profile Photo & Avatar Tone Row -->
        <div class="border-b border-border/40 px-4 py-3.5">
          <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex items-center gap-3">
              <button
                type="button"
                data-preview-profile-photo
                class="group relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-semibold ring-2 ring-border/60 shadow-2xs transition-transform"
                :class="[avatarUrl ? 'bg-muted cursor-zoom-in hover:scale-105' : avatarClasses[tone]]"
                :title="avatarUrl ? 'Profil fotoğrafını büyüt' : undefined"
                @click="previewMyPhoto"
              >
                <img v-if="avatarUrl" :src="avatarUrl" :alt="displayName || accountName(auth.user)" class="h-full w-full object-cover" />
                <template v-else>{{ initials }}</template>
              </button>
              <div class="space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-xs font-medium text-foreground">{{ t('account.avatarPhoto') }}</span>
                  <div class="flex items-center gap-1" :aria-label="t('account.avatarColor')">
                    <button
                      v-for="tOpt in avatarTones"
                      :key="tOpt"
                      type="button"
                      class="h-4 w-4 rounded-full border transition-transform"
                      :class="[
                        avatarClasses[tOpt],
                        tone === tOpt ? 'scale-110 ring-2 ring-primary/60' : 'border-border/60 opacity-75 hover:opacity-100',
                      ]"
                      :title="t('account.tones.' + tOpt)"
                      :aria-label="t('account.tones.' + tOpt)"
                      :disabled="auth.accountBusy"
                      @click="tone = tOpt"
                    />
                  </div>
                </div>
                <p class="text-[11px] text-muted-foreground">{{ t('account.photoHint') }}</p>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <label
                data-upload-profile-photo
                class="account-secondary cursor-pointer"
                :class="{ 'opacity-45 pointer-events-none': auth.accountBusy || avatarBusy }"
              >
                <Loader2 v-if="avatarBusy" class="h-3.5 w-3.5 animate-spin" />
                <Camera v-else class="h-3.5 w-3.5 text-muted-foreground" />
                <span>{{ t('account.uploadPhoto') }}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  class="sr-only"
                  :disabled="auth.accountBusy || avatarBusy"
                  @change="handleAvatarFile"
                />
              </label>

              <button
                v-if="avatarUrl"
                type="button"
                data-edit-profile-photo
                class="account-secondary text-foreground"
                :disabled="auth.accountBusy || avatarBusy"
                @click="openCropForExisting"
              >
                <Crop class="h-3.5 w-3.5 text-muted-foreground" />
                <span>Kadrajla</span>
              </button>

              <button
                v-if="avatarUrl"
                type="button"
                data-remove-profile-photo
                class="account-secondary text-muted-foreground hover:!text-destructive"
                :disabled="auth.accountBusy || avatarBusy"
                @click="removeAvatarPhoto"
              >
                <X class="h-3.5 w-3.5" />
                <span>{{ t('account.removePhoto') }}</span>
              </button>
            </div>
          </div>
        </div>

        <AvatarCropDialog
          :open="cropModalOpen"
          :image-src="cropSourceUrl"
          @apply="handleCropApply"
          @cancel="closeCropModal"
        />

        <div class="grid grid-cols-1 items-start gap-5 p-4 sm:grid-cols-2">
          <!-- Display name column -->
          <form class="space-y-1.5" @submit.prevent="saveProfile">
            <div class="flex min-h-6 items-center justify-between gap-2">
              <label for="account-display-name" class="text-xs font-medium leading-none text-foreground">{{ t('account.displayName') }}</label>
            </div>
            <div class="flex items-center gap-2">
              <input id="account-display-name" ref="nameInput" v-model="displayName" class="account-input" autocomplete="name" maxlength="80" required :disabled="auth.accountBusy" :placeholder="t('account.namePlaceholder')" />
              <button type="submit" class="account-primary shrink-0" :disabled="auth.accountBusy || !profileChanged || !displayName.trim()"><Loader2 v-if="pending === 'profile'" class="h-3.5 w-3.5 animate-spin" />{{ t(pending === 'profile' ? 'settingsPage.saving' : 'common.save') }}</button>
            </div>
            <p v-if="feedback.profile" role="status" aria-live="polite" class="text-[11px]" :class="feedback.profile.error ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'">{{ feedback.profile.text }}</p>
            <p v-else class="text-[11px] text-muted-foreground">{{ t('account.profileHint') }}</p>
          </form>

          <!-- @username column -->
          <SocialIdentitySettings section="username" />
        </div>

        <div class="border-t border-border/40 px-4 py-4">
          <div class="flex items-center justify-between gap-3">
            <div>
              <h3 class="text-xs font-semibold text-foreground">Kendini tanıt</h3>
              <p class="mt-0.5 text-[11px] text-muted-foreground">Profilini görüntüleyenlere kısa ve samimi bir tanıtım gösterilir.</p>
            </div>
            <span class="text-[10px] tabular-nums text-muted-foreground">{{ bio.length }}/160</span>
          </div>
          <textarea v-model="bio" rows="3" maxlength="160" class="account-textarea mt-3" placeholder="İlgi alanların, çalışma biçimin veya burada ne aradığın…" :disabled="auth.accountBusy" />
          <div class="mt-2 flex justify-end">
            <button type="button" class="account-primary" :disabled="auth.accountBusy || !profileChanged || !displayName.trim()" @click="saveProfile">
              <Loader2 v-if="pending === 'profile'" class="h-3.5 w-3.5 animate-spin" />
              {{ t(pending === 'profile' ? 'settingsPage.saving' : 'common.save') }}
            </button>
          </div>
        </div>

        <div class="border-t border-border/40 px-4 py-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="text-xs font-semibold text-foreground">Profil fotoğrafları</h3>
              <p class="mt-0.5 text-[11px] text-muted-foreground">Profilinde en fazla 6 fotoğraf gösterebilirsin.</p>
            </div>
            <label class="account-secondary cursor-pointer" :class="{ 'pointer-events-none opacity-45': galleryBusy || galleryPhotos.length >= 6 }">
              <Camera class="h-3.5 w-3.5 text-muted-foreground" />
              <span>Fotoğraf ekle</span>
              <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" :disabled="galleryBusy || galleryPhotos.length >= 6" @change="handleGalleryFile" />
            </label>
          </div>

          <div v-if="galleryPhotos.length" class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div v-for="photo in galleryPhotos" :key="photo.id" class="group relative aspect-[4/3] overflow-hidden rounded-xl bg-muted">
              <button type="button" class="h-full w-full" @click="previewGalleryPhoto(photo)">
                <img :src="photo.url" :alt="photo.caption || displayName" class="h-full w-full object-cover" :style="{ objectPosition: `${photo.focal_x}% ${photo.focal_y}%` }" />
              </button>
              <button type="button" class="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-lg bg-black/55 px-2 py-1.5 text-[10px] font-medium text-white opacity-100 backdrop-blur-sm transition-opacity sm:opacity-0 sm:group-hover:opacity-100" :disabled="galleryBusy" @click="openGalleryPosition(photo)">
                <Crop class="h-3 w-3" /> Kadraj
              </button>
              <button type="button" class="absolute right-2 top-2 rounded-full bg-black/55 p-1.5 text-white opacity-100 backdrop-blur-sm transition-opacity sm:opacity-0 sm:group-hover:opacity-100" aria-label="Fotoğrafı kaldır" :disabled="galleryBusy" @click="removeGalleryPhoto(photo)">
                <X class="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <p v-else class="mt-3 rounded-xl border border-dashed border-border/55 px-4 py-6 text-center text-xs text-muted-foreground">Henüz profil fotoğrafı eklemedin.</p>
          <p v-if="galleryError" role="status" class="mt-2 text-[11px] text-destructive">{{ galleryError }}</p>
        </div>

        <ProfilePhotoPositionDialog
          :open="Boolean(galleryPositionPhoto)"
          :photo="galleryPositionPhoto"
          :saving="galleryBusy"
          @save="saveGalleryPosition"
          @cancel="closeGalleryPosition"
        />
      </section>

      <slot name="preferences" />
    </div>

    <!-- Unified Security & Session card -->
    <section v-if="section === 'security' || section === 'all'" class="account-card" aria-labelledby="account-security-session">
      <header class="account-card-header flex-wrap">
        <h3 id="account-security-session" class="flex items-center gap-2 text-sm font-semibold"><ShieldCheck class="h-4 w-4 text-muted-foreground" />{{ t('account.securityAndSession') }}</h3>
        <span class="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground"><span class="h-1.5 w-1.5 rounded-full bg-emerald-500" />{{ t('account.currentSession') }}</span>
      </header>

      <div class="divide-y divide-border/40 px-4">
        <!-- Email row -->
        <div class="py-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex min-w-0 items-center gap-2.5">
              <Mail class="h-4 w-4 shrink-0 text-muted-foreground" />
              <div class="min-w-0">
                <p class="text-xs font-medium text-foreground">{{ t('account.contact') }}</p>
                <p class="break-all text-xs text-muted-foreground">{{ auth.user?.email }}</p>
              </div>
            </div>
            <div class="flex items-center gap-2.5">
              <span class="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><BadgeCheck v-if="auth.user?.emailVerified" class="h-3.5 w-3.5 text-emerald-500" />{{ t(auth.user?.emailVerified ? 'account.verified' : 'account.unverified') }}</span>
              <button type="button" class="account-link" :disabled="auth.accountBusy" :aria-expanded="auth.nativeEmailFlowsEnabled ? editor === 'email' : undefined" :aria-controls="auth.nativeEmailFlowsEnabled ? 'account-email-form' : undefined" @click="openEmailEditor">{{ t(!auth.nativeEmailFlowsEnabled ? 'auth.nativeEmailWebAction' : editor === 'email' ? 'common.cancel' : 'account.change') }}</button>
            </div>
          </div>
          <p v-if="!auth.nativeEmailFlowsEnabled" class="mt-2 text-xs text-muted-foreground">{{ t('auth.nativeEmailUnavailable') }}</p>
          <p v-if="auth.user?.pendingEmail" class="mt-2 break-words text-xs text-muted-foreground">{{ t('account.pendingEmail', { email: auth.user.pendingEmail }) }}</p>
          <form v-if="editor === 'email'" id="account-email-form" class="mt-3 space-y-3 rounded-xl border border-border/40 bg-background/30 p-3.5" @submit.prevent="saveEmail">
            <div class="grid gap-3 sm:grid-cols-2">
              <div><label for="account-email" class="account-label">{{ t('account.newEmail') }}</label><input id="account-email" v-model="email" class="account-input mt-1" type="email" autocomplete="email" required maxlength="254" :disabled="auth.accountBusy" /></div>
              <div><label for="account-email-password" class="account-label">{{ t('account.currentPassword') }}</label><input id="account-email-password" v-model="emailPassword" class="account-input mt-1" type="password" autocomplete="current-password" required :disabled="auth.accountBusy" /></div>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="text-[11px] text-muted-foreground">{{ t('account.emailConfirmationHint') }}</p>
              <button type="submit" class="account-primary" :disabled="auth.accountBusy || !emailChanged || !emailPassword"><Loader2 v-if="pending === 'email'" class="h-3.5 w-3.5 animate-spin" />{{ t('account.updateEmail') }}</button>
            </div>
          </form>
          <p v-if="feedback.email" role="status" aria-live="polite" class="mt-2 text-xs" :class="feedback.email.error ? 'text-destructive' : 'text-muted-foreground'">{{ feedback.email.text }}</p>
        </div>

        <!-- Password row -->
        <div class="py-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex min-w-0 items-center gap-2.5">
              <KeyRound class="h-4 w-4 shrink-0 text-muted-foreground" />
              <div class="min-w-0">
                <p class="text-xs font-medium text-foreground">{{ t('auth.password') }}</p>
                <p class="text-[11px] text-muted-foreground">{{ t('account.passwordHint') }}</p>
              </div>
            </div>
            <button type="button" class="account-link" :disabled="auth.accountBusy" :aria-expanded="editor === 'password'" aria-controls="account-password-form" @click="toggleEditor('password')">{{ t(editor === 'password' ? 'common.cancel' : 'account.change') }}</button>
          </div>
          <form v-if="editor === 'password'" id="account-password-form" class="mt-3 space-y-3 rounded-xl border border-border/40 bg-background/30 p-3.5" @submit.prevent="savePassword">
            <div class="grid gap-3 sm:grid-cols-3">
              <div><label for="account-current-password" class="account-label">{{ t('account.currentPassword') }}</label><input id="account-current-password" v-model="password.current" class="account-input mt-1" type="password" autocomplete="current-password" required :disabled="auth.accountBusy" /></div>
              <div><label for="account-new-password" class="account-label">{{ t('account.newPassword') }}</label><input id="account-new-password" v-model="password.next" class="account-input mt-1" type="password" autocomplete="new-password" minlength="8" required :disabled="auth.accountBusy" /></div>
              <div><label for="account-confirm-password" class="account-label">{{ t('account.confirmPassword') }}</label><input id="account-confirm-password" v-model="password.confirm" class="account-input mt-1" type="password" autocomplete="new-password" minlength="8" required :disabled="auth.accountBusy" /></div>
            </div>
            <p v-if="password.confirm && password.next !== password.confirm" class="text-xs text-destructive">{{ t('account.errors.PASSWORD_MISMATCH') }}</p>
            <div v-if="needsCode"><label for="account-password-code" class="account-label">{{ t('account.verificationCode') }}</label><input id="account-password-code" v-model="nonce" class="account-input mt-1" autocomplete="one-time-code" inputmode="numeric" required :disabled="auth.accountBusy" /></div>
            <div class="flex justify-end">
              <button type="submit" class="account-primary" :disabled="auth.accountBusy || !passwordValid"><Loader2 v-if="pending === 'password'" class="h-3.5 w-3.5 animate-spin" />{{ t('account.updatePassword') }}</button>
            </div>
          </form>
          <p v-if="feedback.password" role="status" aria-live="polite" class="mt-2 text-xs" :class="feedback.password.error ? 'text-destructive' : 'text-muted-foreground'">{{ feedback.password.text }}</p>
        </div>

        <!-- Embedded MFA row -->
        <MfaSettings :embedded="true" />

        <!-- Compact Session & Sign-out row -->
        <div class="flex flex-wrap items-center justify-between gap-3 py-3.5">
          <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            <span>{{ t('account.joinedAt') }}: <strong class="font-medium text-foreground">{{ formatDate(auth.user?.createdAt) }}</strong></span>
            <span>{{ t('account.lastSignIn') }}: <strong class="font-medium text-foreground">{{ formatDate(auth.user?.lastSignInAt, true) }}</strong></span>
            <button type="button" class="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground hover:text-foreground" :title="auth.user?.id" @click="copyId">
              <Check v-if="idCopied" class="h-3 w-3 text-emerald-500" />
              <Copy v-else class="h-3 w-3" />
              {{ t(idCopied ? 'sharing.copied' : 'account.accountId') }}
            </button>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" class="account-secondary" :disabled="auth.accountBusy" @click="emit('logout', 'local')"><LogOut class="h-3.5 w-3.5" />{{ t('app.signOut') }}</button>
            <button type="button" class="account-link text-destructive hover:!text-destructive" :disabled="auth.accountBusy" @click="emit('logout', 'global')">{{ t('account.signOutAll') }}</button>
          </div>
        </div>
      </div>
    </section>
  </section>
</template>

<script setup lang="ts">
import MfaSettings from './MfaSettings.vue'
import SocialIdentitySettings from './SocialIdentitySettings.vue'
import AvatarCropDialog from './ui/AvatarCropDialog.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { BadgeCheck, Camera, Check, Copy, Crop, KeyRound, Loader2, LogOut, Mail, ShieldCheck, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '@/stores/auth'
import { useProfileStore, type ProfilePhoto } from '@/stores/profile'
import { useUIStore } from '@/stores/ui'
import { accountInitials, accountName, avatarClasses, avatarTones, isValidAvatarUrl, openProfilePhotoPreview, validAvatarTone, validAvatarUrl } from '@/lib/accountProfile'
import { removeOwnedProfileAvatar, removeUploadedProfileAvatar, uploadProfileAvatar, uploadProfileGalleryPhoto } from '@/lib/profileAvatars'
import { openPublicProfile } from '@/lib/publicProfile'
import ProfilePhotoPositionDialog from './ui/ProfilePhotoPositionDialog.vue'
const props = withDefaults(defineProps<{ focusRequest?: number; section?: 'profile' | 'security' | 'all'; embeddedInProfile?: boolean }>(), { focusRequest: 0, section: 'all', embeddedInProfile: false })
const emit = defineEmits<{ logout: [scope: 'local' | 'global'] }>()
const auth = useAuthStore(), profileStore = useProfileStore(), ui = useUIStore(), { t, locale } = useI18n()
const sectionRef = ref<HTMLElement>(), nameInput = ref<HTMLInputElement>()
const displayName = ref(accountName(auth.user)), tone = ref(validAvatarTone(auth.user?.avatarTone))
const bio = ref(profileStore.profile?.bio || '')
const avatarUrl = ref(validAvatarUrl(profileStore.profile?.avatar_url || auth.user?.avatarUrl))
const avatarBusy = ref(false)
const galleryPhotos = ref<ProfilePhoto[]>([])
const galleryBusy = ref(false)
const galleryError = ref('')
const galleryPositionPhoto = ref<ProfilePhoto | null>(null)
const profileWriteInFlight = ref(false)
const cropModalOpen = ref(false)
const cropSourceUrl = ref('')
const initials = computed(() => accountInitials(displayName.value || accountName(auth.user)))
const savedAvatarUrl = computed(() => validAvatarUrl(profileStore.profile?.avatar_url || auth.user?.avatarUrl))
const avatarChanged = computed(() => avatarUrl.value !== savedAvatarUrl.value || tone.value !== validAvatarTone(auth.user?.avatarTone))
const profileChanged = computed(() => displayName.value.trim() !== accountName(auth.user) || bio.value.trim() !== (profileStore.profile?.bio || '') || avatarChanged.value)
const editor = ref<'email' | 'password' | null>(null), pending = ref('')
const email = ref(''), emailPassword = ref('')
const emailChanged = computed(() => email.value.trim().toLowerCase() !== auth.user?.email.toLowerCase() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim()))
const password = reactive({ current: '', next: '', confirm: '' })
const needsCode = ref(false), nonce = ref('')
const passwordValid = computed(() => Boolean(password.current) && password.next.length >= 8 && password.next === password.confirm && password.next !== password.current)
const feedback = reactive<Record<string, { text: string; error: boolean } | undefined>>({})
const idCopied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | undefined
let focusFrame = 0, disposed = false
function clearPasswords() { emailPassword.value = ''; password.current = ''; password.next = ''; password.confirm = ''; needsCode.value = false; nonce.value = '' }
async function openEmailEditor(){
  if(auth.accountBusy)return
  if(auth.nativeEmailFlowsEnabled){toggleEditor('email');return}
  editor.value=null;clearPasswords();feedback.email=undefined
  const owner=auth.user?.id
  const result=await auth.openWebEmailSettings()
  if(auth.user?.id!==owner)return
  feedback.email={error:!result.success,text:t(result.success?'auth.nativeEmailWebOpened':'auth.nativeRecoveryWebFailed')}
}
function toggleEditor(value: 'email' | 'password') {
  if (auth.accountBusy) return
  editor.value = editor.value === value ? null : value
  clearPasswords()
  email.value = auth.user?.pendingEmail || auth.user?.email || ''
  feedback[value] = undefined
}
function message(key: string, result: { success: boolean; message?: string }, successKey: string) {
  const codes = ['CURRENT_PASSWORD_REQUIRED', 'CURRENT_PASSWORD_INCORRECT', 'INVALID_NAME', 'INVALID_AVATAR_URL', 'INVALID_EMAIL', 'PASSWORD_TOO_SHORT', 'PASSWORD_UNCHANGED', 'SESSION_CHANGED', 'PASSWORD_POLICY', 'EMAIL_TAKEN', 'RATE_LIMIT', 'REAUTHENTICATION_REQUIRED', 'INVALID_CODE']
  const errorKey = codes.includes(result.message || '') ? result.message : 'SAVE_FAILED'
  feedback[key] = { error: !result.success, text: t(result.success ? successKey : 'account.errors.' + errorKey) }
}
async function saveProfile() {
  if (!profileChanged.value || !displayName.value.trim() || auth.accountBusy) return
  if (!isValidAvatarUrl(avatarUrl.value)) {
    message('profile', { success: false, message: 'INVALID_AVATAR_URL' }, 'account.profileSaved')
    return
  }
  const previousAvatarUrl = savedAvatarUrl.value
  const requestedAvatarUrl = avatarUrl.value
  let persistentAvatarUrl = requestedAvatarUrl
  let uploadedPath = ''
  pending.value = 'profile'
  profileWriteInFlight.value = true
  try {
    if (requestedAvatarUrl.startsWith('data:image/')) {
      const uploaded = await uploadProfileAvatar(requestedAvatarUrl, auth.user!.id)
      persistentAvatarUrl = uploaded.url
      uploadedPath = uploaded.path
    }
    const result = await auth.updateProfile(displayName.value, tone.value)
    if (!result.success) {
      if (uploadedPath) await removeUploadedProfileAvatar(uploadedPath)
      avatarUrl.value = previousAvatarUrl
      message('profile', result, 'account.profileSaved')
      return
    }
    const profileResult = await profileStore.syncProfileMetadata(displayName.value, tone.value, bio.value, persistentAvatarUrl)
    if (!profileResult.success) {
      if (uploadedPath) await removeUploadedProfileAvatar(uploadedPath)
      avatarUrl.value = previousAvatarUrl
      message('profile', { success: false, message: profileResult.code }, 'account.profileSaved')
      return
    }
    avatarUrl.value = persistentAvatarUrl
    if (previousAvatarUrl && previousAvatarUrl !== persistentAvatarUrl) {
      void removeOwnedProfileAvatar(previousAvatarUrl, auth.user!.id)
    }
    message('profile', result, 'account.profileSaved')
  } catch (error) {
    if (uploadedPath) await removeUploadedProfileAvatar(uploadedPath)
    avatarUrl.value = previousAvatarUrl
    message('profile', { success: false, message: (error as Error).message }, 'account.profileSaved')
  } finally {
    profileWriteInFlight.value = false
    pending.value = ''
  }
}
function closeCropModal() {
  if (cropSourceUrl.value.startsWith('blob:')) {
    URL.revokeObjectURL(cropSourceUrl.value)
  }
  cropSourceUrl.value = ''
  cropModalOpen.value = false
}
async function handleAvatarFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || avatarBusy.value || auth.accountBusy) return
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
    message('profile', { success: false, message: 'INVALID_AVATAR_URL' }, 'account.profileSaved')
    return
  }
  feedback.profile = undefined
  closeCropModal()
  cropSourceUrl.value = URL.createObjectURL(file)
  cropModalOpen.value = true
}
function openCropForExisting() {
  if (!avatarUrl.value || auth.accountBusy || avatarBusy.value) return
  closeCropModal()
  cropSourceUrl.value = avatarUrl.value
  cropModalOpen.value = true
}
async function handleCropApply(croppedDataUrl: string) {
  closeCropModal()
  avatarBusy.value = true
  try {
    avatarUrl.value = croppedDataUrl
    if (!displayName.value.trim()) displayName.value = accountName(auth.user)
    if (displayName.value.trim()) await saveProfile()
  } finally {
    avatarBusy.value = false
  }
}
function previewMyPhoto() {
  if (!avatarUrl.value) return
  openProfilePhotoPreview({
    url: avatarUrl.value,
    name: displayName.value.trim() || accountName(auth.user),
    subtitle: profileStore.profile?.username ? `@${profileStore.profile.username}` : auth.user?.email,
  })
}
function openMyPublicProfile() {
  if (auth.user?.id) openPublicProfile(auth.user.id)
}
async function loadGallery() {
  const uid = auth.user?.id
  if (!uid) { galleryPhotos.value = []; return }
  const result = await profileStore.getPublicProfile(uid)
  if (auth.user?.id === uid) {
    galleryPhotos.value = result.profile?.photos || []
    galleryError.value = result.error
  }
}
async function handleGalleryFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  const uid = auth.user?.id
  if (!file || !uid || galleryBusy.value || galleryPhotos.value.length >= 6) return
  galleryBusy.value = true
  galleryError.value = ''
  let uploadedPath = ''
  try {
    const uploaded = await uploadProfileGalleryPhoto(file, uid)
    uploadedPath = uploaded.path
    const result = await profileStore.addProfilePhoto(uploaded.url)
    if (!result.photo) {
      await removeUploadedProfileAvatar(uploaded.path)
      galleryError.value = result.error || 'Fotoğraf kaydedilemedi.'
      return
    }
    galleryPhotos.value = [...galleryPhotos.value, result.photo]
  } catch (error) {
    if (uploadedPath) await removeUploadedProfileAvatar(uploadedPath)
    galleryError.value = (error as Error).message || 'Fotoğraf yüklenemedi.'
  } finally {
    galleryBusy.value = false
  }
}
function previewGalleryPhoto(photo: ProfilePhoto) {
  openProfilePhotoPreview({ url: photo.url, name: displayName.value, subtitle: photo.caption, fit: 'contain' })
}
function openGalleryPosition(photo: ProfilePhoto) {
  if (!galleryBusy.value) galleryPositionPhoto.value = photo
}
function closeGalleryPosition() {
  if (!galleryBusy.value) galleryPositionPhoto.value = null
}
async function saveGalleryPosition(focalX: number, focalY: number) {
  const photo = galleryPositionPhoto.value
  if (!photo || galleryBusy.value) return
  galleryBusy.value = true
  galleryError.value = ''
  const result = await profileStore.updateProfilePhotoFocalPoint(photo.id, focalX, focalY)
  if (result.photo) {
    galleryPhotos.value = galleryPhotos.value.map((item) => item.id === photo.id ? result.photo! : item)
    galleryPositionPhoto.value = null
  } else galleryError.value = result.error || 'Fotoğraf görünümü kaydedilemedi.'
  galleryBusy.value = false
}
async function removeGalleryPhoto(photo: ProfilePhoto) {
  const uid = auth.user?.id
  if (!uid || galleryBusy.value) return
  galleryBusy.value = true
  galleryError.value = ''
  const result = await profileStore.deleteProfilePhoto(photo.id)
  if (result.error) galleryError.value = result.error
  else {
    galleryPhotos.value = galleryPhotos.value.filter((item) => item.id !== photo.id)
    void removeOwnedProfileAvatar(result.url || photo.url, uid)
  }
  galleryBusy.value = false
}
async function removeAvatarPhoto() {
  if (!avatarUrl.value || auth.accountBusy || avatarBusy.value) return
  avatarUrl.value = ''
  if (!displayName.value.trim()) displayName.value = accountName(auth.user)
  if (displayName.value.trim()) await saveProfile()
}
async function migrateLegacyAvatar() {
  const uid = auth.user?.id
  const legacyUrl = savedAvatarUrl.value
  if (!uid || !legacyUrl.startsWith('data:image/') || avatarBusy.value || profileWriteInFlight.value) return
  avatarBusy.value = true
  profileWriteInFlight.value = true
  let uploadedPath = ''
  try {
    const uploaded = await uploadProfileAvatar(legacyUrl, uid)
    uploadedPath = uploaded.path
    const result = await profileStore.syncProfileMetadata(
      profileStore.profile?.display_name || displayName.value || accountName(auth.user),
      profileStore.profile?.avatar_tone || tone.value,
      undefined,
      uploaded.url,
    )
    if (!result.success) {
      await removeUploadedProfileAvatar(uploaded.path)
      return
    }
    avatarUrl.value = uploaded.url
  } catch {
    if (uploadedPath) await removeUploadedProfileAvatar(uploadedPath)
    avatarUrl.value = legacyUrl
  } finally {
    profileWriteInFlight.value = false
    avatarBusy.value = false
  }
}
async function saveEmail() {
  if (!emailChanged.value || !emailPassword.value || auth.accountBusy) return
  pending.value = 'email'
  try {
    const result = await auth.updateEmail(email.value, emailPassword.value)
    message('email', result, auth.user?.pendingEmail ? 'account.emailRequested' : 'account.emailUpdated')
    if (result.success) { emailPassword.value = ''; editor.value = null }
  } finally { pending.value = '' }
}
async function savePassword() {
  if (!passwordValid.value || auth.accountBusy) return
  pending.value = 'password'
  try {
    if (needsCode.value && !nonce.value.trim()) return
    const result = await auth.changePassword(password.next, password.current, nonce.value.trim() || undefined)
    if (result.message === 'REAUTHENTICATION_REQUIRED') needsCode.value = true
    message('password', result, 'account.passwordUpdated')
    if (result.success) { clearPasswords(); editor.value = null }
  } finally { pending.value = '' }
}
function formatDate(value?: string, time = false) {
  if (!value || Number.isNaN(new Date(value).getTime())) return '—'
  return new Date(value).toLocaleString(locale.value === 'tr' ? 'tr-TR' : 'en-US', time ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' })
}
async function copyId() {
  try {
    await (typeof window!=='undefined'&&(window as Window&{Capacitor?:{isNativePlatform?:()=>boolean}}).Capacitor?.isNativePlatform?.()===true?(await import('@/lib/mobileTransfer')).copyText(auth.user?.id || ''):navigator.clipboard.writeText(auth.user?.id || ''))
    idCopied.value = true
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => { idCopied.value = false }, 1800)
  } catch { ui.addToast(t('sharing.copyFailed'), 'error') }
}
async function focusAccount() {
  if (!props.focusRequest) return
  await nextTick()
  if (disposed) return
  cancelAnimationFrame(focusFrame)
  focusFrame = requestAnimationFrame(() => {
    sectionRef.value?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    nameInput.value?.focus({ preventScroll: true })
  })
}
watch(() => props.focusRequest, focusAccount)
watch(() => savedAvatarUrl.value, (nextUrl) => { if (!profileWriteInFlight.value && !avatarBusy.value) avatarUrl.value = nextUrl })
watch(() => auth.user?.id, () => { clearPasswords(); editor.value = null; displayName.value = accountName(auth.user); tone.value = validAvatarTone(auth.user?.avatarTone); avatarUrl.value = savedAvatarUrl.value; bio.value = profileStore.profile?.bio || ''; void loadGallery() })
onMounted(async () => {
  focusAccount()
  await profileStore.load(true)
  if (!profileWriteInFlight.value && !avatarBusy.value) avatarUrl.value = savedAvatarUrl.value
  bio.value = profileStore.profile?.bio || ''
  await loadGallery()
  await migrateLegacyAvatar()
})
onBeforeUnmount(() => { disposed = true; closeCropModal(); clearPasswords(); cancelAnimationFrame(focusFrame); clearTimeout(copyTimer) })
</script>

<style scoped>
.account-settings { container: account-settings / inline-size; min-width: 0; }
.account-overview { display: grid; gap: 1rem; align-items: stretch; }
.profile-card { container: account-profile / inline-size; display: flex; flex-direction: column; scroll-margin-top: 6rem; }
@container account-settings (min-width: 48rem) { .account-overview.has-preferences { grid-template-columns: minmax(0, .78fr) minmax(0, 1.22fr); } }
.account-card { overflow: hidden; min-width: 0; border: 1px solid hsl(var(--border) / .6); border-radius: 1rem; background: hsl(var(--card) / .6); box-shadow: 0 1px 2px rgb(0 0 0 / .02); }
.account-card-header { display: flex; min-height: 2.75rem; align-items: center; justify-content: space-between; gap: .75rem; border-bottom: 1px solid hsl(var(--border) / .4); padding: .55rem 1rem; }
.account-label { font-size: .75rem; color: hsl(var(--muted-foreground)); }
.account-input { width: 100%; min-width: 0; height: 2.25rem; border: 1px solid hsl(var(--border) / .5); border-radius: .7rem; background: hsl(var(--background) / .4); padding: 0 .7rem; font-size: .8125rem; outline: none; transition: border-color 150ms, box-shadow 150ms; }
.account-textarea { width: 100%; min-width: 0; resize: vertical; border: 1px solid hsl(var(--border) / .5); border-radius: .8rem; background: hsl(var(--background) / .4); padding: .7rem; font-size: .8125rem; line-height: 1.5; outline: none; transition: border-color 150ms, box-shadow 150ms; }
.account-input:focus { border-color: hsl(var(--primary) / .5); box-shadow: 0 0 0 2px hsl(var(--primary) / .1); }
.account-textarea:focus { border-color: hsl(var(--primary) / .5); box-shadow: 0 0 0 2px hsl(var(--primary) / .1); }
.account-primary, .account-secondary { display: inline-flex; min-height: 2.25rem; align-items: center; justify-content: center; gap: .4rem; border-radius: .7rem; padding: .35rem .8rem; font-size: .75rem; font-weight: 500; transition: background-color 150ms, opacity 150ms; }
.account-primary { background: hsl(var(--primary)); color: hsl(var(--primary-foreground)); }
.account-primary:hover { opacity: .9; }
.account-secondary { border: 1px solid hsl(var(--border) / .6); background: hsl(var(--background) / .4); }
.account-secondary:hover { background: hsl(var(--muted) / .6); }
.account-link { border-radius: .5rem; padding: .25rem .35rem; font-size: .75rem; color: hsl(var(--muted-foreground)); transition: color 150ms; }
.account-link:hover { color: hsl(var(--foreground)); }
button:disabled, input:disabled { opacity: .45; cursor: default; }
button:focus-visible { outline: 2px solid hsl(var(--primary) / .5); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .account-settings *, .account-settings *::before { transition: none !important; } }
</style>

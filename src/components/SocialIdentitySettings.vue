<template>
  <section id="social-identity-settings" :class="section === 'username' ? 'min-w-0' : 'space-y-4'" aria-labelledby="social-identity-heading">
    <div v-if="profileStore.unavailable" :class="section === 'username' ? '' : 'px-0'" class="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
      {{ t('profile.setupPending') }}
    </div>

    <template v-else>
      <!-- Compact @username form (side-by-side inside Profile or standalone) -->
      <form v-if="section === 'username' || section === 'all'" :class="section === 'all' ? 'rounded-2xl border border-border/60 bg-card/60 px-4 py-3.5 shadow-sm' : ''" class="space-y-1.5" @submit.prevent="saveUsername">
        <div class="flex min-h-6 items-center justify-between gap-2">
          <label id="social-identity-heading" for="profile-username-input" class="text-xs font-medium leading-none text-foreground">{{ t('profile.usernameLabel') }}</label>
          <button
            v-if="profileStore.profile?.username"
            type="button"
            class="account-link inline-flex items-center gap-1 !py-0 font-mono text-[11px] leading-none"
            @click="copyHandle"
          >
            <Check v-if="handleCopied" class="h-3 w-3 text-emerald-500" />
            <Copy v-else class="h-3 w-3" />
            @{{ profileStore.profile.username }}
          </button>
        </div>

        <div class="flex items-center gap-2">
          <div class="flex h-9 min-w-0 flex-1 items-center overflow-hidden rounded-[0.7rem] border border-border/50 bg-background/40 transition-colors focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10">
            <span class="flex h-full shrink-0 select-none items-center border-r border-border/40 bg-muted/35 px-2.5 font-mono text-xs text-muted-foreground">@</span>
            <input
              id="profile-username-input"
              v-model="usernameInput"
              type="text"
              class="h-full min-w-0 flex-1 border-0 bg-transparent px-2.5 font-mono text-xs text-foreground !outline-none focus:outline-none focus:ring-0 placeholder:text-muted-foreground/60"
              maxlength="24"
              autocomplete="username"
              spellcheck="false"
              :placeholder="t('profile.usernamePlaceholder')"
              :disabled="profileStore.saving || profileStore.isUsernameInCooldown"
            />
          </div>
          <button
            type="submit"
            class="account-primary shrink-0"
            :disabled="!canSubmitUsername"
          >
            <Loader2 v-if="savingUsername" class="h-3.5 w-3.5 animate-spin" />
            {{ t(profileStore.hasUsername ? 'common.save' : 'profile.claimUsername') }}
          </button>
        </div>

        <div v-if="(!profileStore.hasUsername || profileStore.isAutoAssignedUsername) && suggestions.length" class="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span class="text-[11px] text-muted-foreground">{{ t('profile.usernameSuggestions') }}</span>
          <button
            v-for="suggestion in suggestions"
            :key="suggestion"
            type="button"
            class="rounded-lg border border-border/60 bg-background/50 px-2 py-0.5 font-mono text-[11px] text-foreground transition-colors hover:bg-muted/70"
            @click="usernameInput = suggestion"
          >
            @{{ suggestion }}
          </button>
        </div>

        <p
          v-if="profileStore.isUsernameInCooldown && profileStore.profile?.can_change_username_at"
          class="text-[11px] text-amber-600 dark:text-amber-400"
        >
          {{ t('profile.usernameCooldown', { date: formatDate(profileStore.profile.can_change_username_at) }) }}
        </p>
        <p
          v-else-if="usernameStatusMessage"
          role="status"
          aria-live="polite"
          class="text-[11px]"
          :class="usernameStatusClass"
        >
          {{ usernameStatusMessage }}
        </p>
        <p v-else-if="profileStore.isAutoAssignedUsername" class="text-[11px] text-muted-foreground">{{ t('profile.usernameAutoAssignedHint') }}</p>
        <p v-else class="text-[11px] text-muted-foreground">{{ t('profile.usernameHint') }}</p>
      </form>

      <!-- Privacy & Blocked Users (standalone card when inside Social tab) -->
      <div v-if="section === 'privacy' || section === 'all'" class="space-y-4">
        <form class="rounded-2xl border border-border/60 bg-card/60 shadow-sm" @submit.prevent="savePrivacy">
          <header class="flex min-h-11 items-center justify-between gap-2 border-b border-border/40 px-4 py-2.5">
            <h3 class="flex items-center gap-2 text-xs font-semibold text-foreground">
              <Eye class="h-3.5 w-3.5 text-muted-foreground" />
              {{ t('profile.privacyTitle') }}
            </h3>
            <span class="text-[11px] text-muted-foreground">{{ t('profile.discoverability.' + privacyForm.discoverability) }}</span>
          </header>

          <div class="divide-y divide-border/40 px-4">
            <div class="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <label for="profile-discoverability" class="text-xs font-medium text-foreground">{{ t('profile.discoverabilityLabel') }}</label>
              <select
                id="profile-discoverability"
                v-model="privacyForm.discoverability"
                class="account-input sm:w-64"
                :disabled="profileStore.saving"
              >
                <option value="everyone">{{ t('profile.discoverability.everyone') }}</option>
                <option value="exact_only">{{ t('profile.discoverability.exact_only') }}</option>
                <option value="nobody">{{ t('profile.discoverability.nobody') }}</option>
              </select>
            </div>

            <div class="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <label for="profile-invites-policy" class="text-xs font-medium text-foreground">{{ t('profile.invitesLabel') }}</label>
              <select
                id="profile-invites-policy"
                v-model="privacyForm.allow_invites_from"
                class="account-input sm:w-64"
                :disabled="profileStore.saving"
              >
                <option value="everyone">{{ t('profile.invites.everyone') }}</option>
                <option value="connections_only">{{ t('profile.invites.connections_only') }}</option>
                <option value="nobody">{{ t('profile.invites.nobody') }}</option>
              </select>
            </div>

            <label class="flex cursor-pointer items-center justify-between gap-3 py-3 text-xs text-foreground">
              <span>{{ t('profile.showFocusStatus') }}</span>
              <input
                v-model="privacyForm.show_focus_status"
                type="checkbox"
                class="h-4 w-4 rounded border-border accent-primary"
                :disabled="profileStore.saving"
              />
            </label>
            <label class="flex cursor-pointer items-center justify-between gap-3 py-3 text-xs text-foreground">
              <span>{{ t('profile.showOnlineStatus') }}</span>
              <input v-model="privacyForm.show_online_status" type="checkbox"
                class="h-4 w-4 rounded border-border accent-primary" :disabled="profileStore.saving" />
            </label>
          </div>

          <footer class="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 px-4 py-2.5">
            <p
              v-if="privacyFeedback"
              role="status"
              aria-live="polite"
              class="text-xs"
              :class="privacyFeedback.error ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'"
            >
              {{ privacyFeedback.text }}
            </p>
            <span v-else />
            <button type="submit" class="account-primary" :disabled="profileStore.saving || !privacyChanged">
              <Loader2 v-if="savingPrivacy" class="h-3.5 w-3.5 animate-spin" />
              {{ t(savingPrivacy ? 'settingsPage.saving' : 'common.save') }}
            </button>
          </footer>
        </form>

        <section class="rounded-2xl border border-border/60 bg-card/60 shadow-sm">
          <header class="flex min-h-11 items-center justify-between gap-2 border-b border-border/40 px-4 py-2.5">
            <div class="flex items-center gap-2">
              <Ban class="h-3.5 w-3.5 text-muted-foreground" />
              <h3 class="text-xs font-semibold text-foreground">{{ t('profile.blockedTitle') }}</h3>
            </div>
            <span class="rounded-md bg-muted/60 px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">{{ profileStore.blockedUsers.length }}</span>
          </header>
          <div class="space-y-3 p-4">
            <p class="text-xs text-muted-foreground">{{ t('profile.blockedHint') }}</p>
            <UserSearchPicker
              :placeholder="t('profile.blockedSearchPlaceholder')"
              :action-label="t('profile.blockAction')"
              :exclude-ids="profileStore.blockedUsers.map((u) => u.id)"
              @select="handleBlockUser"
            />
            <div v-if="profileStore.blockedUsers.length" class="divide-y divide-border/40 rounded-xl border border-border/50 bg-background/30">
              <div
                v-for="blocked in profileStore.blockedUsers"
                :key="blocked.id"
                class="flex items-center justify-between gap-2 px-3 py-2"
              >
                <div class="flex min-w-0 items-center gap-2">
                  <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">
                    {{ accountInitials(blocked.display_name || blocked.username || '?') }}
                  </span>
                  <div class="min-w-0">
                    <p class="truncate text-xs font-medium">{{ blocked.display_name || (blocked.username ? '@' + blocked.username : blocked.id) }}</p>
                    <p v-if="blocked.username" class="truncate font-mono text-[10px] text-muted-foreground">@{{ blocked.username }}</p>
                  </div>
                </div>
                <button type="button" class="account-link text-xs" @click="handleUnblockUser(blocked.id)">
                  {{ t('profile.unblockAction') }}
                </button>
              </div>
            </div>
            <p v-else class="text-xs text-muted-foreground/80">{{ t('profile.blockedEmpty') }}</p>
          </div>
        </section>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { Ban, Check, Copy, Eye, Loader2 } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '@/stores/auth'
import { useProfileStore, type Discoverability, type InvitePolicy, type ProfileSearchHit } from '@/stores/profile'
import { useUIStore } from '@/stores/ui'
import { accountInitials, accountName } from '@/lib/accountProfile'
import { formatHandle, normalizeUsername, suggestUsernames, validateUsername } from '@/lib/username'
import UserSearchPicker from '@/components/ui/UserSearchPicker.vue'

withDefaults(defineProps<{ section?: 'username' | 'privacy' | 'all' }>(), { section: 'all' })

const { t, locale } = useI18n()
const auth = useAuthStore()
const profileStore = useProfileStore()
const ui = useUIStore()

const usernameInput = ref('')
const checkingAvailability = ref(false)
const availability = ref<{ checked: string; available: boolean; reason: string | null } | null>(null)
const savingUsername = ref(false)
const usernameFeedback = ref<{ text: string; error: boolean } | null>(null)
const handleCopied = ref(false)

const privacyForm = reactive<{
  discoverability: Discoverability
  allow_invites_from: InvitePolicy
  show_focus_status: boolean
  show_online_status: boolean
}>({
  discoverability: 'everyone',
  allow_invites_from: 'everyone',
  show_focus_status: true,
  show_online_status: true,
})
const savingPrivacy = ref(false)
const privacyFeedback = ref<{ text: string; error: boolean } | null>(null)

let checkTimer: ReturnType<typeof setTimeout> | undefined
let copyTimer: ReturnType<typeof setTimeout> | undefined
let checkSeq = 0

const suggestions = computed(() =>
  suggestUsernames(auth.user?.displayName || accountName(auth.user), auth.user?.email),
)

const localValidation = computed(() => validateUsername(usernameInput.value))
const normalizedInput = computed(() => normalizeUsername(usernameInput.value))
const isUnchangedUsername = computed(
  () => Boolean(profileStore.profile?.username) && normalizedInput.value === profileStore.profile?.username,
)

const canSubmitUsername = computed(
  () =>
    !profileStore.saving &&
    !profileStore.isUsernameInCooldown &&
    localValidation.value.valid &&
    !isUnchangedUsername.value &&
    !checkingAvailability.value &&
    availability.value?.checked === normalizedInput.value &&
    availability.value.available,
)

const usernameStatusMessage = computed(() => {
  if (usernameFeedback.value) return usernameFeedback.value.text
  if (!usernameInput.value.trim()) return ''
  if (isUnchangedUsername.value) return ''
  if (!localValidation.value.valid && localValidation.value.reason) {
    return t('profile.errors.' + localValidation.value.reason)
  }
  if (checkingAvailability.value) return t('profile.usernameChecking')
  if (availability.value && availability.value.checked === normalizedInput.value) {
    if (availability.value.available) return t('profile.usernameAvailable')
    if (availability.value.reason) {
      return t('profile.errors.' + availability.value.reason, t('profile.errors.PROFILE_SAVE_FAILED'))
    }
  }
  return ''
})

const usernameStatusClass = computed(() => {
  if (usernameFeedback.value) {
    return usernameFeedback.value.error ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'
  }
  if (checkingAvailability.value || isUnchangedUsername.value) return 'text-muted-foreground'
  if (!localValidation.value.valid) return 'text-destructive'
  if (availability.value && availability.value.checked === normalizedInput.value) {
    return availability.value.available ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive'
  }
  return 'text-muted-foreground'
})

const privacyChanged = computed(() => {
  const current = profileStore.profile
  if (!current) return false
  return (
    privacyForm.discoverability !== current.discoverability ||
    privacyForm.allow_invites_from !== current.allow_invites_from ||
    privacyForm.show_focus_status !== current.show_focus_status ||
    privacyForm.show_online_status !== (current.show_online_status !== false)
  )
})

function syncFromStore() {
  const current = profileStore.profile
  if (!current) return
  usernameInput.value = current.username || ''
  privacyForm.discoverability = current.discoverability
  privacyForm.allow_invites_from = current.allow_invites_from
  privacyForm.show_focus_status = current.show_focus_status
  privacyForm.show_online_status = current.show_online_status !== false
}

watch(usernameInput, () => {
  clearTimeout(checkTimer)
  usernameFeedback.value = null
  availability.value = null
  const norm = normalizedInput.value
  if (!norm || isUnchangedUsername.value || !localValidation.value.valid || profileStore.isUsernameInCooldown) {
    checkingAvailability.value = false
    return
  }
  checkingAvailability.value = true
  const seq = ++checkSeq
  checkTimer = setTimeout(async () => {
    const res = await profileStore.checkUsername(norm)
    if (seq !== checkSeq) return
    availability.value = { checked: res.normalized, available: res.available, reason: res.reason }
    checkingAvailability.value = false
  }, 300)
})

async function saveUsername() {
  if (!canSubmitUsername.value) return
  savingUsername.value = true
  usernameFeedback.value = null
  try {
    const res = await profileStore.claimUsername(usernameInput.value)
    if (res.success) {
      syncFromStore()
      usernameFeedback.value = { error: false, text: t('profile.usernameSaved') }
    } else {
      usernameFeedback.value = {
        error: true,
        text: t('profile.errors.' + res.code, t('profile.errors.PROFILE_SAVE_FAILED')),
      }
    }
  } finally {
    savingUsername.value = false
  }
}

async function savePrivacy() {
  if (!privacyChanged.value || profileStore.saving) return
  savingPrivacy.value = true
  privacyFeedback.value = null
  try {
    const res = await profileStore.updateSocialSettings({
      discoverability: privacyForm.discoverability,
      allow_invites_from: privacyForm.allow_invites_from,
      show_focus_status: privacyForm.show_focus_status,
      show_online_status: privacyForm.show_online_status,
    })
    if (res.success) {
      privacyFeedback.value = { error: false, text: t('profile.privacySaved') }
    } else {
      privacyFeedback.value = {
        error: true,
        text: t('profile.errors.' + res.code, t('profile.errors.PROFILE_SAVE_FAILED')),
      }
    }
  } finally {
    savingPrivacy.value = false
  }
}

async function copyHandle() {
  const handle = formatHandle(profileStore.profile?.username)
  if (!handle) return
  try {
    await (typeof window!=='undefined'&&(window as Window&{Capacitor?:{isNativePlatform?:()=>boolean}}).Capacitor?.isNativePlatform?.()===true?(await import('@/lib/mobileTransfer')).copyText(handle):navigator.clipboard.writeText(handle))
    handleCopied.value = true
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      handleCopied.value = false
    }, 1800)
  } catch {
    ui.addToast(t('sharing.copyFailed'), 'error')
  }
}

async function handleBlockUser(user: ProfileSearchHit) {
  const res = await profileStore.blockUser(user.id)
  if (!res.success) {
    ui.addToast(t('profile.errors.' + res.code, t('profile.errors.PROFILE_SAVE_FAILED')), 'error')
  }
}

async function handleUnblockUser(targetId: string) {
  const res = await profileStore.unblockUser(targetId)
  if (!res.success) {
    ui.addToast(t('profile.errors.' + res.code, t('profile.errors.PROFILE_SAVE_FAILED')), 'error')
  }
}

function formatDate(value?: string | null) {
  if (!value || Number.isNaN(new Date(value).getTime())) return '—'
  return new Date(value).toLocaleDateString(locale.value === 'tr' ? 'tr-TR' : 'en-US', { dateStyle: 'medium' })
}

watch(
  () => profileStore.profile,
  () => syncFromStore(),
  { immediate: true },
)

onMounted(async () => {
  await profileStore.load()
  syncFromStore()
  if (!profileStore.unavailable) {
    void profileStore.loadBlockedUsers()
  }
})

onBeforeUnmount(() => {
  clearTimeout(checkTimer)
  clearTimeout(copyTimer)
})
</script>

<style scoped>
.account-label { font-size: .75rem; color: hsl(var(--muted-foreground)); }
.account-input { width: 100%; min-width: 0; height: 2.25rem; border: 1px solid hsl(var(--border) / .5); border-radius: .7rem; background: hsl(var(--background) / .4); padding: 0 .7rem; font-size: .8125rem; outline: none; transition: border-color 150ms, box-shadow 150ms; }
.account-input:focus { border-color: hsl(var(--primary) / .4); box-shadow: 0 0 0 3px hsl(var(--primary) / .06); }
.account-primary, .account-secondary { display: inline-flex; min-height: 2.25rem; align-items: center; justify-content: center; gap: .4rem; border-radius: .7rem; padding: .35rem .8rem; font-size: .75rem; font-weight: 500; transition: background-color 150ms, opacity 150ms; }
.account-primary { background: hsl(var(--primary)); color: hsl(var(--primary-foreground)); }
.account-primary:hover { opacity: .9; }
.account-secondary { border: 1px solid hsl(var(--border) / .6); background: hsl(var(--background) / .4); }
.account-secondary:hover { background: hsl(var(--muted) / .6); }
.account-link { border-radius: .5rem; padding: .2rem .35rem; font-size: .75rem; color: hsl(var(--muted-foreground)); transition: color 150ms; }
.account-link:hover { color: hsl(var(--foreground)); }
button:disabled, input:disabled, select:disabled { opacity: .45; cursor: default; }
</style>

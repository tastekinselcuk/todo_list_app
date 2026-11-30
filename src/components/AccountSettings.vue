<template>
  <section id="account-settings" class="account-settings space-y-4" aria-labelledby="account-heading">
    <!-- Profile & @username + Preferences slot -->
    <div v-if="section === 'profile' || section === 'all'" class="space-y-4">
      <section ref="sectionRef" class="account-card profile-card">
        <header class="account-card-header flex-wrap">
          <div class="flex min-w-0 items-center gap-3">
            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-xs font-semibold text-primary">{{ initials }}</span>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 id="account-heading" class="truncate text-sm font-semibold text-foreground">{{ displayName.trim() || accountName(auth.user) }}</h2>
                <span v-if="profileStore.profile?.username" class="truncate font-mono text-[11px] text-primary/90">@{{ profileStore.profile.username }}</span>
              </div>
              <p class="truncate text-[11px] text-muted-foreground">{{ auth.user?.email }}</p>
            </div>
          </div>
          <span class="text-[11px] text-muted-foreground">{{ t('account.scope') }}</span>
        </header>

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
              <button type="button" class="account-link" :disabled="auth.accountBusy" :aria-expanded="editor === 'email'" aria-controls="account-email-form" @click="toggleEditor('email')">{{ t(editor === 'email' ? 'common.cancel' : 'account.change') }}</button>
            </div>
          </div>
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
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { BadgeCheck, Check, Copy, KeyRound, Loader2, LogOut, Mail, ShieldCheck } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '@/stores/auth'
import { useProfileStore } from '@/stores/profile'
import { useUIStore } from '@/stores/ui'
import { accountInitials, accountName, validAvatarTone } from '@/lib/accountProfile'
const props = withDefaults(defineProps<{ focusRequest?: number; section?: 'profile' | 'security' | 'all' }>(), { focusRequest: 0, section: 'all' })
const emit = defineEmits<{ logout: [scope: 'local' | 'global'] }>()
const auth = useAuthStore(), profileStore = useProfileStore(), ui = useUIStore(), { t, locale } = useI18n()
const sectionRef = ref<HTMLElement>(), nameInput = ref<HTMLInputElement>()
const displayName = ref(accountName(auth.user)), tone = ref(validAvatarTone(auth.user?.avatarTone))
const initials = computed(() => accountInitials(displayName.value || accountName(auth.user)))
const profileChanged = computed(() => displayName.value.trim() !== accountName(auth.user))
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
function toggleEditor(value: 'email' | 'password') {
  if (auth.accountBusy) return
  editor.value = editor.value === value ? null : value
  clearPasswords()
  email.value = auth.user?.pendingEmail || auth.user?.email || ''
  feedback[value] = undefined
}
function message(key: string, result: { success: boolean; message?: string }, successKey: string) {
  const codes = ['CURRENT_PASSWORD_REQUIRED', 'CURRENT_PASSWORD_INCORRECT', 'INVALID_NAME', 'INVALID_EMAIL', 'PASSWORD_TOO_SHORT', 'PASSWORD_UNCHANGED', 'SESSION_CHANGED', 'PASSWORD_POLICY', 'EMAIL_TAKEN', 'RATE_LIMIT', 'REAUTHENTICATION_REQUIRED', 'INVALID_CODE']
  const errorKey = codes.includes(result.message || '') ? result.message : 'SAVE_FAILED'
  feedback[key] = { error: !result.success, text: t(result.success ? successKey : 'account.errors.' + errorKey) }
}
async function saveProfile() {
  if (!profileChanged.value || !displayName.value.trim() || auth.accountBusy) return
  pending.value = 'profile'
  try {
    const result = await auth.updateProfile(displayName.value, tone.value)
    if (result.success) void profileStore.syncProfileMetadata(displayName.value, tone.value)
    message('profile', result, 'account.profileSaved')
  } finally { pending.value = '' }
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
    await navigator.clipboard.writeText(auth.user?.id || '')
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
watch(() => auth.user?.id, () => { clearPasswords(); editor.value = null; displayName.value = accountName(auth.user); tone.value = validAvatarTone(auth.user?.avatarTone) })
onMounted(focusAccount)
onBeforeUnmount(() => { disposed = true; clearPasswords(); cancelAnimationFrame(focusFrame); clearTimeout(copyTimer) })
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
.account-input:focus { border-color: hsl(var(--primary) / .5); box-shadow: 0 0 0 2px hsl(var(--primary) / .1); }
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
